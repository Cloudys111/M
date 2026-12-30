'use strict';
/**
 * checks.js - the live checks. Pure logic: tick(t) looks at the store and raises / clears alerts. No drawing, no car.
 *
 * Severity: 1 WATCH (worth knowing), 2 EASE OFF (stop driving it hard until it is looked at), 3 STOP (pull over
 * safely and switch the engine off). A check needs its condition to hold for a while, on fresh values, before it
 * speaks: a single odd reading never raises anything. A value the car doesn't give makes its check "no data",
 * which the Status page shows; it never counts as good.
 */
const { num } = require('./units');
const { conflicts } = require('./profile');
const { IGN, MIS } = require('./values');

const SYSTEMS = [
    { id: 'cool', name: 'Cooling' }, { id: 'oil', name: 'Engine oil' }, { id: 'boost', name: 'Boost' }, { id: 'fuel', name: 'Fuel and mixture' },
    { id: 'knock', name: 'Knock and timing' }, { id: 'mis', name: 'Misfires' }, { id: 'gbx', name: 'Gearbox' }, { id: 'elec', name: 'Battery 12 V' },
    { id: 'tyre', name: 'Tires' }, { id: 'dtc', name: 'Fault codes' },
];
const FAST = 1600, SLOW = 12000;

class Checks {
    /** o: { store, units, profile: () => profile, onAlert(alert), onClear(id) } */
    constructor(o) {
        this.o = o; this.s = o.store; this.u = o.units;
        this.h = {}; this.hn = {}; this.asked = {}; this.active = {}; this.running = 0; this.mis = {}; this.misLog = []; this.thrMax = 0;
        this.gear = 0; this.gearAt = 0; this.ratio = {}; this.offLog = []; this.tyreHist = {}; this.sk = typeof o.skSeen === 'number' ? o.skSeen : null; this.skAt = 0; this.skUntil = 0; this.coolHist = [];
        this.wotAt = 0; this.bAt = 0; this.bWas = null; this.bNow = null;
    }
    g(k, age) { return this.s.get(k, this.t, age || FAST); }
    /** true once cond has been true for ms in a row; null (no data) starts over */
    hold(id, cond, ms, key, n) {
        this.asked[id] = true;
        if (!cond) { delete this.h[id]; delete this.hn[id]; return false; }
        if (!this.h[id]) this.h[id] = this.t;
        if (key) {
            // the car can take a second to answer, and a value stays in the store meanwhile: the time alone would let ONE
            // reading pass for a lasting problem. key: whose separate readings are counted, n: how many are needed
            const c = this.hn[id] || (this.hn[id] = { n: 0, at: 0 }), at = this.s.at(key);
            if (at !== c.at) { c.at = at; c.n++; }
            if (c.n < n) return false;
        }
        return this.t - this.h[id] >= ms;
    }
    /** on: raise (sev may go up while it lasts); off: cleared after 4 s of being off */
    alert(sys, id, on, sev, info) {
        const a = this.active[id];
        if (on) {
            if (!a || sev > a.sev) {
                const n = Object.assign({ id, sys, sev, t: this.t, last: this.t }, typeof info === 'function' ? info() : info);
                this.active[id] = n;
                this.o.onAlert(n);
            } else { a.last = this.t; a.offAt = 0; }
        } else if (a) {
            if (!a.offAt) a.offAt = this.t;
            if (this.t - a.offAt > (a.sev === 3 ? 10000 : 4000)) { delete this.active[id]; if (this.o.onClear) this.o.onClear(id); }
        }
    }
    drop(id) { delete this.active[id]; delete this.h[id]; }
    reset() { this.h = {}; this.hn = {}; this.misAt = 0; this.rpmH = null; this.lagAt = 0; this.cutAt = 0; this.wotAt = 0; this.bAt = 0; this.bWas = null; this.bNow = null; this.mis = {}; this.misLog = []; this.thrMax = 0; this.coolHist = []; this.running = 0; }

    coolant() { const b = this.g('coolant', SLOW * 5); return b !== null ? b : this.g('dmeCoolant', SLOW); }
    oilT() { const b = this.g('oil', SLOW * 5); return b !== null ? b : this.g('dmeOil', SLOW); }
    baro() { return this.g('baro', 120000) || 1.013; }
    boost() { const a = this.g('boostAbs'); return a === null ? null : a - this.baro(); }
    boostTgt() { const a = this.g('boostTgtAbs'); return a === null ? null : a - this.baro(); }
    /** outside temperature: sent only when it changes, so an old one still holds */
    outside() { return this.g('outside', 7200000); }
    volts() { return this.g('volts', SLOW); }
    oilP() { const a = this.g('oilAbs', 5000); return a === null ? null : Math.max(0, a - this.baro()); }
    /** rpm: the car's own signal, else the engine unit's */
    rpmNow() { const r = this.g('busRpm', 3000); return r !== null ? r : this.g('rpm'); }

    tick(t) {
        this.asked = {};
        this._tick(t);
        // a condition not looked at this time (pedal up, no value) starts over, so nothing carries on from pull to pull
        Object.keys(this.h).forEach((id) => { if (!this.asked[id]) { delete this.h[id]; delete this.hn[id]; } });
    }
    _tick(t) {
        this.t = t;
        const p = this.o.profile(), u = this.u;
        const rpm = this.rpmNow(), engine = num(rpm) && rpm > 400;
        if (engine) { if (!this.running) this.running = t; } else if (this.running) this.reset();
        this.engine = engine;
        const up = engine ? t - this.running : 0;
        this._tyres();
        this._setup(p);
        if (!engine) { ['oilp', 'volt', 'link'].concat(Object.keys(this.active).filter((k) => /^(hot|knock|mis|rail|lean|over|under|slip|lock|iat|cold|thr|lp)/.test(k))).forEach((id) => this.alert('', id, false)); return; }

        const pedal = this.g('pedal'), torque = this.g('torque'), busTq = this.g('busTorque', 3000);
        const tq = torque !== null ? torque : busTq, load = num(tq) && tq > 220, wot = num(pedal) && pedal > 88;
        const b = this.boost(), bt = this.boostTgt(), iat = this.g('iat', 5000);
        const out = this.outside();
        this.loadNow = load || wot;
        // read fast before the pull is on, not after
        const gl = this.g('gLong', 2000);
        this.fastNow = this.loadNow || (num(pedal) && pedal > 45) || (num(tq) && tq > 150) || (num(gl) && gl > 0.13);
        if (!wot) this.wotAt = 0; else if (!this.wotAt) this.wotAt = t;
        // the last two separate boost readings: still climbing?
        if (b !== null && this.s.at('boostAbs') !== this.bAt) { this.bAt = this.s.at('boostAbs'); this.bWas = this.bNow; this.bNow = b; }
        // a shift also shows as revs falling with the pedal down, often before the gear signal says so
        const rh = this.rpmH || (this.rpmH = []);
        rh.push([t, rpm]); while (t - rh[0][0] > 500) rh.shift();
        if (num(pedal) && pedal > 40 && rh[0][1] - rpm > 500) this.gearAt = t;
        this._gear();
        const sinceShift = t - this.gearAt, shiftMs = p.cut ? 1500 : 1000;
        // anti-lag: heavy throttle with the ignition far back, on purpose. Its own boost target, mixture and timing are not
        // faults; the hard boost limit, fuel pressure, knock, temperatures and oil pressure stay on
        const spark = this.g('ign');
        if (p.antilag && num(pedal) && pedal > 50 && spark !== null && spark < -4) this.lagAt = t;
        const lag = p.antilag && t - (this.lagAt || -1e9) < 2500;
        this.lagNow = lag;
        // moments when the engine drops combustion on purpose: burbles off the gas, cut shifts, anti-lag
        if ((p.burbles && num(pedal) && pedal < 15 && rpm > 1700) || (p.cut && sinceShift < 700) || lag) this.cutAt = t;
        const climbing = this.bWas === null || b === null || this.bNow - this.bWas > 0.07;

        // ---- temperatures
        const cool = this.coolant(), oil = this.oilT();
        if (cool !== null) {
            if (!this.coolHist.length || t - this.coolHist[this.coolHist.length - 1][0] > 5000) { this.coolHist.push([t, cool]); while (t - this.coolHist[0][0] > 65000) this.coolHist.shift(); }
            const rise = this.coolHist.length ? cool - this.coolHist[0][1] : 0;
            const stop = this.hold('hc3', cool >= 122, 2500), warn = this.hold('hc2', cool >= 115, 4000) || this.hold('hcr', cool >= 108 && rise > 9, 3000);
            this.alert('cool', 'hot-coolant', stop || warn, stop ? 3 : 2, () => ({
                title: stop ? 'Engine is overheating' : 'Coolant is too hot', detail: 'Coolant ' + u.temp(cool) + (rise > 4 ? ', up ' + Math.round(u.us ? rise * 1.8 : rise) + '° in the last minute' : '') + '. This engine normally runs at ' + (p.cooling ? u.temp(70) + ' to ' + u.temp(105) + ' with sport cooling.' : u.temp(80) + ' to ' + u.temp(110) + '.'),
                causes: ['Low coolant or a leak', 'Electric water pump or thermostat failing', 'Radiator fan not running or airflow blocked', out !== null && out < 25 ? 'Not the weather: it is only ' + u.temp(out) + ' outside' : 'Long hard driving in hot weather'],
                action: stop ? 'Pull over safely and switch the engine off. Do not open the coolant cap while it is hot.' : 'Ease off, heater on full, A/C off. If it keeps climbing, pull over and switch off.' }));
        }
        if (oil !== null) {
            const s3 = this.hold('ho3', oil >= 145, 4000), s2 = this.hold('ho2', oil >= 130, 5000);
            this.alert('oil', 'hot-oil', s3 || s2, s3 ? 3 : 2, () => ({ title: s3 ? 'Oil is dangerously hot' : 'Oil is too hot', detail: 'Oil ' + u.temp(oil) + '. Normal is ' + u.temp(90) + ' to ' + u.temp(120) + '.',
                causes: ['Long hard driving', 'Low oil level', 'Cooling system problem (compare with the coolant)'], action: s3 ? 'Pull over safely, let it idle a minute, then switch off. Check the oil level.' : 'Short-shift and cruise until it is back under ' + u.temp(120) + '.' }));
            this.alert('oil', 'cold-hard', this.hold('coldh', oil < 60 && (rpm > 4500 || (wot && load)), 700), 1, () => ({ title: 'Engine is still cold', detail: 'Oil is only ' + u.temp(oil) + '.',
                causes: ['Hard driving before the oil is warm'], action: 'Keep it under 4,000 rpm and half throttle until the oil passes ' + u.temp(75) + '.' }));
        }
        if (iat !== null) {
            const s2 = this.hold('iat2', load && iat >= 75, 1200), s1 = this.hold('iat1', load && iat >= 60, 2000);
            this.alert('boost', 'iat', s1 || s2, s2 ? 2 : 1, () => ({ title: 'Intake air is hot', detail: 'Intake air ' + u.temp(iat) + ' under load' + (out !== null ? ', ' + u.temp(out) + ' outside' : '') + '. Knock gets likely and the engine pulls power.',
                causes: [out !== null && out >= 30 ? 'Hot day: less margin than usual, longer breaks between pulls' : 'Heat soak: repeated pulls or traffic', 'Charge cooler circuit: low coolant or its pump not running'], action: 'Cruise a few minutes before the next pull. If it is this hot on a cool day after normal driving, have the charge cooler pump and coolant checked.' }));
        }

        // ---- oil pressure and level
        const op = this.oilP();
        if (op !== null && up > 12000) {
            // judged at the engine speed the reading was taken at, not at the one now
            if (this.opSeen !== this.s.at('oilAbs')) { this.opSeen = this.s.at('oilAbs'); this.opRpm = rpm; }
            const rpm0 = Math.min(rpm, this.opRpm || rpm), min = rpm0 < 1300 ? 0.6 : rpm0 < 2200 ? 1.0 : rpm0 < 3500 ? 1.4 : 2.0;
            const bad = op < min;
            // two separate readings at least, not one held value
            if (bad) { if (this.opAt !== this.s.at('oilAbs')) { this.opAt = this.s.at('oilAbs'); this.opN = (this.opN || 0) + 1; } } else this.opN = 0;
            this.alert('oil', 'oilp', this.hold('oilp', bad, 1800) && this.opN >= 2, 3, () => ({ title: 'Oil pressure is too low', detail: u.press(op) + ' at ' + Math.round(rpm0) + ' rpm. At least ' + u.press(min) + ' is expected.',
                causes: ['Low oil level', 'Oil pump or its control valve failing', 'Wrong or badly diluted oil', 'Faulty pressure sensor (only a mechanical gauge can tell)'], action: 'Pull over safely and switch the engine off now. Do not restart it until the level and pressure are checked.' }));
        }
        const lvl = this.g('oilLevel', 600000);
        if (lvl !== null && up > 300000) this.alert('oil', 'oillvl', this.hold('oillvl', lvl <= 0.1, 70000), lvl <= 0.02 ? 2 : 1, () => ({ title: 'Oil level is near minimum', detail: 'About ' + (lvl * 1.057).toFixed(1) + ' qt above the minimum mark, as measured by the car.',
            causes: ['Normal oil use', 'A leak (check valve cover and oil filter housing on this engine)'], action: 'Confirm with the oil level page in the car, then top up with the approved oil.' }));

        // ---- boost
        const steady = this._steady('bt', bt, 0.12, 500);
        if (b !== null && load) {
            const hard = p.boost[1] + 0.21, // (lifting off or shifting drops the target before the air is gone: not overboost)
                over = bt !== null && bt > 0.4 && num(pedal) && pedal > 50 && sinceShift > shiftMs && !lag ? b - bt : null;
            // the target identifier ends at 2.56 bar absolute: right under it, only the hard limit counts
            const capped = bt !== null && bt + this.baro() > 2.54;
            const s2 = this.hold('ob2', b > hard || (over !== null && !capped && over > 0.36), 350, 'boostAbs', 2), s1 = this.hold('ob1', over !== null && !capped && over > 0.21, 700, 'boostAbs', 3);
            this.alert('boost', 'overboost', s1 || s2, s2 ? 2 : 1, () => ({ title: 'Too much boost', detail: 'Boost ' + u.press(b) + (bt !== null ? ', the tune asks for ' + u.press(bt) : '') + ' at ' + Math.round(rpm) + ' rpm.' + (b > hard ? ' Over the limit for ' + p.title + '.' : ''),
                causes: this._wg(true).concat(['Wastegate sticking or its rod out of adjustment', 'Boost sensor reading wrong', 'Map not matching the downpipe']), action: 'Lift off and stay out of boost. Take a datalog to your tuner before the next pull.' }));
        } else this.alert('boost', 'overboost', false);
        if (b !== null && bt !== null && wot && rpm > 3200 && bt > 0.45 && steady && !climbing && t - this.wotAt > 1200 && sinceShift > shiftMs && !lag) {
            const d = bt - b, s2 = this.hold('ub2', d > 0.42, 800, 'boostAbs', 3), s1 = this.hold('ub1', d > 0.21, 900, 'boostAbs', 3);
            this.alert('boost', 'underboost', s1 || s2, s2 ? 2 : 1, () => ({ title: 'Boost is below target', detail: 'Boost ' + u.press(b) + ', the tune asks for ' + u.press(bt) + ' at ' + Math.round(rpm) + ' rpm.',
                causes: this._wg(false), action: s2 ? 'No more full throttle until the charge pipes and clamps are checked.' : 'Listen for a hiss under boost and check the charge pipe clamps.' }));
        } else this.alert('boost', 'underboost', false);
        // the throttle closing by itself at full pedal (not around a shift)
        const thr = this.g('throttle');
        if (wot && thr !== null) {
            this.thrMax = Math.max(this.thrMax, thr);
            this.alert('boost', 'thr-close', this.hold('thr', load && rpm > 2500 && this.thrMax > 40 && thr < this.thrMax * 0.6 && sinceShift > shiftMs && !lag && !(p.limit1 && this.gear === 1), 450, 'throttle', 2), 1, () => ({ title: 'Engine closed the throttle', detail: 'Pedal is flat but the throttle went to ' + Math.round(thr) + ' %.',
                causes: ['Traction control or wheelspin', p.xhp === 'stock' ? 'The stock gearbox software reached its torque limit' : 'A torque limit in the engine or gearbox map', 'Protection: overboost, low fuel pressure or knock'], action: 'If it happens with good grip, log it for your tuner. MHD must be flashed with its xHP option on.' }));
        } else { if (!wot) this.thrMax = 0; this.alert('boost', 'thr-close', false); }

        // ---- fuel
        const rail = this.g('rail'), railT = this.g('railTgt');
        if (rail !== null && railT !== null && railT > 80 && rpm > 1500 && up > 15000) {
            const d = railT - rail, s2 = this.hold('rl2', d > 60 || rail < railT * 0.75, 450, 'rail', 2), s1 = this.hold('rl1', load && d > 25, 800, 'rail', 3);
            this.alert('fuel', 'rail-low', s1 || s2, s2 ? 2 : 1, () => { const lp = this.g('lpfp', SLOW); return { title: 'Fuel pressure is dropping', detail: 'High pressure fuel ' + u.rail(rail) + ', the engine asks for ' + u.rail(railT) + ' at ' + Math.round(rpm) + ' rpm.' + (lp !== null ? ' Low side ' + u.press(lp) + '.' : ''),
                causes: (lp !== null && lp < 4 ? ['In-tank pump or fuel filter: the low side is weak too'] : ['High pressure pump at its limit or worn']).concat([p.ethanolMap || (this.g('ethanol', 600000) || 0) > 25 ? 'Too much ethanol for the stock pump' : 'Low fuel in the tank during hard cornering', 'Fuel pressure sensor']),
                action: 'Lift off. A pressure drop at full throttle makes the engine run lean. No more pulls until it is fixed.' }; });
        }
        const lp = this.g('lpfp', SLOW);
        if (lp !== null && up > 15000) this.alert('fuel', 'lp-low', this.hold('lp', lp < 3, 3500), 2, () => ({ title: 'In-tank fuel pump is weak', detail: 'Low pressure fuel ' + u.press(lp) + '.', causes: ['In-tank pump or its controller', 'Clogged fuel filter', 'Nearly empty tank'], action: 'No full throttle. The engine may cut out: keep to the right lane and have it checked.' }));
        const lam = this.g('lambda'), lamT = this.g('lambdaTgt');
        if (lam !== null && wot && b !== null && b > 0.35 && (bt === null || bt > 0.35) && rpm > 2300 && sinceShift > shiftMs && !lag) {
            const d = lamT !== null ? lam - lamT : 0;
            const s2 = this.hold('ln2', d > 0.12 || (lam > 1.03 && b > 0.7), 500, 'lambda', 2), s1 = this.hold('ln1', d > 0.07, 700, 'lambda', 3);
            this.alert('fuel', 'lean', s1 || s2, s2 ? 2 : 1, () => ({ title: 'Running lean under boost', detail: 'Lambda ' + lam.toFixed(2) + (lamT !== null ? ', target ' + lamT.toFixed(2) : '') + ' at ' + u.press(b) + ' boost.',
                causes: (rail !== null && railT !== null && railT - rail > 20 ? ['Fuel pressure is dropping at the same time: fuel pump'] : ['Air leak between turbo and engine, or before the sensor']).concat(['Injector problem', 'Oxygen sensor failing']), action: 'Lift off now. Lean under boost melts pistons. No more pulls until it is found.' }));
        } else this.alert('fuel', 'lean', false);
        const mix = this.g('mixAdapt', 600000);
        if (mix !== null) this.alert('fuel', 'mix', this.hold('mix', Math.abs(mix - 1) > 0.15, 100000), 1, () => ({ title: 'Fuel mixture is far off', detail: 'The engine has learned a ' + (mix > 1 ? '+' : '') + Math.round((mix - 1) * 100) + ' % fuel correction. Within 10 % is normal.',
            causes: mix > 1 ? ['Vacuum or charge air leak', 'Weak fuel delivery', 'Exhaust leak before the sensor (downpipe joint)'] : ['Leaking injector', 'Fuel in the oil: oil change overdue', 'Tank vent valve stuck open'], action: 'Have the intake smoke-tested. It is not urgent, but it eats your safety margin.' }));
        this._fuelQuality(p, up);

        // ---- knock
        const r = this.g('retard'), pull = r === null ? null : Math.abs(r);
        if (pull !== null && load && sinceShift > (p.cut ? 700 : 300)) {
            const s2 = this.hold('kn2', pull >= 5, 350, 'retard', 2), s1 = this.hold('kn1', pull >= 3, 500, 'retard', 2);
            this.alert('knock', 'knock', s1 || s2, s2 ? 2 : 1, () => ({ title: s2 ? 'Heavy knock' : 'Knock: timing is being pulled', detail: 'The engine took out ' + pull.toFixed(1) + '° of timing on average at ' + Math.round(rpm) + ' rpm.' + (iat !== null ? ' Intake air ' + u.temp(iat) + '.' : ''),
                causes: [iat !== null && iat > 55 ? 'Hot intake air: ' + u.temp(iat) : 'Fuel octane lower than the ' + p.map.toUpperCase() + ' map needs', iat !== null && iat > 55 ? 'Fuel octane too low' : 'Bad batch of fuel', 'Worn or wrongly gapped spark plugs', 'Carbon or oil in the intake'],
                action: s2 ? 'Lift off and stay out of boost. Refill with fresh 93 and check the plugs before the next pull.' : 'Ease off for now. If it comes back on a fresh tank of 93, check plugs and take a datalog.' }));
        } else this.alert('knock', 'knock', false);
        const ig = IGN.map((k) => this.g(k, 1200));
        // each cylinder's timing is set at its own ignition: while it changes fast (on the gas, a shift) they differ anyway
        if (load && num(pedal) && pedal > 60 && rpm > 2000 && sinceShift > shiftMs && !lag && (!wot || t - this.wotAt > 900) && ig.every(num) && Math.max.apply(null, IGN.map((k) => this.s.at(k))) - Math.min.apply(null, IGN.map((k) => this.s.at(k))) < 50) {
            const so = ig.slice().sort((x, y) => x - y), med = (so[2] + so[3]) / 2, i = ig.indexOf(so[0]), low = med - so[0];
            this.alert('knock', 'knock-cyl', this.hold('kc' + i, low >= 4, 700, 'ign1', 3), low >= 7 ? 2 : 1, () => ({ title: 'Cylinder ' + (i + 1) + ' timing was pulled', detail: 'It ran ' + low.toFixed(1) + '° less timing than the others in three readings in a row. The engine does that when it senses knock in one cylinder.',
                causes: ['Spark plug or coil of cylinder ' + (i + 1), 'Injector of cylinder ' + (i + 1), 'Carbon build-up'], action: 'Once in a while is normal on this engine. If the same cylinder keeps coming up, swap its plug and coil to another cylinder and see if it follows.' }));
        } else this.alert('knock', 'knock-cyl', false);
        const sk = this.g('superknock', 900000);
        if (sk !== null) {
            const at = this.s.at('superknock');
            if (this.sk !== null && sk > this.sk) {
                this.skUntil = t + 600000; this.skN = sk - this.sk; this.skGap = this.skAt ? Math.max(1, Math.round((at - this.skAt) / 60000)) : 0;
                this.skRow = this.o.skRow ? this.o.skRow() : '';
            }
            if (sk !== this.sk && this.o.onSk) this.o.onSk(sk);
            this.sk = sk; this.skAt = at;
            this.alert('knock', 'knock-super', this.skUntil > t, 2, () => ({ title: 'Pre-ignition was counted',
                detail: 'The engine\'s own counter went up by ' + this.skN + '. It is only read now and then, so it happened ' + (this.skGap ? 'in the last ' + this.skGap + ' min' : 'since the last drive') + ', not at this moment.' + (this.skRow ? ' Latest entry: ' + this.skRow + '.' : ''),
                causes: ['Full throttle at low rpm in a high gear', 'Full throttle before the oil is warm', 'Fuel too low in octane', 'Oil getting into the intake', 'Overheated or worn spark plug'], action: 'No boost until it is looked at. Never floor it below 2,500 rpm in a high gear.' }));
        }

        this._misfires();
        this._gearbox(p, tq, up);

        // ---- 12 V
        const v = this.volts();
        if (v !== null && up > 20000) {
            const s2 = this.hold('v2', v < 11.6, 8000), hi = this.hold('vh', v > 15.5, 5000), s1 = this.hold('v1', v < 12.1, 40000);
            this.alert('elec', 'volt', s1 || s2 || hi, s2 || hi ? 2 : 1, () => ({ title: hi ? 'Charging voltage is too high' : '12 V system is not charging', detail: v.toFixed(1) + ' V with the engine running.',
                causes: hi ? ['Charging regulator or converter fault'] : ['48 V to 12 V converter or starter-generator fault', 'Old battery', 'Loose or corroded battery cable'], action: s2 ? 'Drive straight to a safe place: the car may shut down. Switch off what you do not need.' : 'Have the battery and charging tested soon.' }));
        }

        // ---- can the app see the engine at all?
        const lost = !this.o.linkOk(t);
        this.alert('link', 'link', this.hold('link', lost && up > 40000, 30000), 1, () => ({ title: 'Car Guard cannot see the engine', detail: 'The engine computer has not answered for 30 seconds. Boost, fuel, knock and oil pressure are NOT being checked.',
            causes: ['Another diagnostic app or OBD tool is using the link', 'The head unit is busy'], action: 'Unplug any OBD adapter and close other diagnostic apps. Until this clears, only the car\'s own warnings protect you.' }));
    }

    /** v stayed within band for ms */
    _steady(id, v, band, ms) {
        const k = 'st-' + id, q = this[k] || (this[k] = []);
        if (v === null) { q.length = 0; return false; }
        q.push([this.t, v]);
        while (q.length && this.t - q[0][0] > ms + 200) q.shift();
        const xs = q.map((x) => x[1]);
        return this.t - q[0][0] >= ms && Math.max.apply(null, xs) - Math.min.apply(null, xs) <= band;
    }
    /** what the wastegate says about a boost error (0 = closed) */
    _wg(over) {
        const wg = this.g('wg');
        if (over) return wg !== null && wg < 10 ? ['Wastegate is still closed (' + Math.round(wg) + ' %) with boost over target: it may be stuck'] : [];
        if (wg === null) return ['Boost leak: charge pipe, clamp or coupler', 'Wastegate not closing', 'Turbo worn'];
        return wg < 20 ? ['Boost leak: the wastegate is shut (' + Math.round(wg) + ' %) and the air still is not arriving. Charge pipe, clamps, couplers', 'Exhaust leak before the turbo or at the downpipe', 'Turbo worn or at its limit']
            : ['Wastegate is open (' + Math.round(wg) + ' %) while more boost is asked for: actuator or rod', 'The engine is holding boost back on purpose: check for knock or heat alerts', 'Small boost leak'];
    }
    _gear() {
        // the car's own gear signal comes at once, the gearbox unit's is asked for about once a second
        const e = this.g('busGear', 5000), g = e !== null && e > 0 ? e : this.g('eGear', 1500);
        if (g !== null && g !== this.gear) { this.gear = g; this.gearAt = this.t; }
    }
    _misfires() {
        const now = this.t;
        const rise = [], at = this.s.at(MIS[0]), from = this.misAt || at;
        MIS.forEach((k, i) => {
            const v = this.g(k, 8000);
            if (v === null) return;
            const was = this.mis[k];
            // the counter covers a moving window: only its rises are misfires
            if (was !== undefined && v > was) rise.push([now, i, v - was]);
            this.mis[k] = v;
        });
        this.misAt = at;
        // burbles, cut shifts and anti-lag skip combustion in all cylinders, and the engine may count that. A rise spread
        // over the cylinders with one of those since the last look is not counted; one cylinder standing out always is
        if (rise.length) {
            const all = rise.reduce((a, x) => a + x[2], 0), top = rise.reduce((a, x) => Math.max(a, x[2]), 0);
            if (!((this.cutAt || 0) > from - 800 && top < all * 0.7)) rise.forEach((x) => this.misLog.push(x));
        }
        while (this.misLog.length && now - this.misLog[0][0] > 25000) this.misLog.shift();
        const per = [0, 0, 0, 0, 0, 0];
        this.misLog.forEach((x) => { per[x[1]] += x[2]; });
        const sum = per.reduce((a, b) => a + b, 0), worst = per.indexOf(Math.max.apply(null, per)), one = sum > 0 && per[worst] >= sum * 0.7;
        this.misNow = sum;
        const sev = sum >= 60 ? 3 : sum >= 12 ? 2 : 1;
        this.alert('mis', 'misfire', sum >= 4, sev, () => ({ title: one ? 'Cylinder ' + (worst + 1) + ' is misfiring' : 'Engine is misfiring', detail: sum + ' misfires in the last 25 seconds' + (one ? ', ' + per[worst] + ' of them in cylinder ' + (worst + 1) : ' (cylinders ' + per.map((n, i) => (n ? i + 1 : 0)).filter(Boolean).join(', ') + ')') + '.',
            causes: one ? ['Spark plug of cylinder ' + (worst + 1), 'Ignition coil of cylinder ' + (worst + 1), 'Injector of cylinder ' + (worst + 1)] : ['Spark plugs worn or gap too wide for this boost', 'Bad fuel', 'Fuel pressure or air leak'],
            action: sev === 3 ? 'Pull over safely and switch off. Raw fuel is burning in the exhaust and will destroy the catalyst and can start a fire.' : sev === 2 ? 'Lift off, no boost. Unburnt fuel overheats the catalyst in your downpipe.' : 'Drive gently and watch if it comes back. Plugs are the usual cause on a tuned B58.' }));
    }
    _gearbox(p, tq, up) {
        const go = this.g('gearOil', 20000), u = this.u;
        if (go !== null) {
            const s3 = this.hold('gt3', go >= 135, 5000), s2 = this.hold('gt2', go >= 118, 5000);
            this.alert('gbx', 'hot-gearbox', s3 || s2, s3 ? 3 : 2, () => ({ title: 'Gearbox oil is too hot', detail: 'Gearbox oil ' + u.temp(go) + '. Normal is ' + u.temp(75) + ' to ' + u.temp(105) + '.', causes: ['Many launches or a lot of torque converter slip', 'Low gearbox oil or a leak', 'Cooler blocked'],
                action: s3 ? 'Pull over safely, select P and let it idle to cool the oil.' : 'Cruise in a high gear until it is back under ' + u.temp(105) + '. No launches.' }));
        }
        const inp = this.g('egsIn', 900), out = this.g('egsOut', 900), gear = this.g('eGear', 900), calm = this.t - this.gearAt > 1500;
        if (inp === null || out === null || !gear || !(out > 250) || !(inp > 700) || !calm) { this.hold('slip', false); this.hold('lock', false); this.alert('gbx', 'slip', false); this.alert('gbx', 'lockup', false); return; }
        const k = inp / out, L = this.ratio[gear] || (this.ratio[gear] = { n: 0, k: 0 });
        // each gear's ratio is learned at light load on this very car, then the clutches must hold it under torque
        const fresh = this.s.at('egsIn') !== L.at;
        L.at = this.s.at('egsIn');
        if (fresh && num(tq) && tq < 180 && tq > -40) { if (!L.n || Math.abs(k - L.k) / L.k < 0.02) { L.n++; L.k += (k - L.k) / Math.min(L.n, 60); } else if (L.n < 15) { L.n = 1; L.k = k; } }
        const ready = L.n >= 15, slip = ready ? inp - out * L.k : 0;
        this.slipNow = ready ? slip : null;
        this.alert('gbx', 'slip', this.hold('slip', ready && num(tq) && tq > 200 && Math.abs(slip) > 90 && Math.abs(slip) > inp * 0.03, 700, 'egsIn', 2), 2, () => ({ title: 'Gearbox is slipping in gear ' + gear, detail: Math.round(Math.abs(slip)) + ' rpm of clutch slip at ' + u.tq(tq) + '.',
            causes: ['Clutch pressure too low for this torque', p.xhp === 'stock' ? 'Stock gearbox software on a tuned engine' : 'Clutch adaptations not settled after the xHP flash', 'Low or worn gearbox oil', 'Worn clutches'], action: 'No full throttle: slip burns clutches in minutes. Check the oil, then reset and re-drive the gearbox adaptations.' }));
        const er = this.g('rpm', 900), conv = er === null ? null : er - inp;
        this.alert('gbx', 'lockup', this.hold('lock', gear >= 3 && conv !== null && conv > 180 && num(tq) && tq > 300 && er > 2600, 1300, 'egsIn', 3), 1, () => ({ title: 'Torque converter is not holding', detail: 'The lock-up clutch slips ' + Math.round(conv) + ' rpm at ' + u.tq(tq) + ' in gear ' + gear + '.',
            causes: ['Lock-up clutch overwhelmed by the torque', 'Converter pressure or adaptation', 'Worn converter clutch'], action: 'Ease off and mention it to whoever tunes the gearbox. It also heats the gearbox oil.' }));
    }
    _fuelQuality(p, up) {
        const oct = this.g('octAdapt', 600000), eth = this.g('ethanol', 600000);
        if (oct !== null && up > 120000) {
            const ron = 98 - 7 * oct, need = p.map === '91' ? 95 : 98;
            this.alert('fuel', 'octane', this.hold('oct', need - ron >= 3, 70000), 1, () => ({ title: 'Fuel acts like lower octane', detail: 'Knock control has adapted to about ' + ron.toFixed(0) + ' RON. ' + p.map.toUpperCase() + ' premium is about ' + need + ' RON.',
                causes: ['Weak or old fuel in the tank', 'Mostly 87 or 89 left from an earlier fill', 'Hot intake air on many pulls'], action: 'Run this tank out gently and refill with ' + (p.map === '91' ? '91' : '93') + ' from a busy station.' }));
        }
        if (eth !== null && !p.ethanolMap && p.mhd !== 'stock') this.alert('fuel', 'ethanol', this.hold('eth', eth > 25, 70000), 1, () => ({ title: 'More ethanol than the map expects', detail: 'The engine estimates ' + Math.round(eth) + ' % ethanol; pump 93 has about 10 %.', causes: ['E85 was mixed in', 'Mixture adaptation far off (air leak)'], action: 'Use an ethanol map, or fill up with plain 93.' }));
        else this.alert('fuel', 'ethanol', false);
    }
    _tyres() {
        const u = this.u;
        [['FL', 'Front left'], ['FR', 'Front right'], ['RL', 'Rear left'], ['RR', 'Rear right']].forEach((w) => {
            const p = this.g('p' + w[0], 900000), tg = this.g('pt' + w[0], 86400000), id = 'tyre-' + w[0];
            if (p === null) return;
            const h = this.tyreHist[w[0]] || (this.tyreHist[w[0]] = []);
            if (!h.length || this.t - h[h.length - 1][0] > 20000) { h.push([this.t, p]); while (this.t - h[0][0] > 900000) h.shift(); }
            const fall = h[0][1] - p, ref = tg !== null ? tg : 2.3, f = p / ref;
            const fast = fall >= 0.3 && f < 0.95, s2 = f < 0.8 || fast, s1 = f < 0.9;
            this.alert('tyre', id, this.hold(id, s1 || s2, 5000), s2 ? 2 : 1, () => ({ title: w[1] + ' tire is ' + (fast ? 'losing air' : 'low'), detail: u.press(p) + (tg !== null ? ', target ' + u.press(tg) : '') + (fast ? '. It lost ' + u.press(fall) + ' in the last minutes.' : '.'),
                causes: fast ? ['Puncture', 'Valve or bead leak'] : ['Slow leak'].concat(this.outside() === null || this.outside() < 12 ? ['Cold weather' + (this.outside() !== null ? ': ' + u.temp(this.outside()) + ' outside. Tires lose about 1 psi per 10 °F' : '')] : []), action: s2 ? 'Slow down, no hard corners. Check it at the next safe place.' : 'Top it up when the tires are cold, then reset the monitor.' }));
        });
    }
    _setup(p) {
        const bad = conflicts(p);
        ['cfg-fuel', 'cfg-dp', 'cfg-xhp'].forEach((id) => { const c = bad.find((x) => x.id === id); if (c) this.alert('boost', id, true, c.sev, c); else if (this.active[id]) { this.drop(id); if (this.o.onClear) this.o.onClear(id); } });
    }

    /** One line per system for the Status page: { id, name, state: -1 no data | 0 ok | 1 | 2 | 3, value } */
    status(dtc) {
        const u = this.u, v = {};
        const c = this.coolant(), o = this.oilT(), op = this.oilP(), b = this.boost(), bt = this.boostTgt(), r = this.g('retard'), rail = this.g('rail'), railT = this.g('railTgt'), go = this.g('gearOil', 20000), vo = this.volts();
        const ps = ['FL', 'FR', 'RL', 'RR'].map((w) => this.g('p' + w, 900000)).filter(num);
        v.cool = c === null ? null : u.temp(c);
        v.oil = o === null && op === null ? null : (o === null ? '--' : u.temp(o)) + (op !== null ? ' · ' + u.press(op, u.us ? 0 : 1) : '');
        v.boost = b === null || bt === null ? null : u.press(b);
        v.fuel = rail === null || railT === null ? null : u.rail(rail);
        v.knock = r === null ? null : (Math.abs(r) < 0.05 ? 'No' : Math.abs(r).toFixed(1) + '°') + ' pull';
        v.mis = MIS.some((k) => this.g(k, 8000) !== null) ? (this.misNow ? this.misNow + ' recent' : 'None') : null;
        v.gbx = go === null ? null : u.temp(go);
        v.elec = vo === null ? null : vo.toFixed(1) + ' V';
        v.tyre = ps.length === 4 ? u.press(Math.min.apply(null, ps), u.us ? 0 : 1) + ' lowest' : null;
        v.dtc = dtc ? dtc.text : null;
        // partly blind: the main value is there but something the system's verdict needs is not
        const part = { oil: op === null && this.engine, knock: false };
        return SYSTEMS.map((s) => {
            const worst = Object.keys(this.active).map((k) => this.active[k]).filter((a) => a.sys === s.id).reduce((m, a) => Math.max(m, a.sev), 0);
            const sev = s.id === 'dtc' && dtc ? Math.max(worst, dtc.sev) : worst;
            return { id: s.id, name: s.name, state: sev || (v[s.id] === null ? -1 : 0), value: v[s.id] === null ? 'No data' : v[s.id], part: part[s.id] ? 'pressure not available' : '' };
        });
    }
    worst() { return Object.keys(this.active).reduce((m, k) => Math.max(m, this.active[k].sev), 0); }
}
module.exports = { Checks, SYSTEMS };

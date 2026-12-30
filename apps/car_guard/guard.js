'use strict';
/**
 * guard.js - Car Guard's engine: runs from the moment the car starts the app, with or without its page.
 * Car signals + engine / gearbox readings -> store -> checks and pulls -> alerts (history, cluster banner, page).
 */
const fs = require('fs');
const path = require('path');
const Car = require('./kit/car');
const { Link } = require('./link');
const { Poller, Store } = require('./poller');
const { Checks } = require('./checks');
const { Pulls } = require('./pulls');
const { Faults } = require('./faults');
const { ClusterBanner } = require('./cluster');
const { Units, num } = require('./units');
const { profile } = require('./profile');
const { Demo, MODES } = require('./demo');
const { IGN, knockRecord } = require('./values');

const TPMS = 'de.bmw.infotainment.vehicle.TPMS', VEH = 'de.bmw.infotainment.vehicle.Vehicle';
const DRIVE_UNITS = [0x12, 0x18, 0x29];
const SHOW_MS = { 1: 7000, 2: 12000, 3: 20000 }, AGAIN_MS = { 1: 600000, 2: 60000, 3: 25000 };

class Guard {
    constructor(bg) {
        this.log = bg.log; this.settings = bg.settings; this.dir = bg.dataDir;
        const get = (k) => bg.settings.get(k);
        this.get = get; this.units = new Units(get); this.profile = () => profile(get);
        this.link = new Link(bg.signals, bg.log);
        this.real = this._side(false);
        this.practice = null;
        this.poller = new Poller(this.link, this.real.store, bg.log, () => ({ engine: !!this.real.checks.engine, load: !!this.real.checks.fastNow }));
        this.faults = new Faults(this.link, bg.log, bg.dataDir, (fresh, first) => this._newFaults(fresh, first));
        this.banner = new ClusterBanner(bg.log);
        this.shown = {}; this.listeners = []; this.scanDone = 0; this.quickAt = 0; this.dirtyAt = 0;
        this.press = null;
        this._signals(bg);
    }
    /** the real car's half, or practice mode's: each has its own store, checks, pulls and history */
    _side(demo) {
        const s = { demo, store: new Store(), alerts: [], pulls: [], trace: [] };
        if (!demo) {
            const rd = (f) => { try { const j = JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')); return Array.isArray(j) ? j : []; } catch (e) { return []; } };
            s.alerts = rd('alerts.json'); s.pulls = rd('pulls.json');
        }
        const kf = path.join(this.dir, 'knock.json');
        let seen; if (!demo) try { seen = JSON.parse(fs.readFileSync(kf, 'utf8')).total; } catch (e) { /* first run */ }
        s.checks = new Checks({ skSeen: seen, skRow: () => (demo ? '' : this.knockLine(this.knocks()[0])),
            onSk: (n) => { if (demo) return; this.log.info('pre-ignition counter ' + n + ': ' + JSON.stringify(this.knocks().slice(0, 5))); try { fs.writeFileSync(kf, JSON.stringify({ total: n, record: this.poller.record })); } catch (e) { this.log.warn('knock.json not saved: ' + e.message); } },
            store: s.store, units: this.units, profile: this.profile, linkOk: (t) => demo || t - this.poller.lastOk < 8000 || this.faults.scanning,
            onAlert: (a) => this._alert(s, a), onClear: (id) => { const e = s.alerts.find((x) => x.id === id); if (e && !e.end) { e.end = Date.now(); this._save(s); } } });
        s.pull = new Pulls({ profile: this.profile, history: () => s.pulls, onPull: (p) => this._pull(s, p) });
        return s;
    }
    /** what the page shows */
    get view() { return this.practice || this.real; }

    _signals(bg) {
        const S = this.real.store, corners = [['FL', 'FLH'], ['FR', 'FRH'], ['RL', 'RLH'], ['RR', 'RRH']];
        const bar = (raw) => {
            if (!num(raw) || raw >= 65532) return null;
            const v = raw * 0.1, u = this.press;
            // without the car's unit: bar, psi and kPa tire pressures don't overlap
            const b = u === 'bar' ? v : u === 'psi' ? v / 14.5038 : u === 'kpa' ? v / 100 : v <= 6 ? v : v < 60 ? v / 14.5038 : v / 100;
            return b >= 0.4 && b <= 6 ? b : null;
        };
        const ty = (pre, field) => (v) => { try { corners.forEach((c) => { const b = bar(v && v[field + c[1]]); if (b !== null) S.set(pre + c[0], b); }); } catch (e) { /* a field this car hasn't got */ } };
        const extra = {};
        // a car may not notify the tires, only answer when asked: asked again every 20 s while the engine runs (_second)
        const tires = { statusTyrePressure: ty('p', 'actualValuePressureTyre'), statusTargetTyrePressure: ty('pt', 'targetPressureTyre') };
        this.askTires = () => {};
        Promise.resolve(bg.signals.watch(TPMS, '1', tires, bg.log)).then((w) => {
            this.askTires = () => { if (w && w.proxy && w.available) Object.keys(tires).forEach((f) => w.proxy.getValue(f, 3000).then((v) => tires[f](v)).catch(() => {})); };
        }).catch((e) => bg.log.warn('tires: ' + (e && e.message || e)));
        // 0.5 degrees C a bit from -40, 255 = no value; sent when it changes
        extra['de.bmw.infrastructure.EnvironmentalInformation'] = { ExteriorTemperature: (v) => { const r = v && v.temperatureExterior; if (num(r) && r !== 255) S.set('outside', r * 0.5 - 40); } };
        extra[VEH] = { statusNewCurrentUnitsStatusExt: (v) => {
            const x = v && v.unitOfMeasurementAirPressure, n = { 1: 'bar', 2: 'kpa', 3: 'psi' }[x] || (/^(bar|kpa|psi)$/i.test(String(x)) ? String(x).toLowerCase() : null);
            if (n) this.press = n;
        } };
        // (the kit's own demo drive is never wanted here: a safety app doesn't invent a car)
        const quiet = { log: bg.log, signals: bg.signals, spec: bg.spec, dataDir: bg.dataDir, settings: { get: (k) => (k === 'demo' ? 'off' : bg.settings.get(k)), onChange() {} } };
        this.car = new Car(quiet, ['rpm', 'speed', 'accel', 'temps', 'gear', 'torque'], extra);
    }
    start() {
        this.poller.start();
        const guard = (fn, what) => () => { try { fn(); } catch (e) { if (!this['err' + what] || Date.now() - this['err' + what] > 30000) { this['err' + what] = Date.now(); this.log.error(what + ': ' + (e && e.stack || e)); } } };
        this.timers = [setInterval(guard(() => this._tick(), 'tick'), 100), setInterval(guard(() => this._second(), 'second'), 1000)];
        this.log.info('Car Guard running: ' + this.profile().key);
    }
    stop() { (this.timers || []).forEach(clearInterval); this.poller.stop(); this.banner.hide(); }

    _tick() {
        const now = Date.now(), d = this.car.data(), at = this.car.lastCar, S = this.real.store;
        if (at) {
            S.set('busRpm', d.rpm, at); S.set('speed', d.speed, at); S.set('gLong', d.gLong, at); S.set('coolant', d.coolant, at); S.set('oil', d.oil, at); S.set('busTorque', d.torque, at);
            if (d.gear !== undefined && !d.gearGuessed) S.set('busGear', d.gear, at);
        }
        this._run(this.real, now);
        const mode = this.get('practice');
        if (MODES.indexOf(mode) >= 0 && !this.real.checks.engine) {
            if (!this.practice || this.practice.mode !== mode) {
                this.practice = this._side(true); this.practice.mode = mode; this.practice.demo = true;
                this.practice.sim = new Demo(this.practice.store, mode);
                this.practice.sim.t0 = now;
                this.practice.checks.ratio = { 3: { n: 60, k: 2.17 }, 6: { n: 60, k: 1 } };       // (a real car's gears are learned while cruising)
            }
            this.practice.sim.step(now);
            this._run(this.practice, now);
        } else if (this.practice) { this.practice = null; if (this.real.checks.engine && mode !== 'off') { this.log.info('the engine runs: practice mode off'); this.settings.set('practice', 'off'); } this.banner.hide(); this.shown = {}; }
    }
    _run(s, now) {
        const c = s.checks, S = s.store;
        c.tick(now);
        if (!c.engine) { s.pull.reset(); return; }
        const g = (k, a) => S.get(k, now, a || 1200), tq = g('torque'), rpm = g('busRpm', 1200);
        s.pull.feed(now, { rpm: rpm !== null ? rpm : g('rpm'), pedal: g('pedal'), gear: c.gear, torque: tq !== null ? tq : g('busTorque'), boost: c.boost(), tgt: c.boostTgt(),
            rail: g('rail'), railT: g('railTgt'), lam: g('lambda'), lamT: g('lambdaTgt'), iat: g('iat', 3000), retard: g('retard'), wg: g('wg'), thr: g('throttle'), baro: g('baro', 120000),
            ign: IGN.every((k) => g(k) !== null) ? IGN.map((k) => g(k)) : null, speed: g('speed'), g: g('gLong'), out: c.outside(), at: S.at('boostAbs'), ignAt: S.at('ign1'), lag: c.lagNow, rpmB: g('rpm') });
        if (!s.traceAt || now - s.traceAt >= 200) {
            s.traceAt = now;
            s.trace.push([now, c.boost(), c.boostTgt()]);
            while (s.trace.length && now - s.trace[0][0] > 30000) s.trace.shift();
        }
    }
    /** the fault memories: all units once after a start, while standing or cruising; the driving ones every 3 minutes */
    _second() {
        const c = this.real.checks, now = Date.now();
        if (this.dirtyAt && now - this.dirtyAt > 1500) { this.dirtyAt = 0; this._write(); }
        // a stop alert stays on the cluster for as long as it lasts
        const v = this.view, stop = Object.keys(v.checks.active).map((k) => v.checks.active[k]).find((a) => a.sev === 3);
        if (stop && now - (this.shown[stop.id] || 0) > AGAIN_MS[3]) this._banner(stop);
        if (!c.engine) { this.scanDone = 0; this.quickAt = 0; return; }
        if (now - (this.tiresAt || 0) > 20000) { this.tiresAt = now; this.askTires(); }
        const up = now - c.running, still = !((this.real.store.get('speed', now, 5000) || 0) > 3), calm = !c.loadNow && !this.real.pull.recording;
        if (!calm || !this.link.up || !this.poller.probed || this.faults.scanning || this.get('autoScan') === false) return;
        if (this.scanDone !== c.running && ((still && up > 12000) || up > 180000)) { this.scanDone = c.running; this.quickAt = now; this.faults.scan().catch(() => {}); } else if (this.quickAt && now - this.quickAt > 180000) { this.quickAt = now; this.faults.quick(DRIVE_UNITS).catch((e) => this.log.warn('fault check: ' + (e && e.message || e))); }
    }
    knocks() { return this.poller && this.poller.record ? knockRecord(this.poller.record) : []; }
    knockLine(k) { return k ? k.rpm + ' rpm, ' + k.load + ' % load, coolant ' + this.units.temp(k.cool) + ', intake ' + this.units.temp(k.iat) : ''; }
    /** the Faults page's list: the engine's pre-ignition record on top, when it has one, then the fault codes */
    faultRows() {
        const n = this.real.checks.sk, K = this.knocks();
        const head = n > 0 ? [{ unit: 'DME engine', addr: 0x12, code: 'record', text: 'Pre-ignition counter: ' + n + ' since the engine was new', active: false, sev: 0, ignore: true,
            means: K.length ? 'Latest entries: ' + K.slice(0, 3).map((k) => this.knockLine(k)).join('. ') + '.' : 'The engine gives no details of them.', action: 'Not a fault code. What matters is whether the number goes up.' }] : [];
        return head.concat(this.faults.list);
    }
    scanNow() { return this.faults.scan(); }

    _alert(s, a) {
        const now = Date.now(), last = s.alerts.find((x) => x.id === a.id), rec = { id: a.id, sys: a.sys, sev: a.sev, t: now, title: a.title, detail: a.detail, causes: a.causes || [], action: a.action || '', n: 1 };
        // the same thing again within 10 minutes is one entry with a count
        if (last && now - (last.end || last.t) < 600000 && last.title === a.title) { Object.assign(last, rec, { n: last.n + (last.end ? 1 : 0), t: now, first: last.first || last.t }); delete last.end; s.alerts.splice(s.alerts.indexOf(last), 1); s.alerts.unshift(last); } else s.alerts.unshift(rec);
        s.alerts.length = Math.min(s.alerts.length, 60);
        if (!s.demo) this.log.warn('alert ' + a.sev + ' ' + a.id + ': ' + a.title + ' | ' + a.detail);
        this._save(s);
        // practice mode never puts anything on the cluster by itself
        if (s === this.view && !s.demo && (!this.shown[a.id] || now - this.shown[a.id] > AGAIN_MS[a.sev])) this._banner(a);
        this.listeners.forEach((fn) => { try { fn(a); } catch (e) { /* the page's */ } });
    }
    _banner(a) {
        this.shown[a.id] = Date.now();
        const min = { all: 1, important: 2, stop: 3 }[this.get('cluster')];
        if (!min || a.sev < min || (this.view.demo && !a.test)) return;
        this.banner.show({ sev: a.sev, title: a.title, line: a.sev === 1 ? a.detail : (/^[^.]+\./.exec(a.action || '') || [a.detail])[0] }, SHOW_MS[a.sev]);
    }
    testBanner() { this.banner.show({ sev: 0, title: 'Test: alerts show up here', line: 'This is where Car Guard warns you while driving.' }, 6000); }

    _pull(s, p) {
        s.pulls.unshift(p); s.pulls.length = Math.min(s.pulls.length, 30);
        if (!s.demo) this.log.info('pull: ' + p.verdict + ' ' + p.head + ', ' + [p.hp && p.hp + ' hp', p.tq && p.tq + ' Nm', num(p.boost) && p.boost.toFixed(2) + ' bar'].filter(Boolean).join(', ') + (p.why.length ? ' | ' + p.why.join(' | ') : ''));
        if (p.verdict === 'low' || p.verdict === 'high' || p.verdict === 'watch') {
            // what a live check already said during the pull isn't said again
            const said = s.alerts.some((a) => Date.now() - a.t < 15000 && ['boost', 'fuel', 'knock'].indexOf(a.sys) >= 0);
            if (!said) this._alert(s, { id: 'pull', sys: 'boost', sev: p.verdict === 'high' && p.rows.boost === 'high' ? 2 : 1, title: 'Last pull: ' + p.head.charAt(0).toLowerCase() + p.head.slice(1), detail: this.pullLine(p), causes: p.why, action: 'Open Pulls to see it against what is normal for this setup.' });
            const e = s.alerts.find((x) => x.id === 'pull'); if (e && !e.end) e.end = Date.now();
        }
        this._save(s);
    }
    pullLine(p) { return [p.hp ? p.hp + ' hp' : null, p.tq ? this.units.tq(p.tq) : null, num(p.boost) ? this.units.press(p.boost) + ' boost' : null].filter(Boolean).join(', ') + '.'; }
    _newFaults(fresh, first) {
        const top = fresh.slice().sort((a, b) => b.sev - a.sev || (b.active ? 1 : 0) - (a.active ? 1 : 0))[0], n = fresh.length, act = fresh.filter((f) => f.active).length;
        const e = first && n > 1 ? { title: n + ' fault codes found' + (act ? ', ' + act + ' active' : ', none active'), detail: 'Most important: ' + top.unit + ', ' + top.text } : { title: (n > 1 ? n + ' new fault codes' : 'New fault code') + ' in ' + top.unit, detail: top.code + ': ' + top.text };
        this._alert(this.real, { id: 'dtc', sys: 'dtc', sev: Math.max(1, top.sev), title: e.title, detail: e.detail, causes: [top.means], action: top.action });
        const a = this.real.alerts.find((x) => x.id === 'dtc'); if (a) a.end = Date.now();
    }
    clearAlerts() { this.view.alerts = this.view.alerts.filter((a) => !a.end && this.view.checks.active[a.id]); this._save(this.view); }
    clearPulls() { this.view.pulls.length = 0; this._save(this.view); }

    _save(s) { if (!s.demo && !this.dirtyAt) this.dirtyAt = Date.now(); }
    _write() {
        const w = (f, v) => { const p = path.join(this.dir, f); try { fs.writeFileSync(p + '.tmp', JSON.stringify(v)); fs.renameSync(p + '.tmp', p); } catch (e) { this.log.warn(f + ' not saved: ' + e.message); } };
        w('alerts.json', this.real.alerts); w('pulls.json', this.real.pulls);
    }

    /** the whole car in one word for the Status page */
    overall() {
        const s = this.view, c = s.checks, dtc = s.demo ? { sev: 0, text: 'None' } : this.faults.summary(), rows = c.status(dtc);
        const act = Object.keys(c.active).map((k) => c.active[k]).sort((a, b) => b.sev - a.sev || b.t - a.t);
        // over isn't the same as fine: what was raised since the engine started stays on the page until it is cleared
        // in Alerts or the engine is started again (the last hour, with the engine off)
        const since = c.running || Date.now() - 3600000;
        const recent = s.alerts.filter((a) => a.end && a.t >= since && !c.active[a.id] && ['cold-hard', 'link', 'dtc'].indexOf(a.id) < 0).sort((a, b) => b.sev - a.sev || b.t - a.t);
        recent.forEach((a) => { const r = rows.find((x) => x.id === a.sys); if (r && r.state <= 0) { r.state = 1; r.seen = true; } });
        const blind = rows.filter((r) => r.state < 0), engine = !!c.engine, reading = engine && !s.demo && !this.poller.probed;
        return { rows, active: act, recent, blind, engine, reading, progress: this.poller.progress, dtc, sev: Math.max(c.worst(), dtc ? dtc.sev : 0) };
    }
}
module.exports = Guard;

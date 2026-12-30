'use strict';
/**
 * pulls.js - records every full throttle pull by itself and says whether boost, torque and power were normal for
 * the tune in My car, and if not, why.
 *
 * Power is the engine computer's own torque x rpm (crank). "Road" is a second opinion from the acceleration sensor
 * and the car's weight; it is only an estimate and never decides anything alone. Once five normal pulls are on
 * record for the same setup, a new one is also compared with this car's own middle value.
 */
const { num } = require('./units');
const { IGN } = require('./values');
const { HP_W, PSI } = require('./profile');
const max = (a) => (a.length ? Math.max.apply(null, a) : null), min = (a) => (a.length ? Math.min.apply(null, a) : null);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
/** the highest value once each is replaced by the middle of it and its neighbours: one odd reading can't be a peak */
function peak(pts, f) {
    let best = null;
    for (let i = 1; i + 1 < pts.length; i++) {
        const v = median([f(pts[i - 1]), f(pts[i]), f(pts[i + 1])].filter(num));
        if (num(v) && (!best || v > best.v)) best = { v, rpm: Math.round(pts[i].rpm) };
    }
    return best;
}

class Pulls {
    constructor(o) { this.o = o; this.cur = null; this.lowSince = 0; }      // o: { profile, history: () => [pull], onPull(pull) }
    get recording() { return !!this.cur; }

    /** once per tick with the values of this moment */
    feed(t, x) {
        const on = num(x.pedal) && x.pedal > 88 && num(x.rpm) && x.rpm > 1700;
        if (on) {
            if (!this.cur) this.cur = { t0: t, pts: [], gearT: t, gear: x.gear };
            this.lowSince = 0;
        } else if (this.cur) {
            if (!this.lowSince) this.lowSince = t;
            if (t - this.lowSince > 450) { const c = this.cur; this.cur = null; this.finish(c, t); }
            return;
        }
        const c = this.cur;
        if (!c) return;
        if (x.gear !== c.gear) { c.gear = x.gear; c.gearT = t; }
        c.pts.push(Object.assign({ t: t - c.t0, shift: (t - c.gearT < (this.o.profile().cut ? 900 : 500) && t - c.t0 > 500) || !!x.lag }, x));
        if (c.pts.length > 400) { this.cur = null; this.finish(c, t); }
    }
    reset() { this.cur = null; this.lowSince = 0; }

    finish(c, t) {
        const p = this.o.profile(), all = c.pts, pts = all.filter((q) => !q.shift);
        if (pts.length < 12 || pts[pts.length - 1].t - pts[0].t < 1500) return null;
        const seg = {};
        pts.forEach((q) => { (seg[q.gear || 0] = seg[q.gear || 0] || []).push(q); });
        const gear = Object.keys(seg).sort((a, b) => (max(seg[b].map((q) => q.rpm)) - min(seg[b].map((q) => q.rpm))) - (max(seg[a].map((q) => q.rpm)) - min(seg[a].map((q) => q.rpm))))[0];
        const span = max(seg[gear].map((q) => q.rpm)) - min(seg[gear].map((q) => q.rpm));
        if (span < 900) return null;
        const col = (k, f) => pts.filter(f || (() => true)).map((q) => q[k]).filter(num);
        const up = (q) => q.rpm > 3000;
        const tq = peak(pts, (q) => q.torque), hp = peak(pts, (q) => (num(q.torque) ? q.torque * q.rpm * Math.PI / 30 / HP_W : NaN)), bo = peak(pts, (q) => q.boost);
        const maxRpm = max(col('rpm'));
        const r = {
            at: t, gear: Number(gear) || null, from: Math.round(pts[0].rpm), to: Math.round(maxRpm), key: p.key, title: p.title,
            hp: hp && Math.round(hp.v), hpRpm: hp && hp.rpm, tq: tq && Math.round(tq.v), tqRpm: tq && tq.rpm, boost: bo && bo.v, boostRpm: bo && bo.rpm,
            tgt: max(col('tgt', up)), iat: max(col('iat')), retard: max(col('retard').map(Math.abs)), baro: median(col('baro')), out: median(col('out')),
            fullBoost: pts.filter(up).length >= 7, fullPower: maxRpm > 5200 && (Number(gear) || 3) >= 2,
        };
        // the steady part above 3,000 rpm: wanted against got
        // only separate readings count (between two, the last one is still in the store), and not while boost builds
        let was = 0;
        const own = pts.filter((q) => { const n = q.at !== undefined && q.at !== was; was = q.at; return n; });
        const both = own.filter((q, i) => up(q) && num(q.boost) && num(q.tgt) && q.tgt > 0.4 && q.t > 1000 && i > 0 && num(own[i - 1].boost) && q.boost - own[i - 1].boost < 0.07 && own[i - 1].boost - q.boost < 0.2);
        const second = (a) => { const s = a.filter(num).sort((x, y) => y - x); return s.length > 1 ? s[1] : null; };
        r.reads = own.length;
        r.under = both.length >= 3 ? median(both.map((q) => q.tgt - q.boost)) : null;
        r.railDrop = second(own.filter((q) => num(q.rail) && num(q.railT)).map((q) => q.railT - q.rail));
        r.lean = second(own.filter((q) => up(q) && num(q.lam) && num(q.lamT) && q.tgt > 0.4 && q.boost > 0.35).map((q) => q.lam - q.lamT));
        r.wg = mean(col('wg', up));
        const th = col('thr', up); r.thrMin = th.length ? min(th) / Math.max(1, max(th)) : null;
        let igWas = 0;
        const ig = pts.filter((q) => { const n = q.ignAt !== igWas; igWas = q.ignAt; return n && up(q) && q.ign && q.t > 900; }).map((q) => q.ign);
        r.cyl = null;
        if (ig.length >= 3) {
            const avg = IGN.map((k, i) => median(ig.map((g) => g[i]))), m = median(avg), w = avg.indexOf(min(avg));
            if (m - avg[w] >= 3) r.cyl = { n: w + 1, deg: m - avg[w] };
        }
        r.road = this._road(pts, p, Number(gear));
        r.curve = this._curve(own.filter((q) => String(q.gear || 0) === gear));
        Object.assign(r, judge(r, p, this.o.history()));
        this.o.onPull(r);
        return r;
    }
    /** crank power from the acceleration sensor (which feels hills too), the weight and the air: an estimate */
    _road(pts, p, gear) {
        if (gear < 2) return null;
        const w = pts.filter((q) => num(q.g) && num(q.speed) && q.speed > 40).map((q) => {
            const v = q.speed / 3.6;
            return { rpm: q.rpm, w: (p.weight * (q.g * 9.80665 * 1.04 + 0.13) + 0.38 * v * v) * v / 0.83 / HP_W };
        });
        const k = peak(w, (q) => q.w);
        return k ? Math.round(k.v) : null;
    }
    _curve(pts) {
        const n = Math.min(60, pts.length), out = [];
        pts = pts.slice().sort((a, b) => a.rpm - b.rpm);
        for (let i = 0; i < n; i++) {
            const q = pts[Math.floor(i * (pts.length - 1) / Math.max(1, n - 1))], r1 = (v, k) => (num(v) ? Math.round(v * k) / k : null);
            out.push([Math.round(num(q.rpmB) ? q.rpmB : q.rpm), r1(q.boost, 1000), r1(q.tgt, 1000), r1(q.torque, 1), r1(q.t, 1)]);
        }
        return out;
    }
}

/** how much of the usual power this air allows (1 = a mild day at sea level): the pressure and the intake temperature, which
 *  follows the weather; without an intake reading, what the outside temperature usually leads to */
function airOf(r) {
    const t = num(r.iat) ? r.iat : num(r.out) ? r.out + 15 : 35;
    return Math.max(0.75, Math.min(1, r.baro || 1.013)) * (1 - Math.max(0, Math.min(0.1, (t - 40) * 0.003)));
}
/** verdict: 'ok' | 'low' | 'high' | 'watch' | 'short'; head: one line; why: [reasons, best first]; rows: value against window */
function judge(r, p, history) {
    const why = [], out = { verdict: 'ok', head: '', why, rows: {} };
    // thin or hot air makes less, and that isn't a fault
    const air = airOf(r);
    const w = { boost: [p.boost[0], p.boost[1]], tq: [p.tq[0] * air, p.tq[1]], hp: [p.hp[0] * air, p.hp[1]] };
    const cmp = (k, use) => { const v = r[k]; out.rows[k] = !num(v) ? 'none' : !use ? 'na' : v < w[k][0] * 0.99 ? 'low' : v > w[k][1] * 1.03 ? 'high' : 'ok'; return out.rows[k]; };
    // torque held back in 1st gear on purpose: boost, torque and power say nothing there
    const held = p.limit1 && r.gear === 1;
    const b = cmp('boost', r.fullBoost && !held), tq = cmp('tq', r.fullBoost && !held), hp = cmp('hp', r.fullPower && !held);
    out.want = w;
    // against this car's own normal pulls
    const own = history.filter((h) => h.key === r.key && h.verdict === 'ok' && h.fullPower && num(h.hp)).slice(0, 12).map((h) => h.hp / airOf(h) * air);       // (each brought to today's air first)
    out.usual = own.length >= 5 ? Math.round(median(own)) : null;
    const lost = out.usual && r.fullPower && num(r.hp) ? 1 - r.hp / out.usual : 0;

    if (num(r.retard) && r.retard >= 3) why.push('Knock: timing pulled by up to ' + r.retard.toFixed(1) + '°. Check fuel, intake heat and plugs');
    if (num(r.railDrop) && r.railDrop > 25) why.push('Fuel pressure fell ' + Math.round(r.railDrop) + ' bar (' + Math.round(r.railDrop * PSI / 10) * 10 + ' psi) below what was asked for');
    if (num(r.lean) && r.lean > 0.07) why.push('Mixture went lean under boost');
    if (num(r.under) && r.under > 0.14) why.push('Boost stayed ' + (r.under * PSI).toFixed(1) + ' psi under target' + (num(r.wg) ? (r.wg < 20 ? ' with the wastegate shut: boost leak or tired turbo' : ' with the wastegate ' + Math.round(r.wg) + ' % open: actuator, or the engine is protecting itself') : ''));
    if (r.cyl) why.push('Cylinder ' + r.cyl.n + ' ran ' + r.cyl.deg.toFixed(1) + '° less timing than the others: plug, coil or injector');
    const real = why.length;
    const isLow = b === 'low' || tq === 'low' || hp === 'low' || lost > 0.08;
    if (isLow) {
        if (num(r.thrMin) && r.thrMin < 0.6) why.push('The engine closed the throttle: traction control or a torque limit');
        if (num(r.iat) && r.iat > 55) why.push('Hot intake air (' + Math.round(r.iat * 1.8 + 32) + ' °F' + (num(r.out) ? ', ' + Math.round(r.out * 1.8 + 32) + ' °F outside): ' + (r.out >= 30 ? 'partly the weather. Repeat on a cooler evening' : 'heat soak, not the weather. Let it cool and repeat') : '): let it cool and repeat'));
        if (!why.length && num(r.tgt) && r.tgt < p.boost[0]) why.push('The tune itself only asked for ' + (r.tgt * PSI).toFixed(1) + ' psi: wrong map loaded, a torque limit, or drive mode not in Sport');
        if (!why.length) why.push('Boost and fuel followed their targets: check that the right map is on the car, or repeat in 3rd gear from 2,500 rpm');
    }
    if (b === 'high') why.unshift('More boost than this map should make: wastegate or wrong map');
    if (!r.fullBoost && !real) { out.verdict = 'short'; out.head = 'Too short to judge'; } else if (b === 'high' || hp === 'high' || tq === 'high') {
        out.verdict = 'high'; out.head = b === 'high' ? 'Boost is above normal' : 'More power than expected';
        if (b !== 'high' && !why.length) why.push('Above the usual window for this setup. If My car is right, make sure the gearbox tune and fuel match');
    } else if (isLow) {
        out.verdict = 'low';
        out.head = lost > 0.08 && b !== 'low' && hp !== 'low' && tq !== 'low' ? 'Down ' + Math.round(lost * 100) + ' % on your usual' : [b === 'low' && 'Boost', tq === 'low' && 'torque', hp === 'low' && 'power'].filter(Boolean).join(', ') + ' below normal';
        out.head = out.head[0].toUpperCase() + out.head.slice(1);
    } else if (real) { out.verdict = 'watch'; out.head = 'Power is normal, but look at this'; } else out.head = held ? '1st gear: torque is limited, not judged' : r.fullPower ? 'Normal for this setup' : 'Boost and torque normal';
    return out;
}
module.exports = { Pulls, judge, airOf };

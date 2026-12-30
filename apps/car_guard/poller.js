'use strict';
/**
 * poller.js - reads the values of values.js in the background while the engine runs, into the store.
 *
 * After each engine start every value is asked for once on its own: which identifier this car answers, with which
 * length. After that they are read in groups, up to 8 in a request: back to back under load, about once a second
 * while cruising. Engine off: nothing is sent, so the car can go to sleep.
 */
const { DEFS, GROUPS, decode, split, EGS_GEAR, num } = require('./values');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Store {
    constructor() { this.v = {}; }
    set(k, v, t) { if (v !== null && v !== undefined && isFinite(v)) this.v[k] = { v, t: t || Date.now() }; }
    /** the value, or null when there is none or it is older than maxAge ms */
    get(k, now, maxAge) { const e = this.v[k]; return e && now - e.t <= (maxAge || 3000) ? e.v : null; }
    at(k) { return this.v[k] ? this.v[k].t : 0; }
    clear() { this.v = {}; }
}

class Poller {
    /** state: () => ({ engine: bool, load: bool }) */
    constructor(link, store, log, state) {
        this.link = link; this.store = store; this.log = log; this.state = state;
        this.use = {}; this.last = {}; this.probed = false; this.stopped = false; this.busy = null;
        this.lastOk = 0; this.missing = []; this.progress = 0; this.failed = {}; this.record = null; this.fast = [];
    }
    /** boost readings a second while pulling: the middle gap of the last ones; null while there are too few */
    rate() {
        const g = this.fast.slice(1).map((t, i) => t - this.fast[i]).filter((x) => x < 4000).sort((a, b) => a - b);
        return g.length >= 5 ? 1000 / Math.max(1, g[Math.floor(g.length / 2)]) : null;
    }
    start() { this._run().catch((e) => this.log.error('reader: ' + (e && e.stack || e))); }
    stop() { this.stopped = true; }

    async _run() {
        while (!this.stopped) {
            try { await this._step(); } catch (e) { this.log.warn('reader: ' + (e && e.message || e)); await sleep(1000); }
        }
    }
    async _step() {
        const st = this.state();
        if (!st.engine) { this.probed = false; this.progress = 0; await sleep(500); return; }
        if (!this.link.up) { await this.link.init(); if (!this.link.up) { await sleep(1000); return; } }
        if (this.busy) { await this.busy; return; }           // a fault scan has the link
        if (!this.probed) { await this._probe(); return; }
        const now = Date.now();
        let best = null, bestLate = -1;
        for (const g of GROUPS) {
            if (this.link.resting(g.ecu) || !g.keys.some((k) => this.use[k])) continue;
            const every = g.ms[st.load ? 0 : 1], since = now - (this.last[g.id] || 0);
            if (since < every) continue;
            const late = since / Math.max(every, 60);
            if (late > bestLate) { best = g; bestLate = late; }
        }
        if (!best) { await sleep(40); return; }
        this.last[best.id] = now;
        await this._group(best);
    }

    async _one(ecu, key) {
        for (const d of DEFS[key]) {
            const u = await this.link.read(ecu, [d.did], d.own ? 2500 : 900);
            if (!u) return false;                             // silence is not a refusal: asked again next time
            if (u[0] !== 0x62) continue;
            const data = u.slice(3);
            if (d.len !== null ? data.length !== d.len : data.length < (d.at || 0) + 4) continue;
            this.use[key] = d; this.lastOk = Date.now();
            this._put(key, d, data);
            return true;
        }
        this.use[key] = null;
        return true;
    }
    async _probe() {
        const all = [];
        GROUPS.forEach((g) => g.keys.forEach((k) => all.push([g.ecu, k])));
        this.use = {}; this.failed = {};
        let answered = 0;
        for (let i = 0; i < all.length; i++) {
            if (!this.state().engine || this.stopped) return;
            if (this.link.resting(all[i][0])) continue;
            if (await this._one(all[i][0], all[i][1])) answered++;
            this.progress = (i + 1) / all.length;
        }
        if (!answered) { this.log.warn('the engine unit gave no answer, trying again'); await sleep(5000); return; }
        this.missing = all.map((x) => x[1]).filter((k) => !this.use[k]);
        this.probed = true;
        this.log.info('reading ' + (all.length - this.missing.length) + ' values' + (this.missing.length ? '; not on this car: ' + this.missing.join(', ') : ''));
    }
    async _group(g) {
        const keys = g.keys.filter((k) => this.use[k]);
        // a value that gave no answer when it was probed is tried again now and then
        const open = g.keys.find((k) => this.use[k] === undefined && Date.now() - (this.failed[k] || 0) > 30000);
        if (open) { this.failed[open] = Date.now(); await this._one(g.ecu, open); return; }
        const defs = keys.map((k) => this.use[k]);
        const u = await this.link.read(g.ecu, defs.map((d) => d.did), defs[0].own ? 2500 : 1000);
        if (!u || u[0] !== 0x62) return;
        if (defs[0].own) { this.lastOk = Date.now(); this._put(keys[0], defs[0], u.slice(3)); return; }
        const parts = split(u, defs);
        if (!parts) return;
        this.lastOk = Date.now();
        keys.forEach((k, i) => { const p = parts[defs[i].did]; if (p) this._put(k, defs[i], p); });
        // the older rail identifiers end at 327 bar and send all ones above it, which also means "no value": it is the
        // end of the scale only when the other one of the pair is up there too
        const now = Date.now(), full = (k) => { const d = this.use[k], p = d && d.cap && parts[d.did]; return !!p && p[0] === 255 && p[1] === 255; };
        const fr = full('rail'), ft = full('railTgt');
        if (fr || ft) {
            const near = (k) => (this.store.get(k, now, 60) || 0) > 270;
            if (ft && (fr ? this.store.get('busTorque', now, 3000) > 220 : near('rail') || this.store.get('busTorque', now, 3000) > 220)) this.store.set('railTgt', 327, now);
            if (fr && (ft || near('railTgt')) && this.store.get('railTgt', now, 60) !== null) this.store.set('rail', 327, now);
        }
    }
    _put(key, d, data) {
        const now = Date.now(), v = decode(d, data);
        if (v === null) return;
        if (d.own) this.record = data.slice();
        if (key === 'boostAbs' && this.state().load) { this.fast.push(now); while (this.fast.length > 30) this.fast.shift(); }
        if (key === 'egsGear') { this.store.set('eGear', EGS_GEAR[v] || 0, now); return; }
        this.store.set(key, v, now);
        if (key === 'egsIn') { const o = num(data, 2, 's16'); if (o !== null) this.store.set('egsOut', o, now); }
    }
}
module.exports = { Poller, Store };

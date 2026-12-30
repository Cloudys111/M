'use strict';
/**
 * link.js - Car Guard's only way to the control units, and it can only READ.
 *
 * Every request passes check() before it reaches the head unit's diagnostic transport (kit/diag.js):
 *   22 <DID>...        ReadDataByIdentifier, 1 to 8 identifiers, one unit
 *   19 02 0C           read pending + confirmed fault codes, one unit or all units
 * Anything else throws: no fault clearing (14), sessions (10), resets (11), security (27), writes (2E),
 * actuator control (2F), routines (31) or flashing (34-37). Nothing in this app can change the car.
 *
 * One request at a time, with a gap between two; a unit that stops answering is left alone for a while.
 */
const { Diag, parseDtcReply, hex, ALL } = require('./kit/diag');

const GAP_MS = 25, SILENT_AFTER = 6, REST_MS = 20000, MASK = 0x0C;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const byte = (b) => Number.isInteger(b) && b >= 0 && b <= 0xFF;

function check(target, sid, data) {
    const ok = byte(target) && Array.isArray(data) && data.every(byte) && (
        (sid === 0x22 && target !== ALL && data.length >= 2 && data.length <= 16 && data.length % 2 === 0)
        || (sid === 0x19 && data.length === 2 && data[0] === 0x02 && data[1] === MASK));
    if (!ok) throw new Error('read-only: refused a request (service ' + (byte(sid) ? hex(sid) : sid) + ')');
}

class Link {
    constructor(signals, log, diag) {
        this.log = log;
        this.d = diag || new Diag(signals, log);
        this.d.quiet = true; this.d.busyLog = false; this.d.busyMs = 100;
        this.chain = Promise.resolve(); this.next = 0;
        this.miss = {}; this.rest = {};
        this.sent = 0; this.answered = 0; this.started = null;
    }
    init() {
        if (!this.started) this.started = Promise.resolve().then(() => this.d.init()).catch((e) => { this.started = null; throw e; });
        return this.started;
    }
    get up() { return !!(this.d.p && this.d.available); }
    resting(ecu) { return (this.rest[ecu] || 0) > Date.now(); }
    wake(ecu) { delete this.rest[ecu]; delete this.miss[ecu]; }

    _queue(fn) {
        const run = async () => {
            const wait = this.next - Date.now();
            if (wait > 0) await sleep(wait);
            try { return await fn(); } finally { this.next = Date.now() + GAP_MS; }
        };
        const p = this.chain.then(run, run);
        this.chain = p.catch(() => {});
        return p;
    }

    /** the unit's reply bytes, or null (no answer) */
    async _ask(ecu, sid, data, ms, accept) {
        check(ecu, sid, data);
        if (this.resting(ecu)) return null;
        return this._queue(async () => {
            this.sent++;
            let u = null;
            try { u = await this.d.physical(ecu, sid, data, ms, accept, { hardTimeoutMs: ms * 4 }); } catch (e) { u = null; }
            if (u) { this.answered++; this.miss[ecu] = 0; return u; }
            this.miss[ecu] = (this.miss[ecu] || 0) + 1;
            if (this.miss[ecu] >= SILENT_AFTER) { this.rest[ecu] = Date.now() + REST_MS; this.miss[ecu] = 0; this.log.info('unit ' + hex(ecu) + ' is not answering, asked again in ' + REST_MS / 1000 + ' s'); }
            return null;
        });
    }
    read(ecu, dids, ms) {
        const data = [];
        dids.forEach((d) => data.push((d >> 8) & 0xFF, d & 0xFF));
        return this._ask(ecu, 0x22, data, ms || 1200,
            (u) => (u[0] === 0x62 && dids.indexOf((u[1] << 8) | u[2]) >= 0) || (u[0] === 0x7F && u[1] === 0x22));
    }
    /** one unit's faults: [{ code, status }] or null */
    async faults(ecu) {
        const u = await this._ask(ecu, 0x19, [0x02, MASK], 2500, (x) => (x[0] === 0x59 && x[1] === 0x02) || (x[0] === 0x7F && x[1] === 0x19));
        const p = parseDtcReply(u, [0x02, MASK]);
        return p.ok ? p.dtcs : null;
    }
    /** every unit's faults: Map(address -> [{ code, status }]) */
    faultsAll() {
        const data = [0x02, MASK];
        check(ALL, 0x19, data);
        return this._queue(async () => {
            const out = new Map();
            (await this.d.functional(0x19, data)).forEach((u, addr) => { const p = parseDtcReply(u, data); if (p.ok) out.set(addr, p.dtcs); });
            return out;
        });
    }
}
module.exports = { Link, check };

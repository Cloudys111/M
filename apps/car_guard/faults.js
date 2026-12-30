'use strict';
/**
 * faults.js - the fault memories: reading them, their text (Fault Scanner's database, dtc_db.pack), and what a
 * fault means for this car. Reads only; clearing is left to Fault Scanner or a workshop.
 */
const fs = require('fs');
const path = require('path');
const { hex } = require('./kit/diag');
const ECU = (() => { try { return require('./kit/ecus'); } catch (e) { return {}; } })();
const NAMES = ECU.ECU || ECU;

let db = null;
const DB = () => { if (!db) { try { db = require('./kit/pack').open(path.join(__dirname, 'dtc_db')); } catch (e) { db = { json: () => ({}), get: () => undefined }; } } return db; };
let sgbd = null, unitNames = null;
const plain = (s) => String(s).replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss').replace(/[^\x20-\x7e]/g, '');
// BMW's own bulletin SIB 07 02 18 says to ignore these
const IGNORE = ['031E31', 'B7F8C5', 'B7F8FB', 'C9540C', 'CD9763', 'CD9767', 'CD990B', 'CD990E', 'D90D54', 'E10602', 'E12C4D'];

function variant(addr, id) {
    if (!sgbd) { sgbd = DB().json('sgbd_index.json'); unitNames = DB().json('unit_names.json'); }
    const v = id ? sgbd[hex(addr) + ' ' + id] : null;
    return v && /^[A-Za-z0-9_]+$/.test(v) ? v : null;
}
/** { text, sure }: sure = the text belongs to exactly this unit */
function describe(addr, code, id) {
    const D = DB(), v = variant(addr, id), a = hex(addr);
    const own = (v && D.get('tables/variant/' + v.toLowerCase() + '.json', code)) || D.get('tables/addr/' + a + '.json', code)
        || (v && D.get('texts/' + v + '.json', code)) || D.get('dtc_texts.json', a + ':' + code);
    if (own) return { text: plain(own), sure: true };
    const c = D.get('code_texts.json', code), at = c && typeof c === 'object' ? c[a] : null;
    if (at) return { text: plain(at), sure: true };
    const any = D.get('dtc_texts.json', '*:' + code) || (typeof c === 'string' ? c : null) || D.get('tables/codes.json', code);
    return any ? { text: plain(any), sure: !!v } : { text: 'No description for this code', sure: false };
}
function unitName(addr, id) {
    const v = variant(addr, id);
    if (v && unitNames[v]) return plain(unitNames[v]);
    const n = NAMES[addr];
    return typeof n === 'string' ? n : 'Unit ' + hex(addr);
}

// what a fault text means: [pattern, severity while active, meaning, what to do]; first match wins, and
// the last column says whose faults a rule is for (engine, gearbox, either; null = any unit). The patterns are
// written for the database's own wording ("Charging pressure control: Pressure insufficient").
const ENG = [0x12, 0x13], GBX = [0x18], HOT = [0x12, 0x13, 0x18];
const RULES = [
    [/^(LIN|CAN|FlexRay)?,? ?message\b|communication|\bLIN bus|\bCAN\b|FlexRay|not received|, receiver|Check Control message/i, 1, 'A control unit was not heard for a moment.', 'Often left over from flashing, coding or a low battery. It only matters if it comes back.', null],
    [/super-?knock|pre-?ignition/i, 2, 'Pre-ignition: the kind of knock that breaks pistons.', 'No boost. Check fuel, spark plugs and oil in the intake first.', ENG],
    [/oil pressure.*(insufficient|too low|excessively low|below)|(insufficient|low) oil pressure/i, 3, 'The engine reported too little oil pressure.', 'Do not drive until the oil level and pressure are checked.', ENG],
    [/oil pressure|oil pump/i, 2, 'A fault in the oil pressure system.', 'Watch the oil pressure on the Live page and have it checked soon.', ENG],
    [/(coolant|engine|oil|gearbox|transmission)[^:]*:?.*(overheat|temperature (too|excessively) high|excess temperature)|overheating/i, 2, 'Something ran too hot.', 'Let it cool down and check the coolant and oil level.', HOT],
    [/misfir/i, 2, 'The engine is or was misfiring.', 'Spark plugs first, then the coil of that cylinder. No boost while it misfires.', ENG],
    [/charg(e|ing)[- ](air )?pressure(?!.*sensor).*(high|above|exceed)/i, 2, 'Boost went over the limit.', 'Stay out of boost. Check the wastegate, and that the map fits the downpipe.', ENG],
    [/charg(e|ing)[- ](air )?pressure(?!.*sensor).*(insufficient|low|deactivat|leak|below)|charge air.*leak/i, 2, 'The engine could not hold its boost.', 'Check charge pipes and clamps, then the wastegate.', ENG],
    [/charg(e|ing)[- ](air )?pressure/i, 2, 'A fault in the boost sensors or boost control.', 'No full throttle until it is checked: boost can be wrong either way.', ENG],
    [/wastegate/i, 2, 'A problem with the wastegate actuator.', 'Boost can be too low or too high. Drive gently until it is checked.', ENG],
    [/injector|injection valve/i, 2, 'A fault in an injector or its wiring.', 'No boost: a bad injector can run its cylinder lean.', ENG],
    [/(fuel|rail).*pressure|(high|low)[- ]pressure.*(fuel|pump)|fuel pump/i, 2, 'Fuel pressure was not what the engine asked for.', 'No full throttle. High pressure pump, in-tank pump, or too much ethanol.', ENG],
    [/knock (sensor|control)/i, 2, 'Knock control has a problem.', 'Without it nothing protects the engine from bad fuel. No boost.', ENG],
    [/cataly.*efficien|efficien.*cataly/i, 1, 'The catalyst cleans less than the stock one.', 'Expected with a high-flow downpipe unless the map switches this check off. Ask for a map that does.', ENG],
    [/oxygen sensor.*(behind|downstream|after|post)/i, 1, 'The sensor behind the catalyst does not read as it does on a stock car.', 'Common with a high-flow downpipe. If the text names a circuit or a swap, check its plug.', ENG],
    [/oxygen sensor|lambda/i, 2, 'A fault in the mixture sensor.', 'No boost: the engine cannot measure its mixture properly.', ENG],
    [/mixture.*(lean|rich)|mixture (control|adaptation)|fuel-air mixture/i, 2, 'The mixture is off and the engine is correcting for it.', 'Look for an air leak and a loose downpipe joint.', ENG],
    [/slip|ratio check|gear ratio|gear monitoring|not engaged/i, 2, 'The gearbox saw a clutch slip or a wrong ratio.', 'No full throttle. Check the gearbox oil, then redo the adaptations.', GBX],
    [/coolant pump|water pump|thermostat|coolant level|coolant loss|electric fan|radiator fan/i, 2, 'A fault in the cooling system.', 'Watch the coolant temperature and fix it soon: the pumps are electric and fail without a sound.', ENG],
    [/vanos|camshaft/i, 1, 'Cam timing was not where it should be.', 'Check the oil level first, then the VANOS solenoids.', ENG],
    [/air ?bag|belt tensioner|squib|restraint/i, 2, 'A fault in the airbag system.', 'It may not work in a crash. Have it checked.', null],
    [/undervoltage|supply voltage.*low|battery.*(discharg|low voltage|under)|on-board (electrical|supply).*low/i, 1, 'The 12 V supply was low at some point.', 'Usually a weak battery or a long time parked. It can cause many other codes.', null],
    [/short circuit|short to|circuit open|open circuit|cable break|line break|wiring|interrupt/i, 1, 'An electrical fault: a part, its plug or its wire.', 'Check the plug of the part the text names.', null],
];
// fault units that matter while driving: engine, gearbox, brakes, airbag, steering
const VITAL = [0x12, 0x13, 0x18, 0x29, 0x01, 0x30, 0x10];

/** a fault as shown: { addr, unit, code, text, active, lamp, sev, means, action, ignore } */
function explain(addr, d, id) {
    const x = describe(addr, d.code, id), rule = x.sure ? RULES.find((r) => (!r[4] || r[4].indexOf(addr) >= 0) && r[0].test(x.text)) : null;
    const active = !!(d.status & 0x01), lamp = !!(d.status & 0x80), vital = VITAL.indexOf(addr) >= 0, ignore = IGNORE.indexOf(d.code) >= 0;
    let sev = rule ? rule[1] : vital ? 1 : 0;
    if (!vital) sev = Math.min(sev, 1);
    if (!active && !lamp) sev = Math.min(sev, 1);
    if (ignore) sev = 0;
    return { addr, unit: unitName(addr, id), code: d.code, text: x.text, active, lamp, sev, ignore,
        means: ignore ? 'BMW lists this code as one to ignore.' : rule ? rule[2] : vital ? 'Stored by a unit that matters for driving.' : 'Stored by a comfort or body unit. It does not affect how the car drives.',
        action: ignore ? 'Nothing to do.' : rule ? rule[3] : active ? 'It is present right now: look the code up or have it read out.' : 'Not present right now. Clear it and see if it comes back.' };
}

class Faults {
    constructor(link, log, dir, onNew) {
        this.link = link; this.log = log; this.onNew = onNew; this.file = path.join(dir, 'faults.json');
        this.at = 0; this.list = []; this.units = 0; this.scanning = false; this.error = ''; this.ids = {}; this.known = null; this.mine = {};
        try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); this.at = j.at || 0; this.units = j.units || 0; this.ids = j.ids || {}; this.known = j.known || null; this.list = j.list || []; this.mine = j.mine || {}; } catch (e) { /* first run */ }
    }
    save() {
        try { fs.writeFileSync(this.file + '.tmp', JSON.stringify({ at: this.at, units: this.units, ids: this.ids, known: this.known, list: this.list, mine: this.mine })); fs.renameSync(this.file + '.tmp', this.file); } catch (e) { this.log.warn('faults not saved: ' + e.message); }
    }
    /** the driver knows this code (a part unplugged on purpose): still listed, but it no longer counts or warns */
    isMine(r) { return !!this.mine[r.addr + ':' + r.code]; }
    toggle(r) { const k = r.addr + ':' + r.code; if (this.mine[k]) delete this.mine[k]; else this.mine[k] = 1; this.save(); }
    async _id(addr) {
        if (this.ids[addr] !== undefined) return;
        const u = await this.link.read(addr, [0xF150], 2500);
        if (u && u[0] === 0x62 && u.length >= 6) this.ids[addr] = hex(((u[3] << 16) | (u[4] << 8) | u[5]) >>> 0, 6);
    }
    /** every unit; resolves true when at least one answered */
    async scan() {
        if (this.scanning) return false;
        this.scanning = true; this.error = '';
        try {
            await this.link.init();
            const all = await this.link.faultsAll();
            if (!all.size) { this.error = 'No unit answered. Is the ignition on?'; return false; }
            const rows = [];
            for (const e of Array.from(all.entries())) { if (e[1].length) { await this._id(e[0]); e[1].forEach((d) => rows.push(explain(e[0], d, this.ids[e[0]]))); } }
            this._take(rows, null, all.size);
            this.log.info('fault scan: ' + all.size + ' units, ' + rows.length + ' faults');
            return true;
        } catch (e) { this.error = 'The scan did not finish. Try again.'; this.log.warn('fault scan: ' + (e && e.message || e)); return false; } finally { this.scanning = false; }
    }
    /** only the units that matter while driving, one by one: quick enough to do on the move */
    async quick(addrs) {
        if (this.scanning) return;
        this.scanning = true;
        try {
            const rows = [], done = [];
            for (const a of addrs) {
                const f = await this.link.faults(a);
                if (!f) continue;
                done.push(a);
                if (f.length) { await this._id(a); f.forEach((d) => rows.push(explain(a, d, this.ids[a]))); }
            }
            if (done.length) this._take(rows, done, this.units);
        } finally { this.scanning = false; }
    }
    _take(rows, only, units) {
        const seen = {};
        rows = rows.filter((r) => { const k = r.addr + ':' + r.code; if (seen[k]) return false; seen[k] = true; return true; });
        this.list = (only ? this.list.filter((r) => only.indexOf(r.addr) < 0) : []).concat(rows).sort((a, b) => b.sev - a.sev || (b.active ? 1 : 0) - (a.active ? 1 : 0) || a.addr - b.addr);
        this.at = Date.now(); this.units = units;
        const first = !this.known, was = this.known || {};
        const fresh = rows.filter((r) => !r.ignore && !this.isMine(r) && r.sev > 0 && (!was[r.addr + ':' + r.code] || (r.active && was[r.addr + ':' + r.code] < 2)));
        const now = {};
        // a unit not asked this time keeps what was known of it; a fault that went and comes back is new again
        if (only) Object.keys(was).forEach((k) => { if (only.indexOf(Number(k.split(':')[0])) < 0) now[k] = was[k]; });
        rows.forEach((r) => { const k = r.addr + ':' + r.code; now[k] = Math.max(r.active ? 2 : 1, was[k] || 0); });
        this.known = now;
        this.save();
        if (fresh.length) this.onNew(fresh, first);
    }
    /** for the Status page */
    summary() {
        if (!this.at) return null;
        const mine = this.list.filter((r) => !this.isMine(r)), act = mine.filter((r) => r.active && !r.ignore), n = mine.filter((r) => !r.ignore).length;
        const sev = mine.reduce((m, r) => Math.max(m, r.active || r.lamp ? r.sev : 0), 0);
        return { sev, text: act.length ? act.length + ' active' : n ? n + ' stored' : 'None' };
    }
}
module.exports = { Faults, explain, describe, RULES };

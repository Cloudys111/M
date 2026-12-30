'use strict';
/**
 * values.js - what Car Guard reads from the engine unit (DME, 0x12) and the gearbox unit (EGS, 0x18), and how each
 * reply turns into a number. The identifiers and scalings are those of BMW's DME8FF_R (B58 / B48 G-series) as Live
 * Data uses them, and GSZFBCE's (8HP) as ZF 8HP does. Everything is kept in °C, bar, Nm and rpm.
 *
 * Each value lists candidates, best first. A candidate only counts when its reply has exactly the expected length
 * and the number lies in lo..hi, so an engine unit that uses an identifier for something else gives "no data",
 * never a wrong number.
 */
const DME = 0x12, EGS = 0x18;
const SIZE = { u8: 1, s8: 1, u16: 2, s16: 2, u32: 4 };

const c = (did, t, k, o, lo, hi) => ({ did, t, k, o: o || 0, lo, hi, len: SIZE[t] });
const V = {
    rpm: [c(0x4807, 's16', 0.5, 0, 0, 9000)],
    pedal: [c(0x5814, 's16', 0.01220703, 0, -2, 130), c(0x480B, 's16', 0.01220703, 0, -2, 130)],
    throttle: [c(0x4600, 's16', 0.0078125, 0, -5, 130)],
    torque: [c(0x5717, 's16', 0.1, 0, -500, 1500), c(0x5891, 's16', 0.5, 0, -500, 1500)],
    boostAbs: [c(0x4205, 'u16', 0.000078125, 0, 0.4, 4.5)],
    boostTgtAbs: [c(0x4AB0, 'u16', 0.0000390625, 0, 0.4, 2.6)],
    baro: [c(0x4201, 'u16', 0.0000390625, 0, 0.5, 1.15)],
    // the 350 bar pump's own pair first (the older identifiers stop at 327 bar)
    rail: [c(0x5658, 'u16', 0.02, 0, 0, 600), Object.assign(c(0x58EF, 'u16', 0.005, 0, 0, 330), { cap: 327 })],
    railTgt: [c(0x56C1, 'u16', 0.02, 0, 0, 600), Object.assign(c(0x5837, 'u16', 0.005, 0, 0, 330), { cap: 327 })],
    lambda: [c(0x5889, 'u16', 0.000244140625, 0, 0.5, 8), c(0x5640, 'u16', 0.00024414, 0, 0.5, 8)],
    lambdaTgt: [c(0x5816, 'u16', 0.000244140625, 0, 0.5, 8)],
    retard: [c(0x554C, 's8', 0.375, 0, -40, 40)],
    knock: [c(0x4A36, 'u8', 1, 0, 0, 1)],
    ign: [c(0x59FA, 's8', 0.75, 0, -60, 70)],
    ign1: [c(0x4A49, 's16', 0.1, 0, -60, 70)], ign2: [c(0x4A4A, 's16', 0.1, 0, -60, 70)], ign3: [c(0x4A4C, 's16', 0.1, 0, -60, 70)],
    ign4: [c(0x4A4D, 's16', 0.1, 0, -60, 70)], ign5: [c(0x4A4E, 's16', 0.1, 0, -60, 70)], ign6: [c(0x4A4F, 's16', 0.1, 0, -60, 70)],
    iat: [c(0x580F, 'u8', 0.75, -48, -40, 140)],
    wg: [c(0x5927, 'u8', 0.390625, 0, 0, 100)],
    wgDuty: [c(0x4AAB, 'u16', 0.001525878906, 0, 0, 100.1)],
    load: [c(0x5813, 'u8', 0.75, 0, 0, 191)],
    mis1: [c(0x4B23, 'u16', 1, 0, 0, 65000)], mis2: [c(0x4B24, 'u16', 1, 0, 0, 65000)], mis3: [c(0x4B25, 'u16', 1, 0, 0, 65000)],
    mis4: [c(0x4B30, 'u16', 1, 0, 0, 65000)], mis5: [c(0x4B31, 'u16', 1, 0, 0, 65000)], mis6: [c(0x4B32, 'u16', 1, 0, 0, 65000)],
    dmeCoolant: [c(0x4300, 's16', 0.1, -273.14, -45, 160), c(0x5805, 's16', 0.1, -273.14, -45, 160)],
    dmeOil: [c(0x4402, 'u16', 0.75, -48, -45, 190), c(0x5822, 'u8', 1, -60, -45, 190)],
    oilAbs: [c(0x4436, 'u16', 0.001, 0, 0.4, 15), c(0x586F, 's16', 0.001, 0, 0.4, 15)],
    lpfp: [c(0x58F3, 'u16', 0.001, 0, 0, 15), c(0x5463, 's16', 0.001, 0, 0, 15)],
    volts: [c(0x5853, 'u16', 0.001, 0, 5, 19), c(0xF442, 'u16', 0.001, 0, 5, 19)],
    oilLevel: [c(0x5811, 'u8', 0.01, 0, 0, 2.5), c(0x442F, 'u8', 0.01, 0, 0, 2.5)],
    ethanol: [c(0x550D, 'u8', 0.39215686, 0, 0, 100)],
    octAdapt: [c(0x5776, 'u8', 0.00390625, 0, 0, 1)],
    mixAdapt: [c(0x4A9D, 'u16', 0.000030517578, 0, 0.5, 1.6)],
    superknock: [{ did: 0x407F, t: 'u32', k: 1, o: 0, lo: 0, hi: 100000, len: null, at: 240, own: true }],
};
const G = {
    gearOil: [c(0x6000, 'u8', 1, -40, -40, 180)],
    egsGear: [{ did: 0xDA2E, t: 'u8', k: 1, o: 0, lo: 0, hi: 16, len: 2 }],
    egsIn: [{ did: 0xDA2A, t: 's16', k: 1, o: 0, lo: -200, hi: 9000, len: 4 }],
};
const EGS_GEAR = { 3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 6, 9: 7, 16: 8 };

const IGN = ['ign1', 'ign2', 'ign3', 'ign4', 'ign5', 'ign6'], MIS = ['mis1', 'mis2', 'mis3', 'mis4', 'mis5', 'mis6'];
/** What is read together (one request), and how often: [ms under load, ms cruising]. */
const GROUPS = [
    { id: 'boost', ecu: DME, keys: ['rpm', 'boostAbs', 'boostTgtAbs', 'rail', 'railTgt', 'lambda', 'lambdaTgt', 'retard'], ms: [0, 500] },
    { id: 'air', ecu: DME, keys: ['torque', 'pedal', 'throttle', 'iat', 'wg', 'wgDuty', 'knock', 'ign'], ms: [0, 500] },
    { id: 'ign', ecu: DME, keys: IGN, ms: [700, 6000] },
    { id: 'oil', ecu: DME, keys: ['oilAbs', 'baro', 'dmeOil', 'dmeCoolant', 'lpfp', 'volts'], ms: [1200, 1500] },
    { id: 'mis', ecu: DME, keys: MIS, ms: [2500, 3000] },
    { id: 'slow', ecu: DME, keys: ['oilLevel', 'ethanol', 'octAdapt', 'mixAdapt'], ms: [60000, 30000] },
    { id: 'sk', ecu: DME, keys: ['superknock'], ms: [300000, 120000] },
    { id: 'slip', ecu: EGS, keys: ['egsIn'], ms: [900, 3000] },
    { id: 'gear', ecu: EGS, keys: ['egsGear'], ms: [900, 3000] },
    { id: 'egsT', ecu: EGS, keys: ['gearOil'], ms: [5000, 5000] },
];
const DEFS = Object.assign({}, V, G);

function num(b, at, t) {
    let raw = 0;
    const n = SIZE[t];
    if (b.length < at + n) return null;
    for (let i = 0; i < n; i++) raw = raw * 256 + b[at + i];
    // all ones = the unit has no value (a sensor's own limit is never there)
    const top = Math.pow(2, 8 * n);
    if (n > 1 && raw === top - 1) return null;
    if (t === 'u8' && raw === 255) return null;
    if (t[0] === 's' && raw >= top / 2) raw -= top;
    if (t === 's16' && (raw === 32767 || raw === -32768)) return null;
    return raw;
}
/** the number in a value's data bytes, or null */
function decode(d, data) {
    if (d.len !== null && data.length !== d.len) return null;
    const raw = num(data, d.at || 0, d.t);
    if (raw === null) return null;
    const v = raw * d.k + d.o;
    return v < d.lo || v > d.hi ? null : v;
}
/** 62 <DID> <data> <DID> <data> ... taken apart with the known lengths: { did: [data] }, null when it doesn't add up */
function split(reply, defs) {
    const out = {}, len = {};
    defs.forEach((d) => { len[d.did] = d.len; });
    let i = 1;
    while (i + 2 <= reply.length) {
        const did = (reply[i] << 8) | reply[i + 1], n = len[did];
        if (!n || i + 2 + n > reply.length) return null;
        out[did] = reply.slice(i + 2, i + 2 + n);
        i += 2 + n;
    }
    return out;
}
/**
 * The engine's record of its pre-ignition events (407F): up to 20 entries of { rpm, load %, coolant and intake °C, oct 0..1,
 * km (its own mileage count) }, the latest mileage first. Entries never written are left out.
 */
function knockRecord(b) {
    const w = (i) => b[i] * 256 + b[i + 1], out = [];
    if (!b || b.length < 304) return out;
    for (let i = 0; i < 20; i++) {
        const rpm = w(40 + 2 * i) * 0.5, load = b[80 + i] * 0.75, cool = w(120 + 2 * i) * 0.1 - 273.14, km = w(160 + 2 * i);
        if (rpm < 400 || rpm > 8000 || cool < -40 || cool > 150) continue;
        out.push({ i, rpm: Math.round(rpm), load: Math.round(load), cool: Math.round(cool), iat: Math.round(b[284 + i] * 0.75 - 48), pre: b[20 + i] > 0, km });
    }
    return out.sort((x, y) => y.km - x.km || x.i - y.i);
}
module.exports = { knockRecord, DEFS, GROUPS, DME, EGS, EGS_GEAR, IGN, MIS, decode, split, num };

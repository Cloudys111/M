'use strict';
/**
 * demo.js - a simulated drive for Settings > Practice mode, so the pages can be learned without breaking anything.
 * It never runs by itself, is marked PRACTICE on every page, and stops as soon as the real engine runs.
 */
const MODES = ['healthy', 'leak', 'knock', 'pump', 'heat', 'oil', 'misfire', 'slip', 'tyre'];
const LOOP = 24000, RATIO = [0, 5.25, 3.36, 2.17, 1.72, 1.32, 1.0, 0.82, 0.64];
const lerp = (a, b, f) => a + (b - a) * Math.max(0, Math.min(1, f));

class Demo {
    constructor(store, mode) { this.s = store; this.mode = mode; this.t0 = Date.now(); this.mis = 0; }
    step(t) {
        const S = this.s, m = this.mode, el = t - this.t0, c = el % LOOP, n = (x) => (Math.sin(el / 97 + x * 7) + Math.sin(el / 41 + x)) * 0.5;
        const pull = c > 12000 && c < 18500, f = (c - 12000) / 6500, gear = c > 11600 && c < 19000 ? 3 : 6;
        const rpm = pull ? lerp(2300, 6700, Math.pow(f, 0.85)) : 1750 + n(1) * 40, spool = pull ? Math.min(1, (c - 12000) / 1100) : 0;
        let tgt = pull ? lerp(0.1, rpm < 5200 ? 1.42 : lerp(1.42, 1.2, (rpm - 5200) / 1500), spool * 1.2) : 0.03;
        let boost = pull ? tgt * Math.min(1, spool * 1.02) + n(2) * 0.02 : 0.02, retard = pull ? -(Math.abs(n(3)) * 0.75) : 0, rail = pull ? 340 : 160, lam = pull ? 0.86 : 1, wg = pull ? 24 : 60;
        const railT = pull ? 350 : 162;
        let coolant = 96 + n(5), oil = 101 + n(6), oilP = pull ? 4.6 : 2.4, iat = pull ? 38 + f * 7 : 36, gb = 88, slip = 0, tyre = 2.4;
        if (m === 'leak' && pull) { boost *= 0.74; wg = 4; }
        if (m === 'knock' && pull) { retard = -(2 + f * 4.5); iat = 61 + f * 6; }
        if (m === 'pump' && pull) { rail = 350 - f * 130; lam = 0.86 + f * 0.17; }
        if (m === 'heat') coolant = 104 + el / 1800;
        if (m === 'oil' && el > 9000) oilP = 0.35;
        if (m === 'misfire' && el > 6000 && Math.floor(el / 100) % 9 === 0) this.mis += 2;
        if (m === 'slip' && pull) { slip = f * 420; gb = 104; }
        if (m === 'tyre') tyre = 2.4 - el / 60000;
        let torque = pull ? (rpm < 4900 ? 590 : 590 * lerp(1, 0.79, (rpm - 4900) / 1800)) * Math.min(1, spool * 1.05) : 90;
        if (pull) torque *= 1 - Math.abs(retard) * 0.012 - (m === 'leak' ? 0.2 : 0) - (m === 'pump' ? f * 0.12 : 0);
        const out = (rpm - 20 - slip) / RATIO[gear], speed = out * 0.0407, set = (k, v) => S.set(k, v, t);
        set('busRpm', rpm); set('rpm', rpm); set('speed', speed); set('coolant', Math.min(127, coolant)); set('oil', oil); set('busTorque', torque); set('torque', torque + n(8) * 3);
        set('pedal', pull ? 100 : 18); set('throttle', pull ? 96 : 30); set('boostAbs', boost + 1.013); set('boostTgtAbs', tgt + 1.013); set('baro', 1.013);
        set('retard', retard); set('rail', rail); set('railTgt', railT); set('lambda', lam); set('lambdaTgt', pull ? 0.86 : 1); set('iat', iat); set('wg', wg); set('knock', 0); set('ign', pull ? lerp(4, 14, f) : 28); set('load', pull ? 165 : 40);
        for (let i = 1; i <= 6; i++) { set('ign' + i, (pull ? lerp(4, 14, f) : 28) + retard + n(i) * 0.4); set('mis' + i, i === 3 ? this.mis : 0); }
        set('oilAbs', oilP + 1.013); set('lpfp', m === 'pump' ? 5.4 : 5.8); set('outside', 29); set('volts', 14.3 + n(9) * 0.1); set('oilLevel', 0.6); set('ethanol', 10); set('octAdapt', m === 'knock' ? 0.3 : 0.04); set('mixAdapt', 1.02);
        set('gearOil', gb); set('eGear', gear); set('busGear', gear); set('egsIn', rpm - 20); set('egsOut', out); set('gLong', pull ? 0.52 - f * 0.17 : 0);
        ['FL', 'FR', 'RL', 'RR'].forEach((w) => { set('p' + w, w === 'RL' ? tyre : 2.4); set('pt' + w, 2.4); });
    }
}
module.exports = { Demo, MODES };

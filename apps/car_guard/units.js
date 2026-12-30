'use strict';
const { PSI, LBFT } = require('./profile');
const num = (v) => typeof v === 'number' && isFinite(v);
/** Text in the units of Settings: us (°F, psi, lb-ft, mph) or metric. */
class Units {
    constructor(get) { this.get = get; }
    get us() { return this.get('units') !== 'metric'; }
    tempN(c) { return num(c) ? (this.us ? c * 1.8 + 32 : c) : null; }
    pressN(b) { return num(b) ? (this.us ? b * PSI : b) : null; }
    tqN(nm) { return num(nm) ? (this.us ? nm * LBFT : nm) : null; }
    get tU() { return this.us ? '°F' : '°C'; }
    get pU() { return this.us ? 'psi' : 'bar'; }
    get tqU() { return this.us ? 'lb-ft' : 'Nm'; }
    temp(c) { return num(c) ? Math.round(this.tempN(c)) + ' ' + this.tU : '--'; }
    press(b, d) { return num(b) ? this.pressN(b).toFixed(d === undefined ? (this.us ? 1 : 2) : d) + ' ' + this.pU : '--'; }
    rail(b) { return num(b) ? (this.us ? Math.round(b * PSI / 10) * 10 + ' psi' : Math.round(b) + ' bar') : '--'; }
    tq(nm) { return num(nm) ? Math.round(this.tqN(nm)) + ' ' + this.tqU : '--'; }
}
module.exports = { Units, num };

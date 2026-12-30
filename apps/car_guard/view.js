'use strict';
/** view.js - the pages on the center screen: Status, Live, Pulls, Faults, Alerts, My car. */
const G = require('./kit/gauges');
const { withAlpha } = require('./kit/canvas');
const { num } = require('./units');
const { NAME, extras, conflicts, LBFT } = require('./profile');
const { fit } = require('./cluster');

const OK = '#2fd27a', WATCH = '#ffb020', EASE = '#ff8a1f', STOP = '#ff3b3b', NONE = '#6d7787';
const COL = { '-1': NONE, 0: OK, 1: WATCH, 2: EASE, 3: STOP };
const WORD = { 1: 'WATCH', 2: 'EASE OFF', 3: 'PULL OVER' };
const VCOL = { ok: OK, low: EASE, high: EASE, watch: WATCH, short: NONE }, VWORD = { ok: 'NORMAL', low: 'LOW', high: 'HIGH', watch: 'CHECK', short: 'SHORT' };
const PAGES = ['Status', 'Live', 'Pulls', 'Faults', 'Alerts', 'My car'];
const TOP = 44, BOT = 512;

/** lines of s no wider than w; at most n, the last one cut with dots */
function wrap(cv, s, size, w, n, font) {
    const out = [], words = String(s).split(' ');
    let line = '';
    for (let i = 0; i < words.length; i++) {
        const next = line ? line + ' ' + words[i] : words[i];
        if (cv.textWidth(next, size, { font }) <= w || !line) { line = next; continue; }
        if (out.length === n - 1) return out.concat(fit(cv, line + ' ' + words.slice(i).join(' '), size, w, font));
        out.push(line); line = words[i];
    }
    if (line) out.push(fit(cv, line, size, w, font));
    return out;
}
function para(cv, s, x, y, size, w, n, c, font) {
    const lh = Math.round(size * 1.28), L = wrap(cv, s, size, w, n, font || 'label');
    L.forEach((l, i) => cv.text(l, x, y + i * lh, size, c, { font: font || 'label' }));
    return y + L.length * lh;
}
const tz = require('./tz');
const two = (n) => String(n).padStart(2, '0');

class View {
    constructor(ctx, guard) { this.ctx = ctx; this.g = guard; this.page = 0; this.sel = { 2: 0, 3: 0, 4: 0 }; this.off = { 2: 0, 3: 0, 4: 0 }; }
    get now() { return Date.now(); }
    /** a time in the zone of Settings (the head unit's own clock runs on UTC) */
    date(ms) {
        const o = tz.offset(this.ctx.settings.get('timeZone'), ms), d = new Date(ms + (o || 0) * 60000);
        return o === null ? new Date(ms) : { getMonth: () => d.getUTCMonth(), getDate: () => d.getUTCDate(), getHours: () => d.getUTCHours(), getMinutes: () => d.getUTCMinutes() };
    }
    when(t) {
        const m = Math.round((Date.now() - t) / 60000);
        return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.floor(m / 60) + ' h ago' : Math.floor(m / 1440) + (m < 2880 ? ' day ago' : ' days ago');
    }
    draw(cv, t) {
        const v = this.g.view, o = this.g.overall();
        [this.status, this.live, this.pulls, this.faults, this.alerts, this.car][this.page].call(this, cv, t, v, o);
        G.frame(cv, t, PAGES, this.page, [v.demo && { text: 'PRACTICE', color: WATCH }, o.active.some((a) => a.sev >= 2) && this.page && { text: WORD[o.sev] || 'EASE OFF', color: COL[o.sev] }]);
    }
    card(cv, t, x, y, w, h) { cv.roundRect(x, y, w, h, 14, withAlpha('#aab6c8', 0.07)); }

    /* ---------- Status ---------- */
    status(cv, t, v, o) {
        const top = o.active[0], L = 24, LW = 560;
        let word, col, head, body, act = '';
        const dt = o.dtc && o.dtc.sev >= 2 && (!top || o.dtc.sev > top.sev) ? this.g.faults.list.find((f) => !this.g.faults.isMine(f)) : null;
        if (dt) { word = WORD[o.dtc.sev]; col = COL[o.dtc.sev]; head = 'Active fault in ' + dt.unit; body = dt.text + '. ' + dt.means; act = dt.action; } else if (top) { word = WORD[top.sev]; col = COL[top.sev]; head = top.title; body = top.detail; act = top.action; } else if (o.recent.length) {
            const a = o.recent[0]; word = 'CHECK THIS'; col = COL[a.sev]; head = a.title; body = (o.engine ? 'Not happening now. Seen ' : 'Seen ') + this.when(a.t) + '. ' + a.detail; act = a.action;
        } else if (!o.engine) {
            word = 'ENGINE OFF'; col = NONE; head = 'Checks start with the engine';
            body = 'Tires' + (o.dtc ? ' and the last fault scan are' : ' are') + ' shown here meanwhile.';
        } else if (o.reading) { word = 'STARTING'; col = NONE; head = 'Finding what this car reports'; body = 'Asking the engine and gearbox computers, ' + Math.round(o.progress * 100) + ' % done. Not everything is checked yet.'; } else if (o.blind.length) {
            word = 'PARTLY BLIND'; col = NONE; head = 'No problems in what can be seen'; body = 'Not checked, because the car gives no value: ' + o.blind.map((r) => r.name.toLowerCase()).join(', ') + '.';
        } else { word = 'ALL NORMAL'; col = OK; head = 'No problems found'; body = 'Everything Car Guard can read is in its normal range for ' + this.g.profile().title + '.'; }
        this.card(cv, t, L, TOP + 6, LW, BOT - TOP - 6);
        cv.fillRect(L, TOP + 20, 6, BOT - TOP - 34, col);
        cv.text(word, L + 30, TOP + 82, 58, col, { font: 'bold' });
        let y = para(cv, head, L + 30, TOP + 134, 33, LW - 56, 2, t.text, 'bold');
        y = para(cv, body, L + 30, y + 4, 24, LW - 56, 4, t.dim);
        if (top && !dt && top.causes && top.causes[0] && y < 400) y = para(cv, 'Likely: ' + top.causes[0], L + 30, y + 8, 24, LW - 56, 2, t.text);
        if (act) para(cv, act, L + 30, Math.max(y + 12, BOT - 18 - 31 * (wrap(cv, act, 24, LW - 56, 3, 'bold').length - 1)), 24, LW - 56, 3, col, 'bold');
        else { const lp = v.pulls[0]; cv.text(lp ? 'Last pull: ' + lp.head.toLowerCase() + ', ' + this.when(lp.at) : 'No full throttle pull recorded yet', L + 30, BOT - 24, 23, t.dim); }
        // the ten systems
        const X = 608, W = 184, H = 228, gap = 13;
        o.rows.forEach((r, i) => {
            const x = X + (i % 5) * (W + gap), yy = TOP + 6 + Math.floor(i / 5) * (H + 6), c = COL[r.state], h2 = 222;
            cv.roundRect(x, yy, W, h2, 14, r.state > 0 ? withAlpha(c, 0.17) : withAlpha('#aab6c8', 0.07));
            cv.circle(x + 26, yy + 32, 9, c);
            wrap(cv, r.name, 25, W - 32, 2, 'bold').forEach((s, k) => cv.text(s, x + 18, yy + 78 + k * 30, 25, t.text, { font: 'bold' }));
            const val = r.value.split(' · ');
            val.forEach((s, k) => cv.text(fit(cv, s, 27, W - 30, 'bold'), x + 18, yy + 158 + (k - val.length + 1) * 32, 27, r.state < 0 ? t.dim : t.text, { font: 'bold' }));
            cv.text(r.seen ? 'seen this drive' : r.part ? 'no pressure' : r.state < 0 ? 'not checked' : r.state === 0 ? 'normal' : r.state === 1 ? 'watch' : r.state === 2 ? 'ease off' : 'stop', x + 18, yy + 198, 22, r.part ? WATCH : c);
        });
    }

    /* ---------- Live ---------- */
    live(cv, t, v) {
        const c = v.checks, u = this.g.units, s = v.store, now = this.now, g = (k, a) => s.get(k, now, a || 3000), p = this.g.profile();
        c.t = now;
        const b = c.boost(), bt = c.boostTgt(), tq = g('torque') !== null ? g('torque') : g('busTorque'), rpm = c.rpmNow(), hp = num(tq) && num(rpm) ? Math.max(0, tq * rpm * Math.PI / 30 / 745.7) : null;
        this.card(cv, t, 24, TOP + 6, 760, 300);
        cv.text('Boost', 46, TOP + 44, 26, t.text, { font: 'bold' });
        cv.text('actual', 660, TOP + 44, 21, t.text);
        cv.fillRect(630, TOP + 35, 22, 4, t.text); cv.fillRect(500, TOP + 35, 22, 4, t.accent2); cv.text('target', 530, TOP + 44, 21, t.accent2);
        cv.text(u.press(b), 126, TOP + 44, 26, t.text, { font: 'bold' });
        cv.text('of ' + u.press(bt), 250, TOP + 44, 23, t.dim);
        const P = (x) => u.pressN(x), top = u.us ? 28 : 2, k = (i) => v.trace.filter((q) => num(q[i])).map((q) => [(q[0] - now) / 1000, Math.max(u.us ? -14 : -1, P(q[i]))]);
        G.chart(cv, t, 36, TOP + 56, 730, 240, { xMin: -30, xMax: 0, yMin: 0, yMax: top, yStep: u.us ? 7 : 0.5, xStep: 10, xFmt: (x) => (x ? x + ' s' : 'now'), series: [{ pts: k(2), color: t.accent2, width: 2.5 }, { pts: k(1), color: t.text, width: 3 }],
            marks: [{ y: P(p.boost[1]), color: WATCH, label: 'normal peak, top' }, { y: P(p.boost[0]), color: OK, label: 'normal peak, bottom' }], empty: 'No boost value from the engine' });
        const tile = (x, y, w, h, label, val, sub, bad) => {
            cv.roundRect(x, y, w, h, 14, bad ? withAlpha(EASE, 0.18) : withAlpha('#aab6c8', 0.07));
            cv.text(label, x + 16, y + 32, 21, t.dim);
            cv.text(fit(cv, val, 35, w - 28, 'bold'), x + 16, y + 76, 35, val === '--' ? t.dim : t.text, { font: 'bold' });
            if (sub) cv.text(fit(cv, sub, 20, w - 28, 'label'), x + 16, y + 106, 20, t.dim);
        };
        const r = g('retard'), rail = g('rail'), rt = g('railTgt'), lam = g('lambda'), lt = g('lambdaTgt'), iat = g('iat', 8000), th = (id) => !!c.active[id];
        const f = (x, d) => (num(x) ? x.toFixed(d) : '--'), go = g('gearOil', 20000), op = c.oilP();
        const right = [
            ['Power (engine)', num(hp) ? Math.round(hp) + ' hp' : '--', 'pull: ' + p.hp.join('-') + ' hp', false], ['Torque', u.tq(tq), 'pull: ' + p.tq.map((x) => Math.round(u.tqN(x))).join('-'), false], ['Engine', num(rpm) ? Math.round(rpm) + ' rpm' : '--', 'gear ' + (c.gear > 0 ? c.gear : '-'), false], ['Timing pulled', num(r) ? Math.abs(r).toFixed(1) + '°' : '--', 'limit 3°', th('knock')],
            ['Fuel rail', u.rail(rail), 'asked ' + u.rail(rt), th('rail-low')], ['Lambda', f(lam, 2), 'target ' + f(lt, 2), th('lean')], ['Intake air', u.temp(iat), c.outside() !== null ? 'outside ' + u.temp(c.outside()) : 'limit ' + u.temp(60), th('iat')], ['Wastegate', num(g('wg')) ? Math.round(g('wg')) + ' %' : '--', '0 = closed', false],
        ];
        right.forEach((q, i) => tile(796 + (i % 4) * 196, TOP + 6 + Math.floor(i / 4) * 153, 186, 147, q[0], q[1], q[2], q[3]));
        const low = [['Coolant', u.temp(c.coolant()), 'limit ' + u.temp(115), th('hot-coolant')], ['Oil', u.temp(c.oilT()), 'limit ' + u.temp(130), th('hot-oil')], ['Oil pressure', u.press(op, u.us ? 0 : 1), 'above air pressure', th('oilp')], ['Gearbox oil', u.temp(go), 'limit ' + u.temp(118), th('hot-gearbox')],
            ['Clutch slip', num(c.slipNow) ? Math.round(Math.abs(c.slipNow)) + ' rpm' : '--', num(c.slipNow) ? 'limit 90' : 'learning this gear', th('slip')], ['12 V', num(c.volts()) ? c.volts().toFixed(1) + ' V' : '--', 'charging', th('volt')], ['Low side fuel', u.press(g('lpfp', 12000), u.us ? 0 : 1), 'limit ' + u.press(3, u.us ? 0 : 1), th('lp-low')], ['Ethanol', num(g('ethanol', 600000)) ? Math.round(g('ethanol', 600000)) + ' %' : '--', 'estimate', th('ethanol')]];
        low.forEach((q, i) => tile(24 + i * 195, TOP + 318, 185, 150, q[0], q[1], q[2], q[3]));
    }

    /** the rows of a list that scrolls by its selection; returns the first row drawn */
    _list(cv, t, n, rows, k, row) {
        const p = this.page;
        this.sel[p] = Math.max(0, Math.min(n - 1, this.sel[p]));
        if (this.sel[p] < this.off[p]) this.off[p] = this.sel[p];
        if (this.sel[p] >= this.off[p] + rows) this.off[p] = this.sel[p] - rows + 1;
        this.off[p] = Math.max(0, Math.min(Math.max(0, n - rows), this.off[p]));
        for (let i = this.off[p]; i < Math.min(n, this.off[p] + rows); i++) {
            const y = k.y + (i - this.off[p]) * k.h, on = i === this.sel[p];
            cv.roundRect(k.x, y, k.w, k.h - 8, 12, on ? withAlpha('#aab6c8', 0.2) : withAlpha('#aab6c8', 0.07));
            row(i, k.x, y, on);
            if (cv.own) cv.target(k.x, y, k.w, k.h - 8, () => { this.sel[p] = i; }, 'row' + p + '-' + i, 12);
        }
        if (n > rows) cv.scroll = true;
        if (n > rows) cv.text((this.off[p] + 1) + '-' + Math.min(n, this.off[p] + rows) + ' of ' + n, k.x + k.w - (p === 2 ? 4 : p === 3 ? 200 : 150), k.y - 16, 20, t.dim, { align: 'right' });
    }
    count() { return { 2: this.g.view.pulls.length, 3: this.g.faultRows().length, 4: this.g.view.alerts.length }[this.page] || 0; }
    /** a big empty page: what it is for */
    _empty(cv, t, a, b) { this.card(cv, t, 24, TOP + 6, 1552, BOT - TOP - 6); cv.text(a, 800, 260, 36, t.text, { align: 'center', font: 'bold' }); cv.text(b, 800, 306, 25, t.dim, { align: 'center' }); }

    /* ---------- Pulls ---------- */
    pulls(cv, t, v) {
        const L = v.pulls, u = this.g.units;
        if (!L.length) { this._empty(cv, t, v.pull.recording ? 'Recording...' : 'No pulls yet', 'Any full throttle run from low to high rpm is recorded and judged by itself. 3rd gear says the most.'); return; }
        cv.text('Full throttle pulls', 34, TOP + 36, 26, t.text, { font: 'bold' });
        this._list(cv, t, L.length, 5, { x: 24, y: TOP + 52, w: 440, h: 83 }, (i, x, y) => {
            const p = L[i], c = VCOL[p.verdict], d = this.date(p.at);
            cv.fillRect(x, y + 12, 6, 51, c);
            cv.text((p.hp ? p.hp + ' hp' : '-- hp') + '  ' + u.press(p.boost), x + 24, y + 34, 26, t.text, { font: 'bold' });
            cv.text(d.getMonth() + 1 + '/' + d.getDate() + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()) + (p.gear ? '  gear ' + p.gear : '') + '  to ' + p.to, x + 24, y + 62, 21, t.dim);
            cv.text(VWORD[p.verdict], x + 420, y + 44, 21, c, { align: 'right', font: 'bold' });
        });
        const p = L[this.sel[2]], X = 484, W = 1092;
        this.card(cv, t, X, TOP + 6, W, BOT - TOP - 6);
        cv.text(fit(cv, p.head, 36, W - 60, 'bold'), X + 26, TOP + 54, 36, VCOL[p.verdict], { font: 'bold' });
        cv.text(p.title + (p.usual ? '. Your usual: ' + p.usual + ' hp' : '') + (p.road ? '. By acceleration: about ' + p.road + ' hp' : ''), X + 26, TOP + 88, 22, t.dim);
        const w = p.want || {}, rows = [['Boost', p.boost, w.boost, (x) => u.pressN(x).toFixed(u.us ? 1 : 2), u.pU, p.rows.boost, [0, 2]], ['Torque', p.tq, w.tq, (x) => String(Math.round(u.tqN(x))), u.tqU, p.rows.tq, [200, 850]], ['Power', p.hp, w.hp, (x) => String(Math.round(x)), 'hp', p.rows.hp, [200, 620]]];
        rows.forEach((r, i) => {
            const y = TOP + 134 + i * 58, bx = X + 330, bw = 250, F = (x) => bx + G.clamp((x - r[6][0]) / (r[6][1] - r[6][0]), 0, 1) * bw, c = r[5] === 'ok' ? OK : r[5] === 'na' || r[5] === 'none' ? NONE : EASE;
            cv.text(r[0], X + 26, y, 25, t.dim);
            cv.text(num(r[1]) ? r[3](r[1]) + ' ' + r[4] : '--', X + 130, y, 31, num(r[1]) ? t.text : t.dim, { font: 'bold' });
            cv.roundRect(bx, y - 16, bw, 12, 6, withAlpha('#aab6c8', 0.14));
            if (r[2]) { cv.fillRect(F(r[2][0]), y - 16, F(r[2][1]) - F(r[2][0]), 12, withAlpha(OK, 0.45)); cv.text('normal ' + r[3](r[2][0]) + '-' + r[3](r[2][1]), bx, y + 20, 19, t.dim); }
            if (num(r[1])) cv.roundRect(F(r[1]) - 4, y - 23, 8, 26, 4, c);
        });
        const facts = [num(p.retard) && 'Timing -' + p.retard.toFixed(1) + '°', num(p.iat) && 'Intake ' + u.temp(p.iat), num(p.out) && 'Outside ' + u.temp(p.out), num(p.under) && 'Under target ' + u.press(Math.max(0, p.under))].filter(Boolean).join('  ');
        cv.text(fit(cv, facts, 21, 570, 'label'), X + 26, TOP + 318, 21, t.text);
        if (p.why.length) { let y = TOP + 356; p.why.slice(0, 3).forEach((s) => { if (y < BOT - 14) { cv.circle(X + 33, y - 8, 4, VCOL[p.verdict]); y = para(cv, s, X + 48, y, 22, 556, Math.max(1, Math.min(2, Math.floor((BOT - 6 - y) / 28) + 1)), t.text) + 6; } }); } else para(cv, p.reads < 6 || !num(p.under) ? 'Only ' + (num(p.reads) ? p.reads : 'a few') + ' boost readings, too few to judge how well boost held. Peaks are still real. A longer pull says more.' : 'Boost held its target, no strong knock, fuel pressure held.', X + 26, TOP + 356, 22, 560, 4, t.dim);
        const C = p.curve || [], ch = (k, f) => C.filter((q) => num(q[k])).map((q) => [q[0], f(q[k])]);
        cv.text('Boost', 1112, TOP + 128, 21, t.dim); cv.fillRect(1384, TOP + 119, 20, 4, t.accent2); cv.text('target', 1412, TOP + 128, 19, t.dim); cv.fillRect(1480, TOP + 119, 20, 4, t.text); cv.text('actual', 1506, TOP + 128, 19, t.dim);
        const x0 = Math.floor(p.from / 1000) * 1000, x1 = Math.max(x0 + 2000, Math.ceil(p.to / 1000) * 1000), cx = { xMin: x0, xMax: x1, xStep: 1000, xFmt: (x) => String(x / 1000) };
        G.chart(cv, t, 1086, TOP + 134, 480, 160, Object.assign({ yMin: 0, yMax: u.us ? 28 : 2, yStep: u.us ? 7 : 0.5, series: [{ pts: ch(2, (x) => u.pressN(x)), color: t.accent2, width: 2.5 }, { pts: ch(1, (x) => u.pressN(x)), color: t.text, width: 3 }] }, cx));
        cv.text('Torque, ' + u.tqU + ' over rpm x1000', 1112, TOP + 316, 21, t.dim);
        G.chart(cv, t, 1086, TOP + 320, 480, 142, Object.assign({ yMin: 0, yMax: u.us ? 600 : 800, yStep: 200, series: [{ pts: ch(3, (x) => u.tqN(x)), color: OK, width: 3 }] }, cx));
    }

    /* ---------- Faults ---------- */
    faults(cv, t) {
        const f = this.g.faults, L = this.g.faultRows();
        cv.text(f.scanning ? 'Reading all control units...' : f.error || (f.at ? f.units + ' units checked ' + this.when(f.at) + ', ' + f.list.length + ' code' + (f.list.length === 1 ? '' : 's') : 'Not scanned yet'), 34, TOP + 36, 25, f.error ? WATCH : t.text, { font: 'bold' });
        G.button(cv, t, 604, TOP + 8, 170, 40, f.scanning ? 'Scanning' : 'Scan now', () => { this.g.scanNow(); }, { key: 'scan', busy: f.scanning, primary: !f.at });
        if (!L.length) {
            this.card(cv, t, 24, TOP + 58, 1552, BOT - TOP - 58);
            cv.text(f.at ? 'No fault codes stored' : 'Fault codes', 800, 270, 36, f.at ? OK : t.text, { align: 'center', font: 'bold' });
            cv.text(f.at ? 'Checked again after every engine start.' : 'Switch the ignition on and press Scan now. It also runs by itself after each engine start.', 800, 316, 25, t.dim, { align: 'center' });
            return;
        }
        this._list(cv, t, L.length, 6, { x: 24, y: TOP + 58, w: 750, h: 68 }, (i, x, y) => {
            const d = L[i], my = f.isMine(d), c = d.ignore || my ? NONE : d.active ? COL[Math.max(1, d.sev)] : NONE;
            cv.fillRect(x, y + 10, 6, 40, c);
            cv.text(fit(cv, d.text, 23, 600, 'label'), x + 22, y + 27, 23, t.text);
            cv.text(d.code + '  ' + d.unit, x + 22, y + 51, 19, t.dim);
            cv.text(my ? 'KNOWN' : d.active ? 'ACTIVE' : d.code === 'record' ? 'INFO' : 'STORED', x + 732, y + 38, 19, c, { align: 'right', font: 'bold' });
        });
        const d = L[this.sel[3]], X = 794, W = 782;
        this.card(cv, t, X, TOP + 6, W, BOT - TOP - 6);
        cv.text(d.unit + '  ' + d.code, X + 28, TOP + 50, 26, t.dim, { font: 'bold' });
        let y = para(cv, d.text, X + 28, TOP + 94, 30, W - 56, 3, t.text, 'bold');
        cv.text(d.active ? 'Present right now' : d.code === 'record' ? 'The engine\'s own record' : 'Stored, not present right now', X + 28, y + 12, 24, d.active ? COL[Math.max(1, d.sev)] : t.dim, { font: 'bold' });
        y = para(cv, d.means, X + 28, y + 56, 25, W - 56, d.code === 'record' ? 5 : 3, t.text);
        para(cv, d.action, X + 28, y + 10, 25, W - 56, 3, OK);
        if (d.code !== 'record') G.button(cv, t, X + 28, BOT - 100, 330, 44, f.isMine(d) ? 'Warn me again' : 'I know about this one', () => { f.toggle(d); }, { key: 'mine' });
        cv.text('Car Guard only reads. Clear codes with Fault Scanner or your OBD tool.', X + 28, BOT - 22, 20, t.dim);
    }

    /* ---------- Alerts ---------- */
    alerts(cv, t, v) {
        const L = v.alerts, on = v.checks.active;
        if (!L.length) { this._empty(cv, t, 'No alerts', 'Every warning is kept here with what was measured, what usually causes it and what to do.'); return; }
        cv.text('Alert history', 34, TOP + 36, 26, t.text, { font: 'bold' });
        G.button(cv, t, 470, TOP + 8, 130, 40, 'Clear', () => { this.g.clearAlerts(); }, { key: 'clr', confirm: true });
        this._list(cv, t, L.length, 5, { x: 24, y: TOP + 58, w: 576, h: 82 }, (i, x, y) => {
            const a = L[i], c = COL[a.sev];
            cv.fillRect(x, y + 12, 6, 50, c);
            cv.text(fit(cv, a.title, 25, 530, 'bold'), x + 24, y + 33, 25, t.text, { font: 'bold' });
            cv.text((on[a.id] ? 'Now' : this.when(a.t)) + (a.n > 1 ? ', ' + a.n + ' times' : ''), x + 24, y + 61, 21, on[a.id] ? c : t.dim);
        });
        const a = L[this.sel[4]], X = 620, W = 956;
        this.card(cv, t, X, TOP + 6, W, BOT - TOP - 6);
        cv.text(WORD[a.sev], X + 28, TOP + 48, 24, COL[a.sev], { font: 'bold' });
        const d = this.date(a.t);
        cv.text(d.getMonth() + 1 + '/' + d.getDate() + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()), X + W - 26, TOP + 48, 22, t.dim, { align: 'right' });
        let y = para(cv, a.title, X + 28, TOP + 94, 36, W - 56, 1, t.text, 'bold');
        y = para(cv, a.detail, X + 28, y - 4, 25, W - 56, 3, t.dim);
        cv.text('Likely causes, first one first', X + 28, y + 14, 22, t.dim, { font: 'bold' });
        y += 46;
        const acts = wrap(cv, a.action, 25, W - 56, 3, 'bold'), end = BOT - 22 - (acts.length - 1) * 32;
        a.causes.slice(0, 4).forEach((s, i) => { if (y < end - 40) { cv.text(i + 1 + '.', X + 28, y, 25, t.dim); y = para(cv, s, X + 62, y, 25, W - 90, y < end - 72 ? 2 : 1, t.text) + 4; } });
        acts.forEach((s, i) => cv.text(s, X + 28, end + i * 32, 25, COL[a.sev], { font: 'bold' }));
    }

    /* ---------- My car ---------- */
    car(cv, t) {
        const set = this.ctx.settings, u = this.g.units, p = this.g.profile();
        const rows = [['fuel', 'Fuel in the tank', NAME.fuel], ['mhd', 'Engine tune', NAME.mhd], ['mapFuel', 'Engine map made for', NAME.fuel], ['xhp', 'Gearbox tune', NAME.xhp], ['downpipe', 'Downpipe', NAME.dp]];
        cv.text('What is done to the car', 34, TOP + 36, 26, t.text, { font: 'bold' });
        rows.forEach((r, i) => {
            const y = TOP + 52 + i * 83, x = 24, w = 740;
            cv.roundRect(x, y, w, 75, 12, withAlpha('#aab6c8', 0.09));
            cv.text(r[1], x + 24, y + 46, 25, t.dim);
            const val = r[2][set.get(r[0])] || '--';
            cv.text(val + (/^\d+$/.test(val) ? ' octane' : ''), x + w - (cv.own ? 58 : 24), y + 47, 29, t.text, { align: 'right', font: 'bold' });
            if (cv.own) { cv.line(x + w - 38, y + 28, x + w - 28, y + 38, 3, t.dim); cv.line(x + w - 28, y + 38, x + w - 38, y + 48, 3, t.dim); cv.target(x, y, w, 75, () => { set.cycle(r[0]); }, 'set-' + r[0], 12); }
        });
        const X = 784, W = 792;
        this.card(cv, t, X, TOP + 6, W, 268);
        cv.text('Normal peaks for this setup', X + 28, TOP + 48, 26, t.text, { font: 'bold' });
        [['Boost', p.boost.map((b) => u.pressN(b).toFixed(u.us ? 0 : 1)).join('-'), u.pU], ['Torque', p.tq.map((b) => Math.round(u.us ? b * LBFT : b)).join('-'), u.tqU], ['Power', p.hp.join('-'), 'hp']].forEach((q, i) => {
            const x = X + 28 + i * 250;
            cv.text(q[0], x, TOP + 92, 22, t.dim); cv.text(q[1], x, TOP + 134, 38, t.text, { font: 'bold' }); cv.text(q[2], x, TOP + 162, 21, t.dim);
        });
        const bad = conflicts(p);
        if (bad.length) { cv.text(bad[0].title, X + 28, TOP + 208, 25, COL[bad[0].sev], { font: 'bold' }); para(cv, bad[0].detail, X + 28, TOP + 238, 21, W - 56, 2, t.text); } else para(cv, 'Peaks of a full pull, at the crank.' + (extras(p).length ? ' Also allowed for: ' + extras(p).join(', ') + '. Change these in Settings.' : ' Burbles, anti-lag and more are in Settings.'), X + 28, TOP + 202, 22, W - 56, 3, t.dim);
        this.card(cv, t, X, TOP + 282, W, BOT - TOP - 282);
        cv.text('What Car Guard can see', X + 28, TOP + 322, 26, t.text, { font: 'bold' });
        const q = this.g.poller, e = this.g.real.checks.engine, n = Object.keys(q.use).filter((k) => q.use[k]).length;
        cv.text(!e ? 'Engine computer: starts with the engine' : q.probed ? n + ' values from engine and gearbox' + (q.missing.length ? ', ' + q.missing.length + ' missing' : '') + (q.rate() ? ', boost ' + q.rate().toFixed(1) + ' times a second in a pull' : '') : 'Asking the engine computer, ' + Math.round(q.progress * 100) + ' %', X + 28, TOP + 356, 23, e && q.probed ? OK : t.dim);
        cv.text('Cluster alerts: ' + (set.get('cluster') === 'off' ? 'off' : this.g.banner.state), X + 28, TOP + 388, 23, this.g.banner.state === 'working' ? OK : t.dim);
        G.button(cv, t, X + 28, TOP + 408, 250, 46, 'Test cluster alert', () => { this.g.testBanner(); }, { key: 'test' });
        G.button(cv, t, X + 292, TOP + 408, 210, 46, 'Clear pulls', () => { this.g.clearPulls(); }, { key: 'clrp', confirm: true });
    }
}
module.exports = { View, PAGES };

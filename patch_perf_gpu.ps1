# Performance tab, part 2: adds the busiest programs on the car (so the cluster-render service shows up), a GPU line when the car exposes one, and a cleaner separator. Run from the M folder.
$ErrorActionPreference = 'Stop'
$p = '.\shared\perf.js'
if (-not (Test-Path $p)) { throw 'shared\perf.js not found: run patch_perf_tab.ps1 first, from the M folder' }
Copy-Item $p ($p + '.bak') -Force
$perf = @'
'use strict';
/**
 * Performance tab: what the cluster link and the app are doing, live. Counts only while the tab has been opened once.
 *  - updates per second (the app's 40 ms tick) and how late the slowest one came
 *  - messages and picture data sent to the cluster per second, and how often the link was backed up
 *  - sends per second for each shader value (u_speed, u_rpm, u_road ...)
 *  - the app's own CPU and memory; the car's CPU and memory when /proc allows (the GPU is not visible to apps)
 */
const fs = require('fs');

const S = { on: false, last: 0, ticks: 0, gapSum: 0, gapMax: 0, tickAt: 0, msgs: 0, bytes: 0, frames: 0, fbytes: 0, blocked: 0, uni: {}, r: null, cpu0: null, sys0: null, timer: null, procs0: null, top: [], gpu: null };

function attach(hud) {
    if (S.on || !hud || !hud.client) return;
    S.on = true;
    S.last = Date.now();
    const cl = hud.client;
    try {
        const w = cl._write;
        cl._write = function (m) { S.msgs++; S.bytes += (m && m.length) || 0; if (this.blocked) S.blocked++; return w.apply(this, arguments); };
        const px = cl.pixels;
        cl.pixels = function (ref, rects, p) { const ok = px.apply(this, arguments); if (ok) { S.frames++; S.fbytes += (p && p.length) || 0; } return ok; };
        const un = cl.uniform;
        cl.uniform = function (ref, name) { S.uni[name] = (S.uni[name] || 0) + 1; return un.apply(this, arguments); };
        const tk = hud._tick;
        hud._tick = function () {
            const now = Date.now();
            if (S.tickAt) { const g = now - S.tickAt; S.gapSum += g; if (g > S.gapMax) S.gapMax = g; }
            S.tickAt = now; S.ticks++;
            return tk.apply(this, arguments);
        };
    } catch (e) { /* counts stay at 0 */ }
}

function readSys() {
    const o = {};
    try {
        const st = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
        const idle = st[3] + (st[4] || 0), total = st.reduce((a, b) => a + b, 0);
        if (S.sys0) { const di = idle - S.sys0.idle, dt = total - S.sys0.total; if (dt > 0) o.cpu = Math.max(0, Math.min(100, 100 * (1 - di / dt))); }
        S.sys0 = { idle, total };
    } catch (e) { /* no /proc/stat */ }
    try {
        const mi = fs.readFileSync('/proc/meminfo', 'utf8'), g = (k) => { const m = mi.match(new RegExp(k + ':\\s+(\\d+)')); return m ? Number(m[1]) / 1024 : null; };
        const tot = g('MemTotal'), av = g('MemAvailable');
        if (tot && av !== null) { o.memTotal = tot; o.memUsed = tot - av; }
    } catch (e) { /* no /proc/meminfo */ }
    return o;
}


function readProcs() {
    const out = {};
    let list = [];
    try { list = fs.readdirSync('/proc'); } catch (e) { return null; }
    list.forEach((d) => {
        if (!/^\d+$/.test(d)) return;
        try {
            const s = fs.readFileSync('/proc/' + d + '/stat', 'utf8'), i = s.lastIndexOf(')');
            const f = s.slice(i + 2).split(' ');
            out[d] = { name: s.slice(s.indexOf('(') + 1, i), t: Number(f[11]) + Number(f[12]) };
        } catch (e) { /* gone */ }
    });
    return out;
}
/** GPU: whatever the kernel shows (Intel gt_*_freq_mhz, devfreq); the share of the top clock is only a rough load */
function readGpu() {
    const rd = (p) => { try { return fs.readFileSync(p, 'utf8').trim(); } catch (e) { return null; } };
    const num = (p) => { const v = rd(p); return v !== null && /^\d+(\.\d+)?$/.test(v) ? Number(v) : null; };
    const dr = ['/sys/class/drm/card0', '/sys/class/drm/card1'];
    for (const d of dr) {
        const cur = num(d + '/gt_act_freq_mhz') !== null ? num(d + '/gt_act_freq_mhz') : num(d + '/gt_cur_freq_mhz'), max = num(d + '/gt_max_freq_mhz');
        if (cur !== null) return { text: cur + ' MHz' + (max ? ' of ' + max + ' (' + Math.round(100 * cur / max) + ' %)' : ''), pct: max ? 100 * cur / max : null };
    }
    try {
        const dv = fs.readdirSync('/sys/class/devfreq');
        for (const n of dv) {
            const b = '/sys/class/devfreq/' + n, load = rd(b + '/load'), cur = num(b + '/cur_freq'), max = num(b + '/max_freq');
            if (load !== null) return { text: n + ' load ' + load, pct: parseFloat(load) || null };
            if (cur !== null && max) return { text: n + ' ' + Math.round(cur / 1e6) + ' of ' + Math.round(max / 1e6) + ' MHz', pct: 100 * cur / max };
        }
    } catch (e) { /* no devfreq */ }
    return null;
}

function sample() {
    const now = Date.now(), dt = (now - S.last) / 1000;
    if (dt < 1) return;
    const r = {
        dt, ticks: S.ticks / dt, gapAvg: S.ticks > 1 ? S.gapSum / (S.ticks - 1) : 0, gapMax: S.gapMax,
        msgs: S.msgs / dt, kb: S.bytes / 1024 / dt, frames: S.frames / dt, fkb: S.fbytes / 1024 / dt, blocked: S.blocked / dt,
        uni: Object.keys(S.uni).map((k) => [k, S.uni[k] / dt]).sort((a, b) => b[1] - a[1]),
    };
    try {
        const cu = process.cpuUsage();
        if (S.cpu0) r.appCpu = 100 * ((cu.user - S.cpu0.user) + (cu.system - S.cpu0.system)) / (dt * 1e6);
        S.cpu0 = cu;
        r.appMb = process.memoryUsage().rss / 1048576;
    } catch (e) { /* no process stats */ }
    Object.assign(r, readSys());
    try {
        const p = readProcs();
        if (p && S.procs0) {
            const rows = [];
            Object.keys(p).forEach((k) => { const o = S.procs0[k]; if (o) rows.push([p[k].name, (p[k].t - o.t) / dt]); });
            S.top = rows.sort((a, b) => b[1] - a[1]).slice(0, 3);
        }
        S.procs0 = p;
        S.gpu = readGpu();
    } catch (e) { /* no /proc */ }
    S.r = r;
    S.last = now; S.ticks = 0; S.gapSum = 0; S.gapMax = 0; S.msgs = 0; S.bytes = 0; S.frames = 0; S.fbytes = 0; S.blocked = 0; S.uni = {};
}

function verdict(r) {
    if (!r) return ['Collecting...', '#8a96a8'];
    if (r.blocked > 0) return ['The link to the cluster is backed up: too much is being sent', '#ff6a6a'];
    if (r.gapMax > 150) return ['The app is falling behind (a tick came ' + Math.round(r.gapMax) + ' ms late): CPU is busy', '#e0a340'];
    if (r.fkb > 600) return ['Lots of picture data (' + Math.round(r.fkb) + ' KB/s): the text or layers redraw a lot', '#e0a340'];
    return ['Link and app look healthy', '#7fd3a0'];
}

function summary() {
    if (!S.on || !S.r) return 'live stats';
    return Math.round(S.r.ticks) + ' updates/s, ' + Math.round(S.r.kb + S.r.fkb) + ' KB/s';
}

const OK = '#7fd3a0', WARN = '#e0a340', BAD = '#ff6a6a', TXT = '#eef2f8', DIM = '#8a96a8', LAB = '#6f7b8f';
function card(cv, x, y, w, h) { cv.card(x, y, w, h, 16, [[0, '#ffffff0b'], [1, '#ffffff04']]); cv.strokeRoundRect(x, y, w, h, 16, 1, '#ffffff12'); }
function head(cv, x, y, s) { cv.text(s.toUpperCase(), x, y, 14, LAB, { font: 'bold', spacing: 2.4, literal: true }); }
function row(cv, x, y, w, name, val, col) {
    cv.text(name, x, y, 18, DIM, { literal: true });
    cv.text(val, x + w, y, 20, col || TXT, { align: 'right', font: 'bold', literal: true });
}
const f0 = (v) => (v === undefined || v === null || isNaN(v)) ? '--' : String(Math.round(v));
const f1 = (v) => (v === undefined || v === null || isNaN(v)) ? '--' : v.toFixed(1);

/** the tab body (installed as Page.prototype.perfTab; `this` is the page) */
function tab(cv, bottom) {
    attach(this.hud);
    if (!S.timer) S.timer = setInterval(() => { if (this.tab === 'perf') { sample(); this.kick(); } }, 1000);
    sample();
    const r = S.r, CX = 300, CR = 1584, lw = 620, rx = CX + lw + 24, rw = CR - rx;
    cv.text('PERFORMANCE', CX, 70, 14, LAB, { font: 'bold', spacing: 2.4, literal: true });
    const v = verdict(r);
    cv.roundRect(CX, 82, 10, 10, 5, v[1]);
    cv.text(v[0], CX + 22, 93, 19, v[1], { font: 'bold', literal: true });
    const y0 = 112, h = bottom - y0 - 6;
    // left: the link
    card(cv, CX, y0, lw, h);
    head(cv, CX + 18, y0 + 28, 'Link to the cluster, per second');
    let y = y0 + 64; const iw = lw - 36;
    row(cv, CX + 18, y, iw, 'App updates (target 25)', f0(r && r.ticks), r && r.ticks < 20 ? WARN : TXT); y += 34;
    row(cv, CX + 18, y, iw, 'Time between updates, average', r ? f0(r.gapAvg) + ' ms' : '--'); y += 34;
    row(cv, CX + 18, y, iw, 'Time between updates, slowest', r ? f0(r.gapMax) + ' ms' : '--', r && r.gapMax > 150 ? WARN : TXT); y += 34;
    row(cv, CX + 18, y, iw, 'Messages sent', r ? f0(r.msgs) + '  /  ' + f1(r.kb) + ' KB' : '--'); y += 34;
    row(cv, CX + 18, y, iw, 'Picture updates (text)', r ? f0(r.frames) + '  /  ' + f0(r.fkb) + ' KB' : '--', r && r.fkb > 600 ? WARN : TXT); y += 34;
    row(cv, CX + 18, y, iw, 'Link backed up', r ? f1(r.blocked) : '--', r && r.blocked > 0 ? BAD : OK);
    // left bottom: the busiest programs on the car (one core is 100 %)
    const nrow = Math.min(3, Math.floor((h - 314) / 28) + 1);
    if (nrow > 0) {
        head(cv, CX + 18, y + 40, 'Busiest on the car (one core = 100 %)');
        (S.top.length ? S.top : [['collecting...', 0]]).slice(0, nrow).forEach((e, i) => {
            const yy = y + 72 + i * 28;
            row(cv, CX + 18, yy, iw, String(e[0]).slice(0, 26), S.top.length ? f0(e[1]) + ' %' : '', e[1] > 80 ? WARN : TXT);
        });
    }
    // right top: sends per value
    const th = 160;
    card(cv, rx, y0, rw, th);
    head(cv, rx + 18, y0 + 28, 'Sent to the shader, per second');
    const list = r ? r.uni.slice(0, 4) : [];
    list.forEach((e, i) => {
        const yy = y0 + 62 + i * 27, bw = Math.min(180, e[1] * 4);
        cv.text(e[0], rx + 18, yy, 17, DIM, { literal: true });
        cv.roundRect(rx + 190, yy - 13, Math.max(3, bw), 12, 6, e[1] > 22 ? WARN : '#2b7fff');
        cv.text(f1(e[1]), rx + rw - 18, yy, 18, TXT, { align: 'right', font: 'bold', literal: true });
    });
    if (r && !list.length) cv.text('nothing sent: everything is still', rx + 18, y0 + 66, 17, DIM, { literal: true });
    // right bottom: the machine
    const sy = y0 + th + 12;
    card(cv, rx, sy, rw, h - th - 12);
    head(cv, rx + 18, sy + 28, 'App and car');
    let y2 = sy + 62; const w2 = rw - 36;
    row(cv, rx + 18, y2, w2, 'This app: CPU', r && r.appCpu !== undefined ? f0(r.appCpu) + ' %' : '--', r && r.appCpu > 80 ? WARN : TXT); y2 += 30;
    row(cv, rx + 18, y2, w2, 'This app: memory', r && r.appMb !== undefined ? f0(r.appMb) + ' MB' : '--'); y2 += 30;
    row(cv, rx + 18, y2, w2, 'Car: CPU', r && r.cpu !== undefined ? f0(r.cpu) + ' %' : 'not shown', r && r.cpu > 85 ? WARN : TXT); y2 += 30;
    row(cv, rx + 18, y2, w2, 'Car: memory', r && r.memUsed !== undefined ? f0(r.memUsed) + ' / ' + f0(r.memTotal) + ' MB' : 'not shown'); y2 += 30;
    row(cv, rx + 18, y2, w2, 'GPU', S.gpu ? S.gpu.text : 'not shown by the car', S.gpu && S.gpu.pct > 85 ? WARN : TXT);
}

module.exports = { tab, summary, attach, _state: S, _sample: sample };
'@
[IO.File]::WriteAllText($p, $perf.Replace("`r`n", "`n"), (New-Object Text.UTF8Encoding($false)))
Write-Host 'perf.js updated (backup perf.js.bak). Restart the app on the car.'

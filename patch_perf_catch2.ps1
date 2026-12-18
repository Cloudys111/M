# Performance tab, part 6: Catch the lag compares the shift with the calm seconds before blaming the app, says when the GPU is busy but its clock stays low, points out when the GPU load swings from second to second even when calm, shows the GPU's low-to-high range on the Live view too, and scans and draws less while recording (so the recording does not load the GPU it measures). Overwrites shared\perf.js. Run from the M folder.
$ErrorActionPreference = 'Stop'
$p = '.\shared\perf.js'
if (-not (Test-Path $p)) { throw 'shared\perf.js not found: run patch_perf_catch.ps1 first, from the M folder' }
Copy-Item $p ($p + '.catch2.bak') -Force
$perf = @'
'use strict';
/**
 * Performance tab: what the cluster link and the app are doing, live. Counts only while the tab has been opened once.
 *  - updates per second (the app's 40 ms tick) and how late the slowest one came
 *  - messages and picture data sent to the cluster per second, and how often the link was backed up
 *  - sends per second for each shader value (u_speed, u_rpm, u_road ...)
 *  - the app's own CPU and memory; the car's CPU and memory when /proc allows
 *  - the GPU: its clock, how busy it is (time not idle), which programs use it when the kernel says, and a "Find the cause" test that
 *    switches this theme's layers off for a few seconds and shows how much of the GPU load went with them
 *  - "Catch the lag": records a drive, compares the seconds around each upshift flash with the calm seconds, and says what the cause is
 */
const fs = require('fs');

const S = { on: false, last: 0, ticks: 0, gapSum: 0, gapMax: 0, tickAt: 0, msgs: 0, bytes: 0, frames: 0, fbytes: 0, blocked: 0, uni: {}, r: null, cpu0: null, sys0: null, timer: null, procs0: null, top: [], gpu: null, gpuProcs: [], rc6: null, fdAt: 0, fd0: null, fdSkip: 0, test: null, res: null, workMs: 0, workN: 0, pageMs: 0, pageN: 0, pageHooked: false, late: 0, workMax: 0, gh: [], hud: null, view: 'live', rec: null, recRes: null };

function attach(hud) {
    if (S.on || !hud || !hud.client) return;
    S.on = true;
    S.hud = hud;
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
            if (S.tickAt) { const g = now - S.tickAt; S.gapSum += g; if (g > S.gapMax) S.gapMax = g; if (g > 70) S.late++; }
            S.tickAt = now; S.ticks++;
            const t0 = process.hrtime();
            try { return tk.apply(this, arguments); } finally { const d = process.hrtime(t0); { const wm = d[0] * 1e3 + d[1] / 1e6; S.workMs += wm; S.workN++; if (wm > S.workMax) S.workMax = wm; } }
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

const rd = (p) => { try { return fs.readFileSync(p, 'utf8').trim(); } catch (e) { return null; } };
const num = (p) => { const v = rd(p); return v !== null && /^\d+(\.\d+)?$/.test(v) ? Number(v) : null; };

/** GPU: clock, and how busy (100 % minus the time the GPU sat in its idle state, RC6), whatever the kernel shows (Intel i915, or devfreq) */
function readGpu(dt) {
    const out = { mhz: null, max: null, busy: null, text: null, pct: null };
    for (const d of ['/sys/class/drm/card0', '/sys/class/drm/card1']) {
        let cur = num(d + '/gt_act_freq_mhz'); if (cur === null) cur = num(d + '/gt_cur_freq_mhz');
        if (cur === null) cur = num(d + '/gt/gt0/rps_act_freq_mhz');
        if (cur === null) continue;
        out.mhz = cur; out.max = num(d + '/gt_max_freq_mhz') || num(d + '/gt_RP0_freq_mhz') || null;
        const rc6 = num(d + '/power/rc6_residency_ms') !== null ? num(d + '/power/rc6_residency_ms') : num(d + '/gt/gt0/rc6_residency_ms');
        const now = Date.now();
        if (rc6 !== null) {
            if (S.rc6 && now > S.rc6.t) out.busy = Math.max(0, Math.min(100, 100 * (1 - (rc6 - S.rc6.ms) / (now - S.rc6.t))));
            S.rc6 = { ms: rc6, t: now };
        }
        break;
    }
    if (out.mhz === null) {
        try {
            for (const n of fs.readdirSync('/sys/class/devfreq')) {
                const b = '/sys/class/devfreq/' + n, load = rd(b + '/load'), cur = num(b + '/cur_freq'), max = num(b + '/max_freq');
                if (cur !== null) { out.mhz = Math.round(cur / 1e6); out.max = max ? Math.round(max / 1e6) : null; }
                if (load !== null) out.busy = parseFloat(load) || null;
                if (out.mhz !== null || out.busy !== null) break;
            }
        } catch (e) { /* no devfreq */ }
    }
    if (out.mhz === null && out.busy === null) return null;
    out.pct = out.busy !== null ? out.busy : (out.max ? 100 * out.mhz / out.max : null);
    return out;
}

/** Which programs use the GPU: the kernel's per-open-file counters (/proc/<pid>/fdinfo, "drm-engine-render: N ns"), when it has them */
function readFd() {
    const per = {};
    let pids = [];
    try { pids = fs.readdirSync('/proc'); } catch (e) { return null; }
    let any = false;
    for (const pid of pids) {
        if (!/^\d+$/.test(pid)) continue;
        let fds;
        try { fds = fs.readdirSync('/proc/' + pid + '/fd'); } catch (e) { continue; }
        const seen = {};
        for (const fd of fds) {
            let t;
            try { t = fs.readlinkSync('/proc/' + pid + '/fd/' + fd); } catch (e) { continue; }
            if (t.indexOf('/dev/dri/') !== 0) continue;
            const txt = rd('/proc/' + pid + '/fdinfo/' + fd);
            if (!txt) continue;
            const id = (txt.match(/drm-client-id:\s*(\d+)/) || [])[1] || fd;
            if (seen[id]) continue;
            seen[id] = true;
            let ns = 0;
            txt.split('\n').forEach((l) => { const m = l.match(/^drm-engine-(?!capacity)[\w-]+:\s*(\d+)\s*ns/); if (m) { ns += Number(m[1]); any = true; } });
            let name = pid;
            try { name = fs.readFileSync('/proc/' + pid + '/comm', 'utf8').trim(); } catch (e) { /* gone */ }
            per[pid] = { name, ns: ((per[pid] && per[pid].ns) || 0) + ns };
        }
    }
    return any ? per : { none: true };
}

/** which group a layer belongs to, from the widget that made it: bands (the Sport shaders), art, fills, text (everything else) */
function groupOf(hud, p) {
    let g = 'text';
    try {
        hud.widgets.forEach((x) => {
            if (x.ref !== p.ref || !x.w) return;
            const t = x.w.type;
            g = (t === 'sdash' || t === 'sband' || t === 'mdash' || t === 'mview' || t === 'aview' || t === 'rglass' || t === 'vdash') ? 'bands' : (t === 'art' || t === 'fill' || t === 'boxes' || t === 'swatchimg') ? 'art' : 'text';
        });
    } catch (e) { /* keep text */ }
    return g;
}
/** the layers of this theme (the app keeps them in hud.placed): those of the given groups on or off */
function setLayers(hud, vis, groups) {
    let n = 0;
    (hud.placed || []).forEach((p) => {
        try {
            if (groups && groups.indexOf(groupOf(hud, p)) < 0) return;
            p.c.set(p.ref, { visible: vis }); n++;
        } catch (e) { /* layer gone */ }
    });
    return n;
}

// each step: what is switched off (groups), and its name
const PHASES = [['Theme on', []], ['Shader layers off', ['bands']], ['Art + fills off', ['art']], ['Text off', ['text']], ['Everything off', ['bands', 'art', 'text']], ['Theme on again', []]];
const SETTLE = 2, MEASURE = 5;   // seconds per step: let the GPU clock settle, then average
function applyPhase(hud, i) { setLayers(hud, true); if (PHASES[i][1].length) setLayers(hud, false, PHASES[i][1]); }
function startTest(hud) {
    if (S.test || !hud) return;
    S.res = null;
    S.test = { i: 0, sec: 0, acc: [], res: [], t0: Date.now(), hud };
    if (!(hud.placed || []).length) { S.test = null; S.res = { err: 'no layers to switch' }; return; }
    applyPhase(hud, 0);
}
function endTest(ok) {
    const T = S.test; if (!T) return;
    S.test = null;
    setLayers(T.hud, true);
    if (!ok) { S.res = { err: 'stopped' }; return; }
    S.res = { phases: T.res };
}
function stepTest() {
    const T = S.test; if (!T) return;
    if (Date.now() - T.t0 > 120000) return endTest(false);
    T.sec++;
    if (T.sec > SETTLE && S.r) T.acc.push({ busy: S.gpu && S.gpu.busy, mhz: S.gpu && S.gpu.mhz, cpu: S.r.cpu });
    if (T.sec >= SETTLE + MEASURE) {
        const av = (k) => { const v = T.acc.map((a) => a[k]).filter((x) => typeof x === 'number' && !isNaN(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
        T.res.push({ name: PHASES[T.i][0], busy: av('busy'), mhz: av('mhz'), cpu: av('cpu') });
        T.i++; T.sec = 0; T.acc = [];
        if (T.i >= PHASES.length) return endTest(true);
        applyPhase(T.hud, T.i);
    }
}
/** what the test says, as [text, colour] lines: the baseline, then how much each group is worth */
function testLines() {
    const R = S.res;
    if (!R) return null;
    if (R.err) return [['Test ' + R.err, WARN]];
    const p = R.phases, f = (x) => (x === null || x === undefined) ? '--' : String(Math.round(x));
    const useBusy = p.every((e) => e.busy !== null);
    const key = useBusy ? 'busy' : 'mhz', unit = useBusy ? 'pts' : 'MHz', big = useBusy ? 6 : 50;
    const base = (p[0][key] + p[p.length - 1][key]) / 2;
    if (isNaN(base)) return [['The car does not show GPU numbers', WARN]];
    const lines = [['On: ' + f(base) + (useBusy ? ' % busy' : ' MHz') + '   (off: ' + f(p[4][key]) + ')', TXT]];
    let top = null;
    for (let i = 1; i <= 3; i++) {
        const d = base - p[i][key];
        lines.push([p[i].name + ': ' + (d >= 0 ? '-' : '+') + f(Math.abs(d)) + ' ' + unit, d >= big ? WARN : TXT]);
        if (!top || d > top[1]) top = [p[i].name, d];
    }
    const all = base - p[4][key];
    lines.unshift([all >= big ? 'Biggest part: ' + top[0].replace(' off', '') : 'Switching the theme off barely changes it: not the theme', all >= big ? WARN : OK]);
    return lines;
}

// ---- Catch the lag: record a drive, then compare the seconds of an upshift flash with the calm seconds ----
const REC_MAX = 120;   // seconds
function startRec() { if (S.rec) return; S.recRes = null; S.rec = { t0: Date.now(), rows: [], shifts: 0, seen: {} }; }
function stopRec() { const R = S.rec; S.rec = null; if (R) S.recRes = analyse(R); }
function recStep(r, now) {
    const R = S.rec;
    if (!R) return;
    let fl = false;
    (S.hud && S.hud.widgets ? S.hud.widgets : new Map()).forEach((x) => {
        if (!x || !x.sparkT) return;
        if (now - x.sparkT < 1500) fl = true;
        const k = Math.floor(x.sparkT / 1000);
        if (x.sparkT >= R.t0 && !R.seen[k]) { R.seen[k] = 1; R.shifts++; }
    });
    const g = S.gpu || {};
    R.rows.push({ fl, ticks: r.ticks, gapMax: r.gapMax, late: r.late, work: r.work, workMax: r.workMax, blocked: r.blocked, busy: g.busy, mhz: g.mhz, max: g.max, cpu: r.cpu, appCpu: r.appCpu });
    if (R.rows.length >= REC_MAX) stopRec();
}
const col = (a, k) => a.map((e) => e[k]).filter((x) => typeof x === 'number' && !isNaN(x));
const avg = (a, k) => { const v = col(a, k); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
const low = (a, k) => { const v = col(a, k); return v.length ? Math.min.apply(null, v) : null; };
const peak = (a, k) => { const v = col(a, k); return v.length ? Math.max.apply(null, v) : null; };
const tot = (a, k) => col(a, k).reduce((s, x) => s + x, 0);
function analyse(R) {
    const F = R.rows.filter((e) => e.fl), C = R.rows.filter((e) => !e.fl);
    if (!R.shifts || !F.length) return { err: 'No upshift was seen while recording. Shift up a few times and try again.' };
    if (C.length < 3) return { err: 'Too few calm seconds to compare. Record for longer, with some driving between shifts.' };
    const m = (a) => ({ ticks: avg(a, 'ticks'), gap: peak(a, 'gapMax'), late: avg(a, 'late'), work: avg(a, 'work'), workMax: peak(a, 'workMax'), blocked: tot(a, 'blocked'), cpu: avg(a, 'cpu'), busy: avg(a, 'busy'), bmin: low(a, 'busy'), bmax: peak(a, 'busy'), mhz: avg(a, 'mhz'), max: peak(a, 'max') });
    const f = m(F), c = m(C), n = (x) => (x === null ? 0 : x);
    let v;
    const lowClk = f.mhz !== null && (f.max ? f.mhz < 0.5 * f.max : f.mhz < 300);
    const shiftLate = n(f.late) - n(c.late) >= 1.5 || (f.gap > 100 && f.gap > 1.5 * n(c.gap));
    if (f.blocked > 0) v = ['The cluster cannot keep up with the flash', BAD, 'The link to the cluster backed up during the flash: the app sends faster than the cluster draws. The fix is to send less during the flash (fewer steps) or make it cheaper to draw.'];
    else if (shiftLate) {
        if (f.cpu !== null && f.cpu > 85) v = ['The car\'s CPU is overloaded during a shift', WARN, 'The head unit is using ' + Math.round(f.cpu) + ' % of its CPU while you shift, so this app\'s updates come late (slowest ' + Math.round(f.gap) + ' ms). Something else is busy, often Android Auto.'];
        else if (n(f.work) - n(c.work) > 5 || f.work > 10) v = ['The app\'s own update is too slow during a shift', WARN, 'An update takes ' + Math.round(n(f.work)) + ' ms on average (calm: ' + Math.round(n(c.work)) + ' ms), so the next one is late. The fix is to do less work per update during the flash.'];
        else v = ['Updates come later during a shift, but nothing here is overloaded', WARN, 'The app is fast and the CPU is not full, yet updates arrive up to ' + Math.round(f.gap) + ' ms late (calm: ' + Math.round(n(c.gap)) + '). Something outside this app is delaying it: record again with Android Auto off to compare.'];
    } else if (c.busy !== null && c.busy > 85 && n(f.busy) - c.busy < 10) v = ['The GPU is already busy before the shift', WARN, 'It is ' + Math.round(c.busy) + ' % busy even when calm, and the flash adds little. The load comes from something other than the flash (Android Auto and the rest of the screen).'];
    else if (f.busy !== null && f.busy > 85 && lowClk) v = ['The GPU is busy but its clock stays low', WARN, 'It is ' + Math.round(f.busy) + ' % busy during the flash at only ' + Math.round(f.mhz) + ' MHz (calm: ' + Math.round(n(c.mhz)) + ' MHz). The car is not raising the GPU clock, so the flash has far less to work with than it needs. The app cannot set that clock, so the flash must cost less.'];
    else if (f.busy !== null && f.busy > 90) v = ['The flash is too heavy for the GPU', WARN, 'During the flash the GPU is ' + Math.round(f.busy) + ' % busy' + (f.mhz !== null ? ' at ' + Math.round(f.mhz) + ' MHz' : '') + ', so it has no room left. The fix is a cheaper flash: fewer steps or a simpler effect.'];
    else v = ['The app, the link and the GPU all keep up', OK, 'Updates arrive on time, the link never backs up and the GPU has room. If it still looks laggy, the cluster\'s own drawing is the slow part, and this page cannot see inside it.'];
    // late updates that are there when calm too are not a shift problem: say so on their own line
    const always = n(c.late) >= 0.8 && n(c.gap) > 100 ? 'Also: updates come late about ' + c.late.toFixed(1) + ' times a second even when calm (up to ' + Math.round(c.gap) + ' ms), so that part is not the shift.' : null;
    if (always) v[2] += ' ' + always;
    if (c.bmin !== null && c.bmax !== null && c.bmax - c.bmin >= 40) v[2] += ' Also: the GPU load swings between ' + Math.round(c.bmin) + ' and ' + Math.round(c.bmax) + ' % from one second to the next even when calm, so something loads it in bursts that are not the flash.';
    return { v, f, c, nF: F.length, nC: C.length, shifts: R.shifts };
}
function wrap(s, n) {
    const out = []; let line = '';
    String(s).split(' ').forEach((w) => { if ((line + ' ' + w).trim().length > n) { out.push(line); line = w; } else line = (line + ' ' + w).trim(); });
    if (line) out.push(line);
    return out;
}

function sample() {
    const now = Date.now(), dt = (now - S.last) / 1000;
    if (dt < 1) return;
    const r = {
        dt, ticks: S.ticks / dt, gapAvg: S.ticks > 1 ? S.gapSum / (S.ticks - 1) : 0, gapMax: S.gapMax,
        work: S.workN ? S.workMs / S.workN : 0, workMax: S.workMax, late: S.late / dt, pageMs: S.pageN ? S.pageMs / S.pageN : 0, pageFps: S.pageN / dt,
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
        const p = S.rec ? null : readProcs();   // while recording: no scan of every process (it stalls the app about once a second)
        if (p && S.procs0) {
            const rows = [];
            Object.keys(p).forEach((k) => { const o = S.procs0[k]; if (o) rows.push([p[k].name, (p[k].t - o.t) / dt]); });
            S.top = rows.sort((a, b) => b[1] - a[1]).slice(0, 3);
        }
        S.procs0 = p;
    } catch (e) { /* no /proc */ }
    try { S.gpu = readGpu(dt); } catch (e) { S.gpu = null; }
    if (S.gpu && typeof S.gpu.busy === 'number') { S.gh.push(S.gpu.busy); if (S.gh.length > 10) S.gh.shift(); }
    // GPU time per program: the scan opens a few files per program, so it backs off if it is slow
    try {
        if (S.rec) { /* recording: skip the per-program GPU scan */ }
        else if (S.fdSkip > 0) S.fdSkip--;
        else {
            const t0 = Date.now(), fd = readFd(), took = Date.now() - t0;
            if (took > 80) S.fdSkip = 4;
            if (fd && fd.none) S.gpuProcs = null;
            else if (fd) {
                if (S.fd0 && S.fd0.at < t0) {
                    const sec = (t0 - S.fd0.at) / 1000, rows = [];
                    Object.keys(fd).forEach((k) => { const o = S.fd0.per[k]; if (o) rows.push([fd[k].name, 100 * (fd[k].ns - o.ns) / (sec * 1e9)]); });
                    S.gpuProcs = rows.filter((e) => e[1] >= 0.5).sort((a, b) => b[1] - a[1]).slice(0, 3);
                }
                S.fd0 = { at: t0, per: fd };
            }
        }
    } catch (e) { S.gpuProcs = null; }
    S.r = r;
    try { recStep(r, now); } catch (e) { S.rec = null; }
    S.last = now; S.workMs = 0; S.workN = 0; S.workMax = 0; S.late = 0; S.pageMs = 0; S.pageN = 0; S.ticks = 0; S.gapSum = 0; S.gapMax = 0; S.msgs = 0; S.bytes = 0; S.frames = 0; S.fbytes = 0; S.blocked = 0; S.uni = {};
    stepTest();
}

function verdict(r) {
    if (!r) return ['Collecting...', '#8a96a8'];
    if (S.test) return ['Test running: the theme is switched off for a few seconds', '#e0a340'];
    if (r.blocked > 0) return ['The link to the cluster is backed up: too much is being sent', '#ff6a6a'];
    if (r.gapMax > 150) return ['The app is falling behind (a tick came ' + Math.round(r.gapMax) + ' ms late): CPU is busy', '#e0a340'];
    if (r.fkb > 600) return ['Lots of picture data (' + Math.round(r.fkb) + ' KB/s): the text or layers redraw a lot', '#e0a340'];
    if (S.gpu && S.gpu.busy !== null && S.gpu.busy > 85) return ['The GPU is busy (' + Math.round(S.gpu.busy) + ' %): press Find the cause', '#e0a340'];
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
    if (!S.timer) S.timer = setInterval(() => { if (this.tab === 'perf' || S.test) { sample(); this.kick(); } else if (S.rec) sample(); }, 1000);
    if (!S.pageHooked) {
        S.pageHooked = true;
        const rn = this.render;
        this.render = function () { const t0 = process.hrtime(); try { return rn.apply(this, arguments); } finally { const d = process.hrtime(t0); S.pageMs += d[0] * 1e3 + d[1] / 1e6; S.pageN++; } };
    }
    sample();
    const r = S.r, CX = 300, CR = 1584, gap = 24, lw = Math.floor((CR - CX - gap) / 2), rx = CX + lw + gap, rw = CR - rx;
    cv.text('PERFORMANCE', CX, 70, 14, LAB, { font: 'bold', spacing: 2.4, literal: true });
    const v = verdict(r);
    cv.roundRect(CX, 82, 10, 10, 5, v[1]);
    cv.text(v[0], CX + 22, 93, 19, v[1], { font: 'bold', literal: true });
    const y0 = 112, lim = bottom - 6, RH = 28;
    // view switch (top right)
    [['live', 'Live', 96], ['catch', S.rec ? 'Recording' : 'Catch the lag', 190]].reduce((x, e) => {
        const on = S.view === e[0];
        cv.roundRect(x, 64, e[2], 34, 17, on ? '#2b7fff' : '#ffffff14');
        cv.text(e[1], x + e[2] / 2, 87, 16, TXT, { align: 'center', font: 'bold', literal: true });
        cv.target(x, 64, e[2], 34, () => { S.view = e[0]; this.kick(); }, 'perf:view:' + e[0], 17);
        return x + e[2] + 10;
    }, CR - 96 - 190 - 10);
    // a card: title, rows [name, value, colour], drawn at (x, y); rows that do not fit are left out; returns the next y
    const stack = (x, y, w, title, rows, extra) => {
        const top = extra || 0;
        const fit = Math.max(1, Math.min(rows.length, Math.floor((lim - y - 50 - top - 10) / RH)));
        const h = 50 + top + fit * RH + 10;
        card(cv, x, y, w, h);
        head(cv, x + 18, y + 28, title);
        for (let i = 0; i < fit; i++) {
            const e = rows[i], yy = y + 62 + top + i * RH;
            if (e.length === 2) cv.text(e[0], x + 18, yy, 17, e[1] || TXT, { literal: true });
            else row(cv, x + 18, yy, w - 36, e[0], e[1], e[2]);
        }
        return y + h + 12;
    };
    if (S.view === 'catch') {
        const R = S.rec, X = S.recRes;
        const lines = [];
        let bh2 = 0;
        if (R) {
            const secs = Math.round((Date.now() - R.t0) / 1000);
            lines.push(['Recording: ' + secs + ' s of ' + REC_MAX + ', ' + R.shifts + (R.shifts === 1 ? ' shift' : ' shifts') + ' seen', WARN]);
            lines.push(['Drive and shift up a few times. Press Stop when done.', DIM]);
        } else if (X && X.err) { wrap(X.err, 62).forEach((s) => lines.push([s, WARN])); }
        else if (X) {
            lines.push([X.v[0], X.v[1]]);
            wrap(X.v[2], 62).slice(0, 9).forEach((s) => lines.push([s, TXT]));
            lines.push(['Based on ' + X.shifts + (X.shifts === 1 ? ' shift' : ' shifts') + ' (' + X.nF + ' s of flash, ' + X.nC + ' s calm)', DIM]);
        } else {
            lines.push(['Press Start, then drive and shift up a few times.', DIM]);
            lines.push(['It records up to 2 minutes, compares each upshift', DIM]);
            lines.push(['flash with the calm seconds, and names the cause.', DIM]);
        }
        const bh = 44, ty = y0;
        const yl = stack(CX, ty, lw, 'Catch the lag', lines.map((e) => [e[0], e[1]]), bh + 4);
        const bw = R ? 150 : 150, bx = CX + lw - bw - 18, by = ty + 40;
        cv.roundRect(bx, by, bw, bh - 4, 18, R ? '#ffffff14' : '#2b7fff');
        cv.text(R ? 'Stop' : 'Start', bx + bw / 2, by + 26, 17, TXT, { align: 'center', font: 'bold', literal: true });
        cv.target(bx, by, bw, bh - 4, () => { if (S.rec) stopRec(); else startRec(); this.kick(); }, 'perf:rec', 18);
        // right: calm against flash
        const X2 = X && !X.err ? X : null, fm = (a, dec) => (a === null || a === undefined || isNaN(a) ? '--' : dec ? a.toFixed(1) : String(Math.round(a))), d = (a, b, dec) => fm(a, dec) + '  ->  ' + fm(b, dec);
        const hi = (b, lim2) => X2 && b !== null && b !== undefined && b > lim2 ? WARN : TXT;
        const rows = X2 ? [
            ['Calm  ->  shift', '', DIM],
            ['App updates per second', d(X2.c.ticks, X2.f.ticks), X2.f.ticks < 20 ? WARN : TXT],
            ['Slowest update (ms)', d(X2.c.gap, X2.f.gap), hi(X2.f.gap, 100)],
            ['Late updates per second', d(X2.c.late, X2.f.late, 1), hi(X2.f.late, 1.5)],
            ['Work per update (ms)', d(X2.c.work, X2.f.work, 1), hi(X2.f.work, 10)],
            ['Link backed up (times)', d(X2.c.blocked, X2.f.blocked), X2.f.blocked > 0 ? BAD : TXT],
            ['Car CPU (%)', d(X2.c.cpu, X2.f.cpu), hi(X2.f.cpu, 85)],
            ['GPU busy (%)', d(X2.c.busy, X2.f.busy), hi(X2.f.busy, 90)],
            ['GPU busy, low to high (%)', fm(X2.c.bmin) + '-' + fm(X2.c.bmax) + '  ->  ' + fm(X2.f.bmin) + '-' + fm(X2.f.bmax), X2.c.bmax - X2.c.bmin >= 40 ? WARN : TXT],
            ['GPU clock (MHz)', d(X2.c.mhz, X2.f.mhz), TXT],
        ] : [['Nothing recorded yet', DIM]];
        stack(rx, y0, rw, 'Calm against a shift', rows.map((e) => (e.length === 2 ? [e[0], e[1]] : e)));
        return;
    }
    // left: the GPU, then the test
    const g = S.gpu;
    const gp = [
        ['GPU clock', g && g.mhz !== null ? f0(g.mhz) + ' MHz' + (g.max ? ' (rated ' + f0(g.max) + ')' : '') : 'not shown by the car'],
        ['GPU busy (time not idle)', g && g.busy !== null ? f0(g.busy) + ' %' + (S.gh.length >= 4 ? '   10 s: ' + f0(Math.min.apply(null, S.gh)) + ' to ' + f0(Math.max.apply(null, S.gh)) : '') : 'not shown by the car', g && g.busy !== null && (g.busy > 85 || (S.gh.length >= 4 && Math.max.apply(null, S.gh) - Math.min.apply(null, S.gh) >= 40)) ? WARN : TXT],
    ];
    if (S.gpuProcs === null) { /* the car does not say: no row */ }
    else if (!S.gpuProcs.length) gp.push(['Used by', 'collecting...', DIM]);
    else S.gpuProcs.forEach((e, i) => gp.push([i ? '' : 'Used by', String(e[0]).slice(0, 22) + '  ' + f0(e[1]) + ' %', e[1] > 50 ? WARN : TXT]));
    let y = stack(CX, y0, lw, 'GPU', gp);
    // the test card
    const tl = S.test ? [['Step ' + (S.test.i + 1) + ' of ' + PHASES.length + ': ' + PHASES[S.test.i][0] + ', ' + Math.max(0, SETTLE + MEASURE - S.test.sec) + ' s', WARN]] : testLines();
    const trows = (tl || [['Switches parts of the theme off for about 45 s', DIM], ['and shows how much GPU load each part costs.', DIM]]).map((e) => [e[0], e[1]]);
    const bh = 44, ty = y;
    y = stack(CX, ty, lw, 'Find the cause', trows, bh + 4);
    const bw = S.test ? 150 : 210, bx = CX + lw - bw - 18, by = ty + 40;
    cv.roundRect(bx, by, bw, bh - 4, 18, S.test ? '#ffffff14' : '#2b7fff');
    cv.text(S.test ? 'Stop' : 'Find the cause', bx + bw / 2, by + 26, 17, TXT, { align: 'center', font: 'bold', literal: true });
    cv.target(bx, by, bw, bh - 4, () => { if (S.test) endTest(false); else startTest(this.hud); this.kick(); }, 'perf:test', 18);
    // right: the link, the app and car, the busiest programs
    const un = r ? r.uni.slice(0, 2).map((e) => e[0] + ' ' + f1(e[1])).join(', ') : '--';
    let y2 = stack(rx, y0, rw, 'Link to the cluster, per second', [
        ['App updates (target 25)', r ? f0(r.ticks) + ', slowest ' + f0(r.gapMax) + ' ms' : '--', r && (r.ticks < 20 || r.gapMax > 150) ? WARN : TXT],
        ['Messages sent', r ? f0(r.msgs) + '  /  ' + f1(r.kb) + ' KB' : '--'],
        ['Picture updates (text)', r ? f0(r.frames) + '  /  ' + f0(r.fkb) + ' KB' : '--', r && r.fkb > 600 ? WARN : TXT],
        ['Shader values sent', r && r.uni.length ? un : 'nothing: still', r && r.uni.length && r.uni[0][1] > 22 ? WARN : TXT],
        ['Link backed up', r ? f1(r.blocked) : '--', r && r.blocked > 0 ? BAD : OK],
    ]);
    y2 = stack(rx, y2, rw, 'App and car', [
        ['This app: CPU', r && r.appCpu !== undefined ? f0(r.appCpu) + ' %' : '--', r && r.appCpu > 80 ? WARN : TXT],
        ['Car: CPU', r && r.cpu !== undefined ? f0(r.cpu) + ' %' : 'not shown', r && r.cpu > 85 ? WARN : TXT],
        ['This page drawing', r ? f0(r.pageMs) + ' ms, ' + f0(r.pageFps) + '/s' : '--', r && r.pageMs * r.pageFps > 300 ? WARN : TXT],
        ['Memory: app / car', r && r.appMb !== undefined ? f0(r.appMb) + ' MB / ' + (r.memUsed !== undefined ? f0(r.memUsed) + ' MB' : '--') : '--'],
    ]);
    if (lim - y2 > 90) stack(rx, y2, rw, 'Busiest on the car (one core = 100 %)', (S.top.length ? S.top : [['collecting...', 0]]).map((e) => [String(e[0]).slice(0, 26), S.top.length ? f0(e[1]) + ' %' : '', e[1] > 80 ? WARN : TXT]));
}

module.exports = { tab, summary, attach, _state: S, _startRec: startRec, _stopRec: stopRec, _sample: sample, _startTest: startTest, _stepTest: stepTest };
'@
[IO.File]::WriteAllText($p, $perf.Replace("`r`n", "`n"), (New-Object Text.UTF8Encoding($false)))
Write-Host 'perf.js updated (backup perf.js.catch2.bak). Restart the app on the car.'

# Sport performance patch: the Sport theme sends far less to the cluster (smoother, no lag). Run from the M folder.
$ErrorActionPreference = 'Stop'
$hudPath = '.\shared\hud.js'
$raw = [IO.File]::ReadAllText($hudPath)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
if ($t.Contains('Sport perf:')) { Write-Host 'hud.js already patched'; exit 0 }
Copy-Item $hudPath ($hudPath + '.sportperf.bak') -Force

# 1. text widgets: only the changed rectangle is uploaded
$oldBd = @'
    _blitDiff(x, buf) {
        x.px = buf;
        this._blit(x, null, buf);
    }
'@
$newBd = @'
    _blitDiff(x, buf) {
        // Sport perf: only the rectangle that changed goes up (a 3-digit speed was re-sending its whole 600 x 115 box, 276 KB, 5 times a second)
        const was = x.px;
        x.px = buf;
        const c = was && was.length === buf.length ? changes(was, buf, x.w.w, x.w.h) : undefined;
        if (c === undefined) this._blit(x, null, buf);
        else if (c) this._blit(x, [c.rect], c.px);
    }
'@
$oldBd = $oldBd.Replace("`r`n", "`n"); $newBd = $newBd.Replace("`r`n", "`n")
if ($t.Split([string[]]@($oldBd), [StringSplitOptions]::None).Count -ne 2) { throw '_blitDiff not found exactly once' }
$t = $t.Replace($oldBd, $newBd)

# 2. the Sport shader layer: each value sent alone, only when it changed
$start = "const vals = [`n                q(isNum(sp) ? scaleFrac"
$endM = "            x.c.uniform(x.ref, 'u_oil', [vals[3]]);`n"
$i = $t.IndexOf($start, [StringComparison]::Ordinal)
if ($i -lt 0 -or $t.IndexOf($start, $i + 1, [StringComparison]::Ordinal) -ge 0) { throw 'sdash block not found exactly once' }
$j = $t.IndexOf($endM, $i, [StringComparison]::Ordinal)
if ($j -lt 0) { throw 'sdash block end not found' }
$j += $endM.Length
$newSd = @'
const qs = (v, n) => Math.round(Math.min(1, Math.max(0, v)) * n) / n;
            // Sport perf: every value is sent on its own and only when it changed, the speed band and the road at most 8 times a second
            // (each send redraws the whole 1920x660 layer, and they were all re-sent together on every tick)
            const sent = x.sent || (x.sent = {});
            const put = (k, name, arr, gap) => {
                const key = arr.join('|'), o = sent[k];
                if (!force && o && (o.key === key || (gap && now - o.t < gap))) return;
                sent[k] = { key, t: now };
                x.c.uniform(x.ref, name, arr);
            };
            // the road's dashes: one dash and gap per ROAD_DASH_M metres driven, 1/32 steps (so standing still writes nothing)
            if (w.road) {
                const dt = x.roadT ? Math.min(1, (now - x.roadT) / 1000) : 0;
                x.roadT = now;
                x.roadPhase = ((x.roadPhase || 0) + (isNum(sp) ? Math.max(0, sp) / 3.6 : 0) * dt / ROAD_DASH_M) % 1;
                put('road', 'u_road', [w.road[0], w.road[1], Math.round(x.roadPhase * 32) / 32 % 1, 1], 125);
            }
            // upshift sparkle: a rise in the drive gear starts a 1 s fade (1 -> 0) in 1/20 steps, sent as u_spark
            const dg = this.car.data();
            const gNow = dg && isNum(dg.gear) && dg.gear > 0 && (dg.stage === 'D' || !dg.stage) ? dg.gear : null;
            if (gNow !== null && isNum(x.gPrev) && gNow > x.gPrev) x.sparkT = Date.now();
            x.gPrev = gNow;
            put('spark', 'u_spark', [x.sparkT ? Math.round(Math.max(0, 1 - (Date.now() - x.sparkT) / 1000) * 20) / 20 : 0]);
            put('speed', 'u_speed', [qs(isNum(sp) ? scaleFrac(us ? sp * 0.621371 : sp, SPEED_SCALE[us ? 'us' : 'metric']) : 0, 200)], 125);
            put('rpm', 'u_rpm', [qs(isNum(rpm) ? rpm / (w.rpmMax || 8000) : 0, 500)]);
            put('fuel', 'u_fuel', [qs(isNum(fuel) ? fuel : 0, 100)]);
            put('oil', 'u_oil', [qs(isNum(oil) ? (oil - 50) / 100 : 0, 100)]);
'@
$newSd = $newSd.Replace("`r`n", "`n")
$t = $t.Substring(0, $i) + $newSd + "`n" + $t.Substring($j)

if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($hudPath, $t, (New-Object Text.UTF8Encoding($false)))
Write-Host 'hud.js patched: backup is hud.js.sportperf.bak'

# Adds the Rainglass theme hooks. Run from the project root (...\SC):  powershell -ExecutionPolicy Bypass -File .\patch_rainglass.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
function Patch($path, $anchor, $new, $mark) {
    $p = (Resolve-Path $path).Path
    $t = [IO.File]::ReadAllText($p, $u8)
    $crlf = $t.Contains("`r`n")
    $t = $t.Replace("`r`n", "`n")
    $anchor = $anchor.Replace("`r`n", "`n").TrimEnd()
    $new = $new.Replace("`r`n", "`n").TrimEnd()
    $count = ([regex]::Matches($t, [regex]::Escape($anchor))).Count
    if ($t.Contains($mark) -or $count -ne 1) { "NOT patched $path : already done=$($t.Contains($mark)), anchor count=$count"; return }
    Copy-Item $p "$p.rainglass.bak" -Force
    $t = $t.Replace($anchor, $new)
    if ($crlf) { $t = $t.Replace("`n", "`r`n") }
    [IO.File]::WriteAllText($p, $t, $u8)
    "patched $path"
}

# 1. hud.js: create the rglass widget's static uniforms
$a1 = @'
        } else if (w.type === 'mview') {
            // the left scale's line: the points where its pieces meet
'@
$n1 = @'
        } else if (w.type === 'rglass') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_hole', this._hole(w));
            c.uniform(ref, 'u_holeR', [this._holeRadius(w)]);
            c.uniform(ref, 'u_anim', [0, 0, 0, -1]);
        } else if (w.type === 'mview') {
            // the left scale's line: the points where its pieces meet
'@
Patch '.\shared\hud.js' $a1 $n1 "w.type === 'rglass'"

# 2. hud.js: update it (rain phase, time, surge and the upshift spill, every tick)
$a2 = @'
        } else if (w.type === 'vdash') {
            const T = w.tach, q = (v) => Math.round(Math.min(1, Math.max(0, v)) * 400) / 400;
'@
$n2 = @'
        } else if (w.type === 'rglass') {
            const us = this.setting('units') === 'us';
            const sp = this._raw('speed'), rpm = this._raw('rpm'), fuel = this._raw('fuel'), oil = this._raw('oil');
            const q = (v) => Math.round(Math.min(1, Math.max(0, v)) * 500) / 500;
            const dt = x.aT ? Math.min(0.25, (now - x.aT) / 1000) : 0;
            x.aT = now;
            // how fast the revs climb (rpm per second) -> 0..1 "surge": more rain, falling faster
            const rate = isNum(rpm) && isNum(x.rpmPrev) && dt > 0 ? (rpm - x.rpmPrev) / dt : 0;
            x.rpmPrev = isNum(rpm) ? rpm : null;
            x.rate = (x.rate || 0) + (rate - (x.rate || 0)) * Math.min(1, dt * 5);
            x.surge = (x.surge || 0) + (Math.min(1, Math.max(0, x.rate / 2600)) - (x.surge || 0)) * Math.min(1, dt * 6);
            // the rain's fall distance, wrapped at 3500 px (the shader's three layers fall 1, 0.8 and 0.6 of it)
            x.rain = ((x.rain || 0) + (700 + (isNum(sp) ? Math.max(0, sp) : 0) * 2) * (1 + x.surge * 0.9) * dt) % 3500;
            x.clock = ((x.clock || 0) + dt) % 100;
            // an upshift (a rise in the drive gear) cracks the tube: 0..1 over 2 s, off (-1) after
            const dg = this.car.data();
            const gNow = dg && isNum(dg.gear) && dg.gear > 0 && (dg.stage === 'D' || !dg.stage) ? dg.gear : null;
            if (gNow !== null && isNum(x.gPrev) && gNow > x.gPrev) x.brkT = now;
            x.gPrev = gNow;
            const brk = x.brkT && now - x.brkT < 2000 ? Math.round((now - x.brkT) / 2000 * 100) / 100 : -1;
            const vals = [
                q(isNum(sp) ? scaleFrac(us ? sp * 0.621371 : sp, SPEED_SCALE[us ? 'us' : 'metric']) : 0),
                q(isNum(rpm) ? rpm / (w.rpmMax || 8000) : 0),
                q(isNum(fuel) ? fuel : 0),
                q(isNum(oil) ? (oil - 50) / 100 : 0),
            ];
            const key = vals.join('|');
            if (force || key !== x.last) {
                x.last = key;
                x.c.uniform(x.ref, 'u_speed', [vals[0]]);
                x.c.uniform(x.ref, 'u_rpm', [vals[1]]);
                x.c.uniform(x.ref, 'u_fuel', [vals[2]]);
                x.c.uniform(x.ref, 'u_oil', [vals[3]]);
            }
            x.c.uniform(x.ref, 'u_anim', [Math.round(x.rain * 8) / 8, Math.round(x.clock * 20) / 20, Math.round(x.surge * 50) / 50, brk]);
        } else if (w.type === 'vdash') {
            const T = w.tach, q = (v) => Math.round(Math.min(1, Math.max(0, v)) * 400) / 400;
'@
Patch '.\shared\hud.js' $a2 $n2 "w.type === 'rglass') {`n            const us"

# 3. layouts.js: the widget type has no required keys
$a3 = @'
    sdash: ['geo', 'k', 'band', 'ticks', 'fuelSeg', 'oilSeg', 'strip', 'topEnd'],
'@
$n3 = @'
    sdash: ['geo', 'k', 'band', 'ticks', 'fuelSeg', 'oilSeg', 'strip', 'topEnd'],
    rglass: [],
'@
Patch '.\shared\layouts.js' $a3 $n3 'rglass: []'

# 4. the theme list: GT3's entry becomes Rainglass
$p = (Resolve-Path '.\apps\cluster_themes\app.json').Path
$t = [IO.File]::ReadAllText($p, $u8)
$re = [regex]'"gt3",(\s*)"GT3"'
$m = $re.Matches($t).Count
if ($m -gt 0) { Copy-Item $p "$p.rainglass.bak" -Force; $t = $re.Replace($t, '"gt3",$1"Rainglass"'); [IO.File]::WriteAllText($p, $t, $u8); "app.json: $m labels renamed" } else { "app.json: nothing to rename" }
$p = (Resolve-Path '.\apps\cluster_themes\main.js').Path
$t = [IO.File]::ReadAllText($p, $u8)
if ($t.Contains("gt3: 'race dash'")) { Copy-Item $p "$p.rainglass.bak" -Force; $t = $t.Replace("gt3: 'race dash'", "gt3: 'rain + water'"); [IO.File]::WriteAllText($p, $t, $u8); "main.js: tag renamed" } else { "main.js: nothing to rename" }

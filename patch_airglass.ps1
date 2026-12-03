# Airglass: feeds the new shader (fan angle, how hard the last upshift was) and calms the surge to the Stage 2 car's rev climb.
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_airglass.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$raw = [IO.File]::ReadAllText($p, $u8)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
$olds = @(); $news = @()
$olds += @'
            c.uniform(ref, 'u_anim', [0, 0, 0, -1]);
        } else if (w.type === 'mview') {
'@
$news += @'
            c.uniform(ref, 'u_anim', [0, 0, 0, -1]);
            c.uniform(ref, 'u_aux', [0, 0, 0, 0]);
        } else if (w.type === 'mview') {
'@
$olds += @'
Math.max(0, x.rate / 2600))
'@
$news += @'
Math.max(0, x.rate / 3800))
'@
$olds += @'
            // the rain's fall distance, wrapped at 3500 px (the shader's three layers fall 1, 0.8 and 0.6 of it)
            x.rain = ((x.rain || 0) + (380 + (isNum(sp) ? Math.max(0, sp) : 0) * 1.1) * (1 + x.surge * 0.9) * dt) % 3500;
'@
$news += @'
            // the intake fan's angle: it idles slowly and spins up the faster the revs climb; with the engine off (under about 250 rpm) it stops and no air moves
            const afc = isNum(rpm) ? Math.min(1, Math.max(0, (rpm - 250) / 400)) : 0;
            x.fan = ((x.fan || 0) + (2.2 + 37 * x.surge) * afc * afc * (3 - 2 * afc) * dt) % 6.2831853;
'@
$olds += @'
            if (gNow !== null && isNum(x.gPrev) && gNow > x.gPrev) x.brkT = now;
'@
$news += @'
            if (gNow !== null && isNum(x.gPrev) && gNow > x.gPrev) {
                x.brkT = now;
                // how hard this upshift was: mostly how fast the revs were climbing, a little how high they were (the shake and the air jet scale with it)
                x.shk = Math.min(1, Math.max(0, 0.8 * x.surge + 0.2 * Math.min(1, Math.max(0, (isNum(rpm) ? rpm : 0) / 7000))));
            }
'@
$olds += @'
            x.c.uniform(x.ref, 'u_anim', [Math.round(x.rain * 8) / 8, Math.round(x.clock * 20) / 20, Math.round(x.surge * 50) / 50, brk]);
'@
$news += @'
            x.c.uniform(x.ref, 'u_anim', [Math.round(x.fan * 100) / 100, Math.round(x.clock * 20) / 20, Math.round(x.surge * 50) / 50, brk]);
            x.c.uniform(x.ref, 'u_aux', [Math.round((x.shk || 0) * 50) / 50, 0, 0, 0]);
'@
# here-strings take this file's line endings; match against LF text
$olds = @($olds | ForEach-Object { $_.Replace("`r`n", "`n") })
$news = @($news | ForEach-Object { $_.Replace("`r`n", "`n") })
for ($i = 0; $i -lt $olds.Count; $i++) {
    $n = ([regex]::Matches($t, [regex]::Escape($olds[$i]))).Count
    if ($n -ne 1) { "NOT patched: edit $($i + 1) found $n matches (already patched?). Nothing was changed."; return }
}
Copy-Item $p "$p.airglass.bak" -Force
for ($i = 0; $i -lt $olds.Count; $i++) { $t = $t.Replace($olds[$i], $news[$i]) }
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, $u8)
"patched shared\hud.js (backup: hud.js.airglass.bak)"
# the theme's label in the picker
$m = '.\apps\cluster_themes\main.js'
if (Test-Path $m) { $mt = [IO.File]::ReadAllText((Resolve-Path $m).Path, $u8); if ($mt.Contains("rainglass: 'rain + water'")) { [IO.File]::WriteAllText((Resolve-Path $m).Path, $mt.Replace("rainglass: 'rain + water'", "rainglass: 'air + glass'"), $u8); "main.js label updated" } }

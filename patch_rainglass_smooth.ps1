# Smooths Rainglass's rpm and speed (the water glides instead of stepping). Needs patch_rainglass.ps1 done first.
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$t = [IO.File]::ReadAllText($p, $u8)
$crlf = $t.Contains("`r`n")
$t = $t.Replace("`r`n", "`n")
$anchor = @'
            const vals = [
                q(isNum(sp) ? scaleFrac(us ? sp * 0.621371 : sp, SPEED_SCALE[us ? 'us' : 'metric']) : 0),
                q(isNum(rpm) ? rpm / (w.rpmMax || 8000) : 0),
                q(isNum(fuel) ? fuel : 0),
                q(isNum(oil) ? (oil - 50) / 100 : 0),
            ];
            const key = vals.join('|');
            if (force || key !== x.last) {
'@
$new = @'
            const tg = [
                isNum(sp) ? scaleFrac(us ? sp * 0.621371 : sp, SPEED_SCALE[us ? 'us' : 'metric']) : 0,
                isNum(rpm) ? rpm / (w.rpmMax || 8000) : 0,
                isNum(fuel) ? fuel : 0,
                isNum(oil) ? (oil - 50) / 100 : 0,
            ];
            // glide to the new values (about 0.1 s) so the water and the bar move smoothly between data updates
            const kk = x.sm ? 1 - Math.exp(-dt / 0.1) : 1;
            x.sm = x.sm ? x.sm.map((v, i) => v + (tg[i] - v) * (i < 2 ? kk : 1)) : tg.slice();
            const qf = (v) => Math.round(Math.min(1, Math.max(0, v)) * 2000) / 2000;
            const vals = x.sm.map(qf);
            const key = vals.join('|');
            if (force || key !== x.last) {
'@
$anchor = $anchor.Replace("`r`n", "`n").TrimEnd()
$new = $new.Replace("`r`n", "`n").TrimEnd()
$count = ([regex]::Matches($t, [regex]::Escape($anchor))).Count
if ($t.Contains('x.sm = x.sm') -or $count -ne 1) { "NOT patched: already done=$($t.Contains('x.sm = x.sm')), anchor count=$count"; return }
Copy-Item $p "$p.smooth.bak" -Force
$t = $t.Replace($anchor, $new)
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, $u8)
"patched"

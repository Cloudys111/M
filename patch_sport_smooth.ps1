# Smooths the Sport theme: speed and revs glide to each new reading instead of jumping.
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_sport_smooth.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$raw = [IO.File]::ReadAllText($p, $u8)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
$old = "            const vals = [`n                q(isNum(sp) ? scaleFrac(us ? sp * 0.621371 : sp, SPEED_SCALE[us ? 'us' : 'metric']) : 0),`n                q(isNum(rpm) ? rpm / (w.rpmMax || 8000) : 0),`n"
$new = "            // glide the speed and revs to each new reading (about 0.06 s) so the bands move smoothly between data updates`n" +
       "            const gT = Date.now(), gdt = x.gT ? Math.min(0.25, (gT - x.gT) / 1000) : 0;`n" +
       "            x.gT = gT;`n" +
       "            const gk = x.gS ? 1 - Math.exp(-gdt / 0.06) : 1;`n" +
       "            x.gS = x.gS || [0, 0];`n" +
       "            const gl = (i, v) => (x.gS[i] += (v - x.gS[i]) * gk);`n" +
       "            const vals = [`n" +
       "                q(gl(0, isNum(sp) ? scaleFrac(us ? sp * 0.621371 : sp, SPEED_SCALE[us ? 'us' : 'metric']) : 0)),`n" +
       "                q(gl(1, isNum(rpm) ? rpm / (w.rpmMax || 8000) : 0)),`n"
$n = ([regex]::Matches($t, [regex]::Escape($old))).Count
if ($n -ne 1) { "NOT patched: expected 1 match, found $n (already patched?)"; return }
Copy-Item $p "$p.smooth.bak" -Force
$t = $t.Replace($old, $new)
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, $u8)
"patched: Sport speed and revs glide smoothly"

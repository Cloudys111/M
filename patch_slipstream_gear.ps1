# Slipstream gear ring: sends the current gear to the shader so each gear lights one of the 8 bars.
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_slipstream_gear.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$raw = [IO.File]::ReadAllText($p, $u8)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
$a2 = "Math.round((x.prevShk || 0) * 50) / 50, 0]);"
$b2 = "Math.round((x.prevShk || 0) * 50) / 50, isNum(x.gPrev) ? x.gPrev : 0]);"
$n2 = ([regex]::Matches($t, [regex]::Escape($a2))).Count
if ($n2 -ne 1) { "NOT patched: found $n2 matches (already patched, or u_aux was changed). Nothing was changed."; return }
Copy-Item $p "$p.gear.bak" -Force
$t = $t.Replace($a2, $b2)
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, $u8)
"patched: gear sent to the shader"

# Airglass smoothness: redraws the theme about 15 times a second so the car can finish every frame.
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_slipstream_rate.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$raw = [IO.File]::ReadAllText($p, $u8)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
$a2 = "if (x.w.type === 'rglass') this._update(x, nw, false); }); }), 40);"
$b2 = "if (x.w.type === 'rglass') this._update(x, nw, false); }); }), 66);"
$n2 = ([regex]::Matches($t, [regex]::Escape($a2))).Count
if ($n2 -ne 1) { "NOT patched: found $n2 matches (already patched, or the redraw rate was changed). Nothing was changed."; return }
Copy-Item $p "$p.rate.bak" -Force
$t = $t.Replace($a2, $b2)
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, $u8)
"patched: redraw every 66 ms (was 40)"

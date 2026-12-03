# Airglass smoothness: redraws the theme 25 times a second instead of 12, and moves the animation clock in 5 ms steps.
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_airglass_smooth.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$raw = [IO.File]::ReadAllText($p, $u8)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
$a1 = "Math.round(x.clock * 20) / 20"
$b1 = "Math.round(x.clock * 200) / 200"
$a2 = "if (x.w.type === 'rglass') this._update(x, nw, false); }); }), 80);"
$b2 = "if (x.w.type === 'rglass') this._update(x, nw, false); }); }), 40);"
$n1 = ([regex]::Matches($t, [regex]::Escape($a1))).Count
$n2 = ([regex]::Matches($t, [regex]::Escape($a2))).Count
if ($n1 -ne 1 -or $n2 -ne 1) { "NOT patched: found $n1 and $n2 matches (already patched, or the redraw rate was changed). Nothing was changed."; return }
Copy-Item $p "$p.smooth2.bak" -Force
$t = $t.Replace($a1, $b1).Replace($a2, $b2)
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, $u8)
"patched: redraw every 40 ms (was 80)"

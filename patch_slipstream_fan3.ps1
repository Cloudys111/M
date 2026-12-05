# Slipstream fan, third pass: spins up much faster on hard acceleration (works whatever fan patch was run before).
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_slipstream_fan3.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$raw = [IO.File]::ReadAllText($p, $u8)
$re = '\(\d+(\.\d+)? \+ \d+(\.\d+)? \* x\.surge\) \* afc'
$n = ([regex]::Matches($raw, $re)).Count
if ($n -ne 1) { "NOT patched: expected 1 match, found $n. Nothing was changed. Send me the output of: Select-String -Path .\shared\hud.js -Pattern 'x.fan' -Context 0,1"; return }
Copy-Item $p "$p.fan3.bak" -Force
[IO.File]::WriteAllText($p, [regex]::Replace($raw, $re, '(2.2 + 38 * Math.pow(x.surge, 0.8)) * afc'), $u8)
"patched: fan idles at 2 rad/s and reaches about 40 rad/s on a hard pull"

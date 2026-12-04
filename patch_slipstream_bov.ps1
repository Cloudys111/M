# Slipstream blow-off: the air and smoke size follow the rpm at the upshift (6000 rpm = full size).
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_slipstream_bov.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$raw = [IO.File]::ReadAllText($p, $u8)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
$pairs = @(
  @("x.rpmPrev = isNum(rpm) ? rpm : null;", "x.rpmPrev = isNum(rpm) ? rpm : null;`n            x.rpmPk = isNum(rpm) ? Math.max(rpm, (x.rpmPk || 0) - 3000 * dt) : 0;"),
  @("x.shk = Math.min(1, Math.max(0, 0.8 * x.surge + 0.2 * Math.min(1, Math.max(0, (isNum(rpm) ? rpm : 0) / 7000))));", "x.shk = Math.min(1, Math.max(0, 0.2 * x.surge + 0.8 * Math.min(1, Math.max(0, (x.rpmPk || 0) / 6000))));")
)
foreach ($pr in $pairs) {
  $n = ([regex]::Matches($t, [regex]::Escape($pr[0]))).Count
  if ($n -ne 1) { "NOT patched: found $n matches for: $($pr[0]). Nothing was changed."; return }
}
Copy-Item $p "$p.bov.bak" -Force
foreach ($pr in $pairs) { $t = $t.Replace($pr[0], $pr[1]) }
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, $u8)
"patched: air and smoke now scale with the rpm at the upshift (6000 = max)"

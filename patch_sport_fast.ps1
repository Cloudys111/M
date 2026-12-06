# Sport fast patch: static road (no animation) and the speed band updates at once. Run from the M folder, after patch_sport_perf.ps1.
$ErrorActionPreference = 'Stop'
$hudPath = '.\shared\hud.js'
$raw = [IO.File]::ReadAllText($hudPath)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
if ($t.Contains('Sport fast:')) { Write-Host 'hud.js already patched'; exit 0 }
if (-not $t.Contains('Sport perf:')) { throw 'run patch_sport_perf.ps1 first' }
Copy-Item $hudPath ($hudPath + '.sportfast.bak') -Force

$oldRoad = "put('road', 'u_road', [w.road[0], w.road[1], Math.round(x.roadPhase * 32) / 32 % 1, 1], 125);"
$newRoad = "put('road', 'u_road', [w.road[0], w.road[1], 0, 1]); // Sport fast: the road stands still, so it is sent once and never redraws the layer"
if ($t.Split([string[]]@($oldRoad), [StringSplitOptions]::None).Count -ne 2) { throw 'road line not found exactly once' }
$t = $t.Replace($oldRoad, $newRoad)

$oldSp = ": 0, 200)], 125);"
$newSp = ": 0, 200)]); // Sport fast: no time limit on the speed band"
if ($t.Split([string[]]@($oldSp), [StringSplitOptions]::None).Count -ne 2) { throw 'speed line not found exactly once' }
$t = $t.Replace($oldSp, $newSp)

if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($hudPath, $t, (New-Object Text.UTF8Encoding($false)))
Write-Host 'hud.js patched: backup is hud.js.sportfast.bak'

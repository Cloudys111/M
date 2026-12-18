# Settings rows: puts "Show an update counter (fps)" and "Keep the cluster drawing" on the app's Settings tab (apps\cluster_themes\main.js). The two earlier patches reported main.js "already patched" without changing it. Run from the M folder.
$ErrorActionPreference = 'Stop'
$p = '.\apps\cluster_themes\main.js'
if (-not (Test-Path $p)) { throw 'apps\cluster_themes\main.js not found: run this from the M folder' }
$raw = [IO.File]::ReadAllText($p)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
$a = "'showBoost'"
if ($t.Split([string[]]@($a), [StringSplitOptions]::None).Count -ne 2) { throw "main.js: 'showBoost' not found exactly once in the settings list" }
$new = $t
if (-not $new.Contains("'showFps'")) { $new = $new.Replace("'showBoost',", "'showBoost', 'showFps',") }
if (-not $new.Contains("'keepAwake'")) { $new = $new.Replace("'showFps',", "'showFps', 'keepAwake',") }
if ($new -eq $t) { Write-Host 'main.js already has both rows'; exit }
Copy-Item $p ($p + '.main.bak') -Force
if ($crlf) { $new = $new.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $new, (New-Object Text.UTF8Encoding($false)))
Write-Host 'main.js patched (backup main.js.main.bak). Restart the app, then open Settings.'

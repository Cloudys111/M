# Removes the "Holiday editions" setting. With no such setting the app never draws the holiday light string or the
# holiday colours (every holiday code path checks that the setting exists first).
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_remove_holidays.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
$pa = (Resolve-Path '.\apps\cluster_themes\app.json').Path
$pm = (Resolve-Path '.\apps\cluster_themes\main.js').Path
$ja = [IO.File]::ReadAllText($pa, $u8)
$jm = [IO.File]::ReadAllText($pm, $u8)
$reA = [regex]'\s*\{\s*"key":\s*"holiday"[^{}]*\}\s*,'
$reM = [regex]"'holiday',\s*"
$nA = $reA.Matches($ja).Count
$nM = $reM.Matches($jm).Count
if ($nA -eq 0 -and $nM -eq 0) { "already removed. Nothing was changed."; return }
if ($nA -ne 1 -or $nM -ne 1) { "NOT patched: found $nA in app.json and $nM in main.js (expected 1 and 1). Nothing was changed."; return }
Copy-Item $pa "$pa.holiday.bak" -Force
Copy-Item $pm "$pm.holiday.bak" -Force
[IO.File]::WriteAllText($pa, $reA.Replace($ja, '', 1), $u8)
[IO.File]::WriteAllText($pm, $reM.Replace($jm, '', 1), $u8)
"patched: holiday editions and their setting are gone (restart the app on the cluster)"

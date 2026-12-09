# Sport smooth patch: the upshift sparkle wave down the band is sent in 1/17 steps (was 1/8). Run from the M folder, after patch_sport_shake.ps1.
$ErrorActionPreference = 'Stop'
if (-not (Select-String -Path '.\shared\hud.js' -Pattern 'Sport shake:' -Quiet)) { throw 'run patch_sport_shake.ps1 first' }
function Patch($path, $marker, $suffix, $edits) {
    $raw = [IO.File]::ReadAllText($path)
    $crlf = $raw.Contains("`r`n")
    $t = $raw.Replace("`r`n", "`n")
    if ($t.Contains($marker)) { Write-Host ($path + ' already patched'); return }
    foreach ($e in $edits) {
        $old = $e[0].Replace("`r`n", "`n"); $new = $e[1].Replace("`r`n", "`n")
        if ($t.Split([string[]]@($old), [StringSplitOptions]::None).Count -ne 2) { throw ($path + ': ' + $e[2] + ' not found exactly once') }
        $t = $t.Replace($old, $new)
    }
    Copy-Item $path ($path + $suffix) -Force
    if ($crlf) { $t = $t.Replace("`n", "`r`n") }
    [IO.File]::WriteAllText($path, $t, (New-Object Text.UTF8Encoding($false)))
    Write-Host ($path + ' patched, backup ' + $path + $suffix)
}
$List = New-Object System.Collections.ArrayList
$o = @'
            put('spark', 'u_spark', [spv]);

'@
$n = @'
            // Sport smooth: the split layers get the sparkle in 1/17 steps (it was 1/8, so the wave down the band moved 8 times a second); each send only redraws a small rectangle
            const spf = w.type === 'sband' && x.sparkT ? Math.round(Math.max(0, 1 - (Date.now() - x.sparkT) / 1000) * 17) / 17 : spv;
            put('spark', 'u_spark', [spf]);

'@
[void]$List.Add(@($o, $n, 'spark steps'))
Patch '.\shared\hud.js' 'Sport smooth:' '.smooth2.bak' $List
Write-Host 'Done. Restart the app on the car.'

# Apex smooth needles. Run from the M folder, after patch_apex_perf.ps1 (and patch_smooth.ps1 if you ran it).
# The rpm needle used to jump in 100 rpm steps at most 8 (or 16) times a second. Now it glides: a 55 ms follower, 25 rpm steps, one move per tick.
$ErrorActionPreference = 'Stop'
$hudPath = '.\shared\hud.js'
$raw = [IO.File]::ReadAllText($hudPath)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
if ($t.Contains('Apex smooth:')) { Write-Host 'hud.js already patched'; exit 0 }
if (-not $t.Contains('Alpina (v10)')) { throw 'run patch_apex_perf.ps1 first' }
function Rep($old, $new, $what) {
    if ($script:t.Split([string[]]@($old), [StringSplitOptions]::None).Count -ne 2) { throw "$what not found exactly once" }
    $script:t = $script:t.Replace($old, $new)
}
Copy-Item $hudPath ($hudPath + '.apexsmooth.bak') -Force
Rep "rv = isNum(rpm) ? Math.round(rpm / 100) * 100 : 0;" "rv = isNum(rpm) ? Math.round((x.rN = isNum(x.rN) ? x.rN + (rpm - x.rN) * (1 - Math.exp(-Math.min(200, now - (x.rT || now)) / 55)) : rpm) / 25) * 25 : 0; // Apex smooth: the needle glides" 'rpm step'
Rep "const key = kv + '|' + rv + '|' + (us ? 1 : 0);" "x.rT = now;`n            const key = kv + '|' + rv + '|' + (us ? 1 : 0);" 'key line'
if ($t.Contains("now - (x.npT || 0) < 120) return;")) { $t = $t.Replace("now - (x.npT || 0) < 120) return;", "now - (x.npT || 0) < 38) return;") }
elseif ($t.Contains("now - (x.npT || 0) < 60) return;")) { $t = $t.Replace("now - (x.npT || 0) < 60) return;", "now - (x.npT || 0) < 38) return;") }
else { throw 'needle time limit not found' }
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($hudPath, $t, (New-Object Text.UTF8Encoding($false)))
Write-Host 'hud.js patched: backup is hud.js.apexsmooth.bak'

# Sport shift patch. Run from the M folder, after patch_sport_perf.ps1.
#  1. The rpm band follows the engine itself (a 35 ms rise, 20 ms fall), not the 120 ms text filter, so it drops at once on upshifts and downshifts.
#  2. The upshift sparkle sends 8 steps a second, not 20: every send redraws the whole layer, and the 20 extra redraws landed exactly while the rpm band was falling.
$ErrorActionPreference = 'Stop'
$hudPath = '.\shared\hud.js'
$raw = [IO.File]::ReadAllText($hudPath)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
if ($t.Contains('Sport shift:')) { Write-Host 'hud.js already patched'; exit 0 }
if (-not $t.Contains('Sport perf:')) { throw 'run patch_sport_perf.ps1 first' }
function Rep($old, $new, $what) {
    if ($script:t.Split([string[]]@($old), [StringSplitOptions]::None).Count -ne 2) { throw "$what not found exactly once" }
    $script:t = $script:t.Replace($old, $new)
}
Copy-Item $hudPath ($hudPath + '.sportshift.bak') -Force
Rep "put('rpm', 'u_rpm', [qs(isNum(rpm) ? rpm / (w.rpmMax || 8000) : 0, 500)]);" "// Sport shift: the band follows the engine itself (rise 35 ms, fall 20 ms), not the 120 ms text filter
            const rt = this._testRpm(now), rr = isNum(rt) ? rt : this.car.data().rpm;
            if (isNum(rr)) {
                const rd = Math.min(200, now - (x.rFt || now)), tc = isNum(x.rF) && rr < x.rF ? 20 : 35;
                x.rF = isNum(x.rF) ? x.rF + (rr - x.rF) * (1 - Math.exp(-rd / tc)) : rr;
            } else x.rF = null;
            x.rFt = now;
            put('rpm', 'u_rpm', [qs(isNum(x.rF) ? x.rF / (w.rpmMax || 8000) : 0, 500)]);" 'rpm line'
Rep "Math.round(Math.max(0, 1 - (Date.now() - x.sparkT) / 1000) * 20) / 20" "Math.round(Math.max(0, 1 - (Date.now() - x.sparkT) / 1000) * 8) / 8" 'spark steps'
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($hudPath, $t, (New-Object Text.UTF8Encoding($false)))
Write-Host 'hud.js patched: backup is hud.js.sportshift.bak. Restart the app on the car.'

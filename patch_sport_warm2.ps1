# Sport warm-up 2: the rpm band warm-up now runs at any speed and rpm (not only above 55 % of the redline) while "Keep the cluster drawing" is on. Needs patch_sport_warm.ps1 applied first. Run from the M folder.
$ErrorActionPreference = 'Stop'
$p = '.\shared\hud.js'
$raw = [IO.File]::ReadAllText($p)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
if ($t.Contains('Sport warm-up 2:')) { Write-Host 'hud.js already patched'; exit }
if (-not $t.Contains('Sport warm-up:')) { throw 'apply patch_sport_warm.ps1 first' }
$o = @'
            // Sport warm-up: with "Keep the cluster drawing" on, the rpm band is redrawn every tick once the revs are past 55 % of the redline, so the GPU is already working at its higher clock when an upshift flash starts
            if (sideR && isNum(x.rF) && this.widgets.has('keep') && x.rF >= 0.55 * (this.setting('redline') || 7000) && now - (x.warmT || 0) >= 40) {
'@
$n = @'
            // Sport warm-up 2: with "Keep the cluster drawing" on, the rpm band is redrawn every 40 ms at any speed and any rpm, so the GPU is already working at a higher clock when an upshift flash starts
            if (sideR && isNum(x.rF) && this.widgets.has('keep') && now - (x.warmT || 0) >= 40) {
'@
if ($t.Split([string[]]@($o), [StringSplitOptions]::None).Count -ne 2) { throw 'hud.js: the warm-up lines were not found exactly once' }
$t = $t.Replace($o, $n)
Copy-Item $p ($p + '.warm2.bak') -Force
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, (New-Object Text.UTF8Encoding($false)))
Write-Host 'hud.js patched (backup hud.js.warm2.bak). Restart the app on the car.'

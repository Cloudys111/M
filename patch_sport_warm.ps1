# Sport warm-up: with "Keep the cluster drawing" on, the rpm band is redrawn every 40 ms once the revs are past 55 % of the redline (the redraw the upshift flash needs), so the GPU is already at a working clock when a shift happens. Needs the keep-awake patch applied. Run from the M folder.
$ErrorActionPreference = 'Stop'
$p = '.\shared\hud.js'
$raw = [IO.File]::ReadAllText($p)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
if ($t.Contains('Sport warm-up:')) { Write-Host 'hud.js already patched'; exit }
$o = @'
            if (sideR) put('rpm', 'u_rpm', [qs(
'@
$n = @'
            // Sport warm-up: with "Keep the cluster drawing" on, the rpm band is redrawn every tick once the revs are past 55 % of the redline, so the GPU is already working at its higher clock when an upshift flash starts
            if (sideR && isNum(x.rF) && this.widgets.has('keep') && x.rF >= 0.55 * (this.setting('redline') || 7000) && now - (x.warmT || 0) >= 40) {
                const wv = qs(x.rF / (w.rpmMax || 8000), 500), so = sent.rpm;
                if (so && so.key === String([wv])) { x.warmT = now; x.c.uniform(x.ref, 'u_rpm', [wv]); }
            }
            if (sideR) put('rpm', 'u_rpm', [qs(
'@
if ($t.Split([string[]]@($o), [StringSplitOptions]::None).Count -ne 2) { throw 'hud.js: the rpm line was not found exactly once' }
$t = $t.Replace($o, $n)
Copy-Item $p ($p + '.warm.bak') -Force
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, (New-Object Text.UTF8Encoding($false)))
Write-Host 'hud.js patched (backup hud.js.warm.bak). Restart the app on the car.'

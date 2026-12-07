# Smooth patch for all themes. Run from the M folder.
#  1. The update tick no longer drifts: it keeps to an exact 40 ms schedule (it was running at 19-22 a second, not 25).
#  2. The rpm filter is 45 ms instead of 120 ms, so the rpm bands and the shift lights follow the engine sooner on shifts.
#  3. Apex: the two needles may move 16 times a second instead of 8 (only if the Apex perf patch is in).
$ErrorActionPreference = 'Stop'
$hudPath = '.\shared\hud.js'
if (-not (Test-Path $hudPath)) { throw 'shared\hud.js not found: run this from the M folder' }
$raw = [IO.File]::ReadAllText($hudPath)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
if ($t.Contains('Smooth patch:')) { Write-Host 'hud.js already patched'; exit 0 }
function Rep($old, $new, $what) {
    if ($script:t.Split([string[]]@($old), [StringSplitOptions]::None).Count -ne 2) { throw "$what not found exactly once" }
    $script:t = $script:t.Replace($old, $new)
}
Copy-Item $hudPath ($hudPath + '.smooth.bak') -Force

Rep "this.tickTimer = setInterval(() => this._guard('tick', () => this._tick()), TICK_MS);" "{   // Smooth patch: a drift-free tick (setInterval slid to 46-50 ms; this keeps an exact TICK_MS schedule and skips ahead if it falls far behind)
            let nextAt = Date.now() + TICK_MS;
            const run = () => {
                this._guard('tick', () => this._tick());
                const n = Date.now();
                nextAt += TICK_MS;
                if (nextAt < n - TICK_MS) nextAt = n;
                this.tickTimer = setTimeout(run, Math.max(1, nextAt - n));
            };
            this.tickTimer = setTimeout(run, TICK_MS);
        }" 'tick timer'
Rep "(1 - Math.exp(-dt / 120))" "(1 - Math.exp(-dt / 45))" 'rpm filter'
if ($t.Contains("now - (x.npT || 0) < 120) return;")) { $t = $t.Replace("now - (x.npT || 0) < 120) return;", "now - (x.npT || 0) < 60) return;"); Write-Host 'Apex needles: 16 a second' }

if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($hudPath, $t, (New-Object Text.UTF8Encoding($false)))
Write-Host 'hud.js patched: backup is hud.js.smooth.bak. Restart the app on the car.'

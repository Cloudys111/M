# Apex performance patch (v10; needs the Apex v8 patch): no layers are moved for the shake (the shader does it), far fewer messages. Run from the M folder.
$ErrorActionPreference = 'Stop'
$hudPath = '.\shared\hud.js'
$raw = [IO.File]::ReadAllText($hudPath)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
if ($t.Contains('Alpina (v10)')) { Write-Host 'hud.js already patched'; exit 0 }
$e = "        } else if (w.type === 'mview') {`n            const us = this.setting('units')"
$s = $null
foreach ($cand in @("        } else if (w.type === 'aview') {`n            // Alpina (v9)", "        } else if (w.type === 'aview') {`n            const A = x.av")) {
    if ($t.Split([string[]]@($cand), [StringSplitOptions]::None).Count -eq 2) { $s = $cand; break }
}
if (-not $s) { throw 'the Apex update block is not there: run patch_alpina.ps1 first' }
if ($t.Split([string[]]@($e), [StringSplitOptions]::None).Count -ne 2) { throw 'mview anchor not found exactly once' }
Copy-Item $hudPath ($hudPath + '.apexperf.bak') -Force
$new = @'
        } else if (w.type === 'aview') {
            // Alpina (v10): the shake, the flash and the animation are all in the shader (u_sh); nothing moves layers, and little is sent
            const A = x.av, us = this.setting('units') === 'us';
            const sp = this._raw('speed'), rpm = this._raw('rpm');
            {
                const dg = this.car.data();
                const gNow = dg && isNum(dg.gear) && dg.gear > 0 && ['R', 'P', 'N'].indexOf(dg.stage) < 0 ? dg.gear : null;
                const ds = x.shT ? Math.min(0.25, (now - x.shT) / 1000) : 0;
                x.shT = now;
                // the revs' recent peak (it falls 4000 rpm/s), because by the time the gear changes the revs are already dropping
                x.rpmPk = Math.max(isNum(rpm) ? rpm : 0, (x.rpmPk || 0) - 4000 * ds);
                if (gNow !== null && isNum(x.gPrev) && gNow > x.gPrev && now - (x.shAt || 0) > 250) { x.shAt = now; x.shK = Math.min(1, Math.max(0, (x.rpmPk - 2000) / 5000)); }
                x.gPrev = gNow;
                const te = x.shAt ? (now - x.shAt) / 1000 : 99;
                const ut = te < 1 ? Math.round(te * 25) / 25 : -1, kk = Math.round((x.shK || 0) * 20) / 20;
                if (force || ut !== x.shU) { x.shU = ut; x.c.uniform(x.ref, 'u_sh', [ut, kk, 0, 0]); }
            }
            const kv = isNum(sp) ? Math.round(us ? sp * 0.621371 : sp) : 0, rv = isNum(rpm) ? Math.round(rpm / 100) * 100 : 0;
            const key = kv + '|' + rv + '|' + (us ? 1 : 0);
            if (!force && key === x.last) return;
            if (!force && now - (x.npT || 0) < 120) return;      // the two needles move at most 8 times a second
            x.npT = now; x.last = key;
            const steps = w.speedSteps[us ? 'us' : 'metric'];
            const sl = A.arcY(A.lerp(kv, steps, A.ys)), sr = A.arcY(A.lerp(rv / 1000, A.rv, A.ys));
            const pl = A.at(sl), pr = A.at(sr), mk = w.marks || {};
            x.c.uniform(x.ref, 'u_np', [pl[0], pl[1], pr[0], pr[1]]);
            if (force || x.mkU !== us) { x.mkU = us; x.c.uniform(x.ref, 'u_mk', [A.ys[0], A.ys[0] - A.ys[1], (us ? mk.us : mk.metric) || 3, mk.rpm || 4]); }
'@
$new = $new.Replace("`r`n", "`n") + "`n"
$i = $t.IndexOf($s, [StringComparison]::Ordinal)
$j = $t.IndexOf($e, $i, [StringComparison]::Ordinal)
$t = $t.Substring(0, $i) + $new + $t.Substring($j)
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($hudPath, $t, (New-Object Text.UTF8Encoding($false)))
Write-Host 'hud.js patched: backup is hud.js.apexperf.bak'

# Alpina theme patch (v8): installs or upgrades the aview widget in hud.js and layouts.js. Run from the M folder.
$ErrorActionPreference = 'Stop'
function Read-Lf($p) { [IO.File]::ReadAllText($p).Replace("`r`n", "`n") }
function Put($p, $t, $crlf) {
    if ($crlf) { $t = $t.Replace("`n", "`r`n") }
    [IO.File]::WriteAllText($p, $t, (New-Object Text.UTF8Encoding($false)))
}
function Swap($t, $start, $anchor, $new) {
    $a = $anchor.Replace("`r`n", "`n")
    if ($t.Split([string[]]@($a), [StringSplitOptions]::None).Count -ne 2) { throw "anchor not found exactly once: $($a.Substring(0, 60))" }
    $i = $t.IndexOf($start, [StringComparison]::Ordinal)
    if ($i -ge 0) {
        $j = $t.IndexOf($a, $i, [StringComparison]::Ordinal)
        if ($j -lt 0) { throw 'old aview block not closed' }
        return $t.Substring(0, $i) + $new + $t.Substring($j)
    }
    $j = $t.IndexOf($a, [StringComparison]::Ordinal)
    return $t.Substring(0, $j) + $new + $t.Substring($j)
}
$hudPath = '.\shared\hud.js'
$raw = [IO.File]::ReadAllText($hudPath)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
if ($t.Contains('Alpina (v8)')) { Write-Host 'hud.js already has v8' } else {
$m1 = @'
        } else if (w.type === 'mdash') {
            const ty = w.tyres
'@
$m2 = @'
        } else if (w.type === 'mview') {
            const us = this.setting('units')
'@
$s1 = @'
        } else if (w.type === 'aview') {
            // Alpina
'@
$s2 = @'
        } else if (w.type === 'aview') {
            const A = x.av
'@
$init = @'
        } else if (w.type === 'aview') {
            // Alpina (v8): the line, the navy field and the panel (target px, left frame) as flat vec2 lists, padded to 8
            const pad = (a) => { const o = []; for (let i = 0; i < 8; i++) { const g = a[Math.min(i, a.length - 1)] || [0, 0]; o.push(g[0] - w.x, g[1] - w.y); } return o; };
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_path', pad(w.path), { type: 'vec2' });
            c.uniform(ref, 'u_navy', pad(w.navy), { type: 'vec2' });
            c.uniform(ref, 'u_pan', pad(w.panelIn), { type: 'vec2' });
            c.uniform(ref, 'u_hole', this._hole(w));
            const P = w.path.map((g) => [g[0] - w.x, g[1] - w.y]), cum = [0];
            for (let i = 0; i < P.length - 1; i++) cum.push(cum[i] + Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]));
            const ys = w.labelsL.map((g) => g[1] - w.y);   // the numbers' heights: values sit between them, level
            const lerp = (v, xs, ya) => {
                if (!(v > xs[0])) return ya[0];
                for (let i = 0; i < xs.length - 1; i++) if (v <= xs[i + 1]) return ya[i] + (ya[i + 1] - ya[i]) * (v - xs[i]) / (xs[i + 1] - xs[i]);
                return ya[ya.length - 1];
            };
            const arcY = (y) => {
                for (let i = 0; i < P.length - 1; i++) if ((P[i][1] - y) * (P[i + 1][1] - y) <= 0 && P[i][1] !== P[i + 1][1]) return cum[i] + (y - P[i][1]) / (P[i + 1][1] - P[i][1]) * (cum[i + 1] - cum[i]);
                return y > P[0][1] ? 0 : cum[cum.length - 1];
            };
            const at = (s) => {
                s = Math.max(0, Math.min(cum[cum.length - 1], s));
                for (let i = 0; i < P.length - 1; i++) if (s <= cum[i + 1] + 1e-6) { const t = (s - cum[i]) / (cum[i + 1] - cum[i]); return [P[i][0] + (P[i + 1][0] - P[i][0]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t]; }
                return P[P.length - 1];
            };
            const rv = [0, 1, 2, 3, 4, 5, 6, 7];
            x.av = { lerp, arcY, at, ys, rv, red: arcY(lerp((isNum(w.redRpm) ? w.redRpm : 6500) / 1000, rv, ys)) };
            c.uniform(ref, 'u_mk', [ys[0], ys[0] - ys[1], 3, 4]);
            c.uniform(ref, 'u_sh', [-1, 0, 0, 0]);
'@
$upd = @'
        } else if (w.type === 'aview') {
            const A = x.av, us = this.setting('units') === 'us';
            const sp = this._raw('speed'), rpm = this._raw('rpm');
            const kv = isNum(sp) ? Math.round(us ? sp * 0.621371 : sp) : 0, rv = isNum(rpm) ? Math.round(rpm / 25) * 25 : 0;
            // the whole screen shakes for one second on each upshift, much harder the higher the revs were when you shifted (hardly at all low down); SHAKE_PX is the hardest it gets
            {
                const SHAKE_PX = 12, dg = this.car.data();
                const gNow = dg && isNum(dg.gear) && dg.gear > 0 && ['R', 'P', 'N'].indexOf(dg.stage) < 0 ? dg.gear : null;
                const ds = x.shT ? Math.min(0.25, (now - x.shT) / 1000) : 0;
                x.shT = now;
                // the revs' recent peak (it falls 4000 rpm/s), because by the time the gear changes the revs are already dropping
                x.rpmPk = Math.max(isNum(rpm) ? rpm : 0, (x.rpmPk || 0) - 4000 * ds);
                if (gNow !== null && isNum(x.gPrev) && gNow > x.gPrev && now - (x.shAt || 0) > 250) { x.shAt = now; x.shK = Math.min(1, Math.max(0, (x.rpmPk - 3000) / 4000)); }
                x.gPrev = gNow;
                const te = x.shAt ? (now - x.shAt) / 1000 : 99, kk = x.shK || 0;
                const am = te < 1 ? Math.pow(1 - te, 1.5) * SHAKE_PX * Math.pow(kk, 1.6) : 0;   // one second, dying away; hardly anything for a low-rev shift
                const ut = te < 1 ? Math.round(te * 50) / 50 : -1;
                if (ut !== x.shU) { x.shU = ut; x.c.uniform(x.ref, 'u_sh', [ut, kk, 0, 0]); }
                const ox = am > 0.4 ? Math.round((Math.random() * 2 - 1) * am) : 0, oy = am > 0.4 ? Math.round((Math.random() * 2 - 1) * am * 0.8) : 0;
                if (ox !== (x.shx || 0) || oy !== (x.shy || 0)) {
                    x.shx = ox; x.shy = oy;
                    const of = this._offset();
                    this.placed.forEach((l) => l.c.set(l.ref, { x: l.x + of.x + ox, y: l.y + of.y + oy }));
                }
            }
            const key = kv + '|' + rv + '|' + (us ? 1 : 0);
            if (!force && key === x.last) return;
            x.last = key;
            const steps = w.speedSteps[us ? 'us' : 'metric'];
            const sl = A.arcY(A.lerp(kv, steps, A.ys)), sr = A.arcY(A.lerp(rv / 1000, A.rv, A.ys));
            const pl = A.at(sl), pr = A.at(sr), mk = w.marks || {};
            x.c.uniform(x.ref, 'u_np', [pl[0], pl[1], pr[0], pr[1]]);
            x.c.uniform(x.ref, 'u_mk', [A.ys[0], A.ys[0] - A.ys[1], (us ? mk.us : mk.metric) || 3, mk.rpm || 4]);
'@
    $t = Swap $t $s1 $m1 ($init + "`n")
    $t = Swap $t $s2 $m2 ($upd + "`n")
    Copy-Item $hudPath "$hudPath.alpina2.bak" -Force
    Put $hudPath $t $crlf
    Write-Host 'patched hud.js'
}
$layPath = '.\shared\layouts.js'
$l = Read-Lf $layPath
$lc = ([IO.File]::ReadAllText($layPath)).Contains("`r`n")
$new = "    aview: ['path', 'navy', 'panelIn', 'labelsL', 'labelsR', 'speedSteps'],"
if ($l -match "(?m)^    aview: \[.*\],$") {
    $l2 = [regex]::Replace($l, "(?m)^    aview: \[.*\],$", $new)
} else {
    $a = "    vdash: ['tach', 'segs'],"
    if (([regex]::Matches($l, [regex]::Escape($a))).Count -ne 1) { throw 'layouts.js anchor not found once' }
    $l2 = $l.Replace($a, $a + "`n" + $new)
}
if ($l2 -ne $l) { Copy-Item $layPath "$layPath.alpina2.bak" -Force; Put $layPath $l2 $lc; Write-Host 'patched layouts.js' } else { Write-Host 'layouts.js already ok' }
Write-Host 'done'

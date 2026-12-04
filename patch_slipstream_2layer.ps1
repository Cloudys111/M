# Slipstream, two layers: the rev tube, fan and valve become a small see-through layer on top of one full-size layer that only redraws when something it shows changes.
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_slipstream_2layer.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$raw = [IO.File]::ReadAllText($p, $u8)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
$new = @'
const qf = (v) => Math.round(Math.min(1, Math.max(0, v)) * 2000) / 2000;
            const vals = x.sm.map(qf);
            const pbrk = x.prevT && now - x.prevT < 2000 ? Math.round((now - x.prevT) / 2000 * 100) / 100 : -1;
            const gNum = isNum(x.gPrev) ? x.gPrev : 0;
            const mode = w.mode || 0;
            const sendAnim = (fan, clk) => x.c.uniform(x.ref, 'u_anim', [fan, clk, Math.round(x.surge * 50) / 50, brk]);
            const sendAux = () => x.c.uniform(x.ref, 'u_aux', [Math.round((x.shk || 0) * 50) / 50, pbrk, Math.round((x.prevShk || 0) * 50) / 50, gNum]);
            if (mode === 7) {
                // the full-size layer under the rev tube (the speed bar, gear ring, side tubes, smoke): redrawn only when something it shows changes
                const act = brk >= 0 || pbrk >= 0;
                const key = vals[0] + '|' + vals[2] + '|' + vals[3] + '|' + gNum + '|' + (act ? brk + ',' + pbrk : 'idle') + '|' + (x.smAct ? 1 : 0);
                if (force || key !== x.last) {
                    x.last = key;
                    x.c.uniform(x.ref, 'u_speed', [vals[0]]);
                    x.c.uniform(x.ref, 'u_fuel', [vals[2]]);
                    x.c.uniform(x.ref, 'u_oil', [vals[3]]);
                    sendAnim(0, 0);
                    sendAux();
                    x.smAct = act;
                }
            } else {
                // the whole theme in one layer (0), or only the rev tube, fan and valve (2): redrawn on every tick
                const key = vals.join('|');
                if (force || key !== x.last) {
                    x.last = key;
                    x.c.uniform(x.ref, 'u_speed', [vals[0]]);
                    x.c.uniform(x.ref, 'u_rpm', [vals[1]]);
                    x.c.uniform(x.ref, 'u_fuel', [vals[2]]);
                    x.c.uniform(x.ref, 'u_oil', [vals[3]]);
                }
                sendAnim(Math.round(x.fan * 100) / 100, Math.round(x.clock * 20) / 20);
                sendAux();
            }
'@
$re = [regex]"(?s)const qf = \(v\) => Math\.round.*?(?=\n        \} else if \(w\.type === 'vdash'\) \{)"
$n1 = $re.Matches($t).Count
$a2 = "c.uniform(ref, 'u_aux', [0, 0, 0, 0]);"
$n2 = ([regex]::Matches($t, [regex]::Escape($a2))).Count
if ($n1 -ne 1 -or $n2 -ne 1) { "NOT patched: found $n1 and $n2 matches (hud.js differs from what this expects). Nothing was changed."; return }
Copy-Item $p "$p.2layer.bak" -Force
$m = $re.Match($t)
$t = $t.Substring(0, $m.Index) + $new + $t.Substring($m.Index + $m.Length)
if (-not $t.Contains("[w.mode || 0]")) {
    $b2 = $a2 + "`n            c.uniform(ref, 'u_org', [w.x, w.y]);`n            c.uniform(ref, 'u_mode', [w.mode || 0]);"
    $t = $t.Replace($a2, $b2)
}
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, $u8)
"patched: Slipstream now draws as two layers"

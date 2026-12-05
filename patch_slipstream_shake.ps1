# Slipstream: the casing picture shakes with the screen shake on an upshift (same jitter the shader uses, opposite way).
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_slipstream_shake.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$raw = [IO.File]::ReadAllText($p, $u8)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
if ($t.Contains("the picture layer (the casing PNG) shakes")) { "already patched. Nothing was changed."; return }
$rx = [regex]"(?m)^[ \t]*const brk = x\.brkT[^\n]*\n"
$ms = $rx.Matches($t)
if ($ms.Count -ne 1) { "NOT patched: found $($ms.Count) 'const brk' lines. Nothing was changed."; return }
$block = @'
            // the picture layer (the casing PNG) shakes with the shader's screen shake: the same jitter, the opposite way
            {
                const ar = this.widgets.get('art');
                if (ar && ar.c && !ar.sheet) {
                    const te = brk >= 0 ? brk * 2 : 99, kk2 = Math.round((x.shk || 0) * 50) / 50;
                    let dx = 0, dy = 0;
                    if (te < 1) { const sh = Math.max(0, 1 - te / (0.18 + 0.3 * kk2)) * (1 + 19 * Math.pow(kk2, 1.15)); dx = -Math.sin(te * 1130) * sh; dy = -Math.cos(te * 971) * sh; }
                    const ox = Math.round(dx), oy = Math.round(dy);
                    if (ox !== ar.shx || oy !== ar.shy) { ar.shx = ox; ar.shy = oy; const of = this._offset(); ar.c.set(ar.ref, { x: ar.w.x + of.x + ox, y: ar.w.y + of.y + oy }); }
                }
            }

'@
Copy-Item $p "$p.shake.bak" -Force
$t = $t.Insert($ms[0].Index + $ms[0].Length, $block.TrimEnd() + "`n")
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, $u8)
"patched: the casing shakes with the screen"

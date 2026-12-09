# Sport shake patch: the upshift shake moves the split layers instead of redrawing a full-screen layer. Run from the M folder, after patch_sport_fx.ps1,
# and after copying the new shared\shaders.js and apps\cluster_themes\hud\layouts\sport.json.
$ErrorActionPreference = 'Stop'
if (-not (Select-String -Path '.\shared\hud.js' -Pattern 'x.fxOn' -Quiet)) { throw 'run patch_sport_split.ps1 and patch_sport_fx.ps1 first' }
$sp = [IO.File]::ReadAllText('.\apps\cluster_themes\hud\layouts\sport.json')
if ($sp.Contains('"s_fx"')) { throw 'copy the new sport.json first (it still has s_fx)' }
if (-not (Select-String -Path '.\shared\shaders.js' -Pattern 'if \(false\) p \+=' -Quiet)) { throw 'copy the new shared\shaders.js first' }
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
            put('spark', 'u_spark', [spv]);
            // Sport shake: the same jitter the shader had (12 px at the shift, gone after 0.4 s), done by moving the four split layers, which costs no redraw
            if (w.type === 'sband' && w.side === 'L') {
                const sq = x.sparkT ? Math.round(Math.max(0, 1 - (Date.now() - x.sparkT) / 1000) * 25) / 25 : 0;
                const sk = Math.max(0, (sq - 0.6) * 2.5) * 12;
                const ox = sk > 0 ? Math.round(Math.sin(sq * 1130) * sk) : 0, oy = sk > 0 ? Math.round(Math.cos(sq * 971) * sk) : 0;
                if (ox !== x.shx || oy !== x.shy) {
                    x.shx = ox; x.shy = oy;
                    const of = this._offset();
                    for (const id of ['s_speed', 's_rpm', 's_art_top', 's_art_mid']) {
                        const t = this.widgets.get(id);
                        if (t && t.c && !t.sheet) t.c.set(t.ref, { x: t.w.x + of.x - ox, y: t.w.y + of.y - oy });
                    }
                }
            }

'@
[void]$List.Add(@($o, $n, 'shake'))
Patch '.\shared\hud.js' 'Sport shake:' '.shake.bak' $List
Write-Host 'Done. Restart the app on the car.'

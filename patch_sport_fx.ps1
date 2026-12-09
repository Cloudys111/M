# Sport fx patch: brings back the upshift screen shake and red flash. Run from the M folder, after copying the new apps\cluster_themes\hud\layouts\sport.json
# and after patch_sport_split.ps1. For 1 s after an upshift the full Sport shader (the widget "s_fx") is shown over the split layers, then hidden again.
$ErrorActionPreference = 'Stop'
if (-not (Select-String -Path '.\shared\hud.js' -Pattern 'function decodePng' -Quiet)) { throw 'run patch_sport_split.ps1 first' }
$sp = [IO.File]::ReadAllText('.\apps\cluster_themes\hud\layouts\sport.json')
if (-not $sp.Contains('"s_fx"')) { throw 'copy the new sport.json first (it has no s_fx)' }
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
            const put = (k, name, arr, gap) => {
                const key = arr.join('|'), o = sent[k];
                if (!force && o && (o.key === key || (gap && now - o.t < gap))) return;
'@
$n = @'
            let live = true; // Sport fx: the full-screen layer (w.fx) is hidden, and sends nothing, except for the 1 s after an upshift
            const put = (k, name, arr, gap) => {
                const key = arr.join('|'), o = sent[k];
                if (!live || (!force && o && (o.key === key || (gap && now - o.t < gap)))) return;
'@
[void]$List.Add(@($o, $n, 'put live'))
$o = @'
            put('spark', 'u_spark', [x.sparkT ? Math.round(Math.max(0, 1 - (Date.now() - x.sparkT) / 1000) * 8) / 8 : 0]);
'@
$n = @'
            const spv = x.sparkT ? Math.round(Math.max(0, 1 - (Date.now() - x.sparkT) / 1000) * 8) / 8 : 0;
            if (w.fx) {
                live = spv > 0;
                if (live && !x.fxOn) for (const k in sent) delete sent[k]; // (it is shown after the values below are sent)
            }
            put('spark', 'u_spark', [spv]);
'@
[void]$List.Add(@($o, $n, 'spark fx'))
$o = @'
            if (sideR) put('oil', 'u_oil', [qs(isNum(oil) ? (oil - 50) / 100 : 0, 100)]);
'@
$n = @'
            if (sideR) put('oil', 'u_oil', [qs(isNum(oil) ? (oil - 50) / 100 : 0, 100)]);
            if (w.fx && live !== !!x.fxOn) { x.fxOn = live; x.c.set(x.ref, { visible: live }); }
'@
[void]$List.Add(@($o, $n, 'fx show'))
$o = @'
            if (w.type === 'sband') { c.uniform(ref, 'u_lsize', [w.w, w.h]); c.uniform(ref, 'u_org', [w.x, w.y]); }
'@
$n = @'
            if (w.type === 'sband') { c.uniform(ref, 'u_lsize', [w.w, w.h]); c.uniform(ref, 'u_org', [w.x, w.y]); }
            if (w.fx) c.set(ref, { visible: false });
'@
[void]$List.Add(@($o, $n, 'fx hidden'))
Patch '.\shared\hud.js' 'x.fxOn' '.fx.bak' $List
Write-Host 'Done. Restart the app on the car.'

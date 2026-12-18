# Keep awake (test): a "Keep the cluster drawing" setting (Settings tab, off by default). On, a tiny invisible layer changes by 1/255 every 40 ms so the cluster never goes idle; use it to test whether the lag at the pedal comes from the GPU waking up. Run from the M folder, after the fps counter patch and after copying the new apps\cluster_themes\hud\layouts\sport.json.
$ErrorActionPreference = 'Stop'
if (-not ([IO.File]::ReadAllText('.\apps\cluster_themes\hud\layouts\sport.json')).Contains('"keepAwake"')) { throw 'copy the new sport.json first (it has no keep layer)' }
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
    _update(x, now, force) {
        const w = x.w;

'@
$n = @'
    _update(x, now, force) {
        const w = x.w;
        // Keep awake: a tiny invisible layer whose colour flips by 1/255 every 40 ms, so the cluster keeps drawing (a test: does a GPU that never idles lag less?)
        if (w.keep) { if (!force) x.c.uniform(x.ref, 'u_color', [0, 0, Math.floor(now / 40) % 2 ? 0.004 : 0, 1]); return; }

'@
[void]$List.Add(@($o, $n, 'update head'))
Patch '.\shared\hud.js' 'Keep awake:' '.keep.bak' $List

$List = New-Object System.Collections.ArrayList
$o = @'
      "key": "showFps",
      "label": "Show an update counter (fps) in the Sport theme",
      "type": "bool",
      "default": false
    },
'@
$n = @'
      "key": "showFps",
      "label": "Show an update counter (fps) in the Sport theme",
      "type": "bool",
      "default": false
    },
    {
      "key": "keepAwake",
      "label": "Keep the cluster drawing (test for lag after idle)",
      "type": "bool",
      "default": false
    },
'@
[void]$List.Add(@($o, $n, 'app.json showFps'))
Patch '.\apps\cluster_themes\app.json' '"keepAwake"' '.keep.bak' $List

$List = New-Object System.Collections.ArrayList
$o = @'
'showBoost', 'showFps', 'nightDim'
'@
$n = @'
'showBoost', 'showFps', 'keepAwake', 'nightDim'
'@
[void]$List.Add(@($o, $n, 'main.js settings'))
Patch '.\apps\cluster_themes\main.js' ''keepAwake'' '.keep.bak' $List

Write-Host 'Done. Restart the app, then turn on Settings > Keep the cluster drawing.'

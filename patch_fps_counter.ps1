# FPS counter: a "Show an update counter (fps)" setting (Settings tab, off by default) that puts "NN fps" at the bottom left of the Sport theme. NN is how many frames a second the theme is sending to the cluster (the 40 ms slots in which an effect update went out, so at most 25). Run from the M folder, after copying the new apps\cluster_themes\hud\layouts\sport.json.
$ErrorActionPreference = 'Stop'
if (-not ([IO.File]::ReadAllText('.\apps\cluster_themes\hud\layouts\sport.json')).Contains('"showFps"')) { throw 'copy the new sport.json first (it has no showFps counter)' }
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
            this.clients.push(c);
            this._wireClientEvents(c, ci);
'@
$n = @'
            this.clients.push(c);
            {   // FPS counter: counts the 40 ms slots in which an effect update was sent to the cluster (about the frames the theme really shows) for {{fps}}
                const me = this, u = c.uniform;
                c.uniform = function () { const s = Math.floor(Date.now() / 40); if (me.fpsSlot !== s) { me.fpsSlot = s; me.fpsN = (me.fpsN || 0) + 1; } return u.apply(this, arguments); };
            }
            this._wireClientEvents(c, ci);
'@
[void]$List.Add(@($o, $n, 'client push'))
$o = @'
            case 'u:boostLc': return usP ? 'psi' : 'bar';
'@
$n = @'
            case 'u:boostLc': return usP ? 'psi' : 'bar';
            case 'fps': {   // frames per second the theme is sending: counted over the last second or so
                const n = Date.now();
                if (!this.fpsT) { this.fpsT = n; this.fpsN = 0; this.fpsShown = 0; }
                else if (n - this.fpsT >= 1000) { this.fpsShown = Math.round((this.fpsN || 0) * 1000 / (n - this.fpsT)); this.fpsN = 0; this.fpsT = n; }
                return String(this.fpsShown || 0);
            }
'@
[void]$List.Add(@($o, $n, 'fps token'))
Patch '.\shared\hud.js' 'FPS counter:' '.fps.bak' $List

$List = New-Object System.Collections.ArrayList
$o = @'
      "key": "showBoost",
      "label": "Show boost",
      "type": "bool",
      "default": true
    },
'@
$n = @'
      "key": "showBoost",
      "label": "Show boost",
      "type": "bool",
      "default": true
    },
    {
      "key": "showFps",
      "label": "Show an update counter (fps) in the Sport theme",
      "type": "bool",
      "default": false
    },
'@
[void]$List.Add(@($o, $n, 'app.json showBoost'))
Patch '.\apps\cluster_themes\app.json' '"showFps"' '.fps.bak' $List

$List = New-Object System.Collections.ArrayList
$o = @'
'coldGuard', 'showBoost', 'nightDim'
'@
$n = @'
'coldGuard', 'showBoost', 'showFps', 'nightDim'
'@
[void]$List.Add(@($o, $n, 'main.js settings'))
Patch '.\apps\cluster_themes\main.js' ''showFps'' '.fps.bak' $List

Write-Host 'Done. Restart the app, then turn on Settings > Show an update counter (fps).'

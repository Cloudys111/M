# Renames the GT3 theme id to "rainglass" everywhere. Run from the project root (...\M):
#   powershell -ExecutionPolicy Bypass -File .\rename_rainglass.ps1
# Afterwards copy rainglass.json (not gt3.json) into both layout folders.
$u8 = New-Object System.Text.UTF8Encoding($false)
function Edit($path, $from, $to) {
    if (-not (Test-Path $path)) { "missing $path"; return }
    $p = (Resolve-Path $path).Path
    $t = [IO.File]::ReadAllText($p, $u8)
    $n = ([regex]::Matches($t, [regex]::Escape($from))).Count
    if ($n -eq 0) { "$path : nothing to change"; return }
    Copy-Item $p "$p.rename.bak" -Force
    [IO.File]::WriteAllText($p, $t.Replace($from, $to), $u8)
    "$path : $n changed"
}
Edit '.\apps\cluster_themes\app.json' '"gt3"' '"rainglass"'
Edit '.\apps\cluster_themes\main.js' "gt3: 'race dash'" "rainglass: 'rain + water'"
Edit '.\apps\cluster_themes\main.js' "gt3: 'rain + water'" "rainglass: 'rain + water'"
# the layout file in both layout folders
foreach ($d in '.\apps\cluster_themes\hud\layouts', '.\bench\.data\cluster_themes\layouts') {
    if (Test-Path "$d\gt3.json") {
        Move-Item "$d\gt3.json" "$d\rainglass.json" -Force
        "$d : gt3.json -> rainglass.json"
    } else { "$d : no gt3.json (copy rainglass.json in)" }
}
# the old GT3 picture on the settings page would show the wrong theme
$pv = '.\apps\cluster_themes\hud\previews\gt3.json'
if (Test-Path $pv) { Move-Item $pv "$pv.old" -Force; "preview moved aside: $pv.old" }
"done"

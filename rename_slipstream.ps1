# Renames the theme "rainglass" to "slipstream" everywhere. Run from the project root (...\M):
#   powershell -ExecutionPolicy Bypass -File .\rename_slipstream.ps1
# Afterwards copy slipstream.json (not rainglass.json) into both layout folders, and pick the theme again on the Themes page.
$u8 = New-Object System.Text.UTF8Encoding($false)
function Edit($path, $from, $to) {
    if (-not (Test-Path $path)) { "missing $path"; return }
    $p = (Resolve-Path $path).Path
    $t = [IO.File]::ReadAllText($p, $u8)
    $n = ([regex]::Matches($t, [regex]::Escape($from))).Count
    if ($n -eq 0) { "$path : nothing to change for $from"; return }
    Copy-Item $p "$p.rename2.bak" -Force
    [IO.File]::WriteAllText($p, $t.Replace($from, $to), $u8)
    "$path : $n changed"
}
Edit '.\apps\cluster_themes\app.json' '"rainglass"' '"slipstream"'
Edit '.\apps\cluster_themes\app.json' '"Rainglass"' '"Slipstream"'
Edit '.\apps\cluster_themes\main.js' "rainglass: 'rain + water'" "slipstream: 'air + wind'"
Edit '.\apps\cluster_themes\main.js' "rainglass: 'air + glass'" "slipstream: 'air + wind'"
# the layout file in both layout folders
foreach ($d in '.\apps\cluster_themes\hud\layouts', '.\bench\.data\cluster_themes\layouts') {
    if (Test-Path "$d\rainglass.json") {
        Move-Item "$d\rainglass.json" "$d\slipstream.json" -Force
        "$d : rainglass.json -> slipstream.json (now copy the new slipstream.json over it)"
    } else { "$d : no rainglass.json (copy slipstream.json in)" }
}
# saved choices on the bench that still say rainglass
if (Test-Path '.\bench\.data') {
    Get-ChildItem '.\bench\.data' -Recurse -Filter *.json | Where-Object { $_.FullName -notmatch '\\layouts\\' } | ForEach-Object { Edit $_.FullName '"rainglass"' '"slipstream"' } | Where-Object { $_ -notmatch 'nothing to change' }
}
"done"

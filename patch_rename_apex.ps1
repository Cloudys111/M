# Renames the Vector theme to Apex everywhere it is the theme's id or name (layout file, theme palette, picker list, tags, help text).
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_rename_apex.ps1
# Your saved theme choice was "vector": pick Apex once in the app afterwards. The old Vector shader (vdash) stays in shaders.js, unused.
$ErrorActionPreference = 'Stop'
$u8 = New-Object System.Text.UTF8Encoding($false)
function Edit-File($path, $pattern, $replacement, $label) {
    if (-not (Test-Path $path)) { Write-Host "skipped (no file): $path"; return }
    $raw = [IO.File]::ReadAllText($path, $u8)
    $crlf = $raw.Contains("`r`n")
    $t = $raw.Replace("`r`n", "`n")
    $n = ([regex]::Matches($t, $pattern)).Count
    if ($n -eq 0) { Write-Host "nothing to change: $label ($path)"; return }
    $t2 = [regex]::Replace($t, $pattern, $replacement)
    if ($crlf) { $t2 = $t2.Replace("`n", "`r`n") }
    Copy-Item $path "$path.apex.bak" -Force
    [IO.File]::WriteAllText($path, $t2, $u8)
    Write-Host "changed $n x: $label ($path)"
}
Edit-File '.\shared\hud_themes.js' "(?m)^    vector: \{\n        name: 'Vector',"        "    apex: {`n        name: 'Apex',"        'theme palette'
Edit-File '.\shared\hud_themes.js' '// Vector \(layout vector\.json, design/gen_vector\.py\):' '// Apex (layout apex.json):' 'palette comment'
Edit-File '.\apps\cluster_themes\app.json' '"vector",(\s*)"Vector"' '"apex",$1"Apex"' 'theme picker lists'
Edit-File '.\apps\cluster_themes\main.js' "vector: 'music panel'" "apex: 'Alpina look'" 'picker tag'
Edit-File '.\shared\page.js' 'M view and Vector' 'M view and Apex' 'help text'
foreach ($dir in @('.\apps\cluster_themes\hud\layouts', '.\bench\.data\cluster_themes\layouts')) {
    $old = Join-Path $dir 'vector.json'; $new = Join-Path $dir 'apex.json'
    if ((Test-Path $old) -and -not (Test-Path $new)) {
        Move-Item $old $new
        Write-Host "renamed $old -> $new"
        Edit-File $new '"theme": "vector"' '"theme": "apex"' 'layout theme id'
        Edit-File $new '"name": "(Alpina|Vector)"' '"name": "Apex"' 'layout name'
    } elseif (Test-Path $new) { Write-Host "already there: $new" }
}
Write-Host 'done. Rebuild, then pick Apex in the app.'

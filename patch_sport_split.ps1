# Sport split patch. Run from the M folder, after copying the new shared\shaders.js and apps\cluster_themes\hud\layouts\sport.json over the old ones.
#  hud.js:     a new widget type "sband" (the Sport shader for one small rectangle, so a speed or rpm change redraws that rectangle only) and
#              "art" widgets that take a "png" (decoded once when the layer is made).
#  layouts.js: knows "sband", and "art" no longer needs "rgba".
$ErrorActionPreference = 'Stop'
if (-not (Select-String -Path '.\shared\shaders.js' -Pattern 'const SBAND' -Quiet)) { throw 'copy the new shared\shaders.js first (it has no SBAND)' }
$sp = [IO.File]::ReadAllText('.\apps\cluster_themes\hud\layouts\sport.json')
if (-not $sp.Contains('"s_art_mid"')) { throw 'copy the new sport.json first (it has no s_art_mid)' }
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
const path = require('path');
const sensors = require('./sensors');
'@
$n = @'
const path = require('path');
const zlib = require('zlib');
const sensors = require('./sensors');
'@
[void]$List.Add(@($o, $n, 'require zlib'))
$o = @'
const IMAGE_TYPES = { text: true,
'@
$n = @'
// Sport split: an "art" widget's "png" (base64 of an 8-bit RGBA PNG, not interlaced) as raw RGBA (w * h * 4 bytes), decoded once when the layer is made
function decodePng(b64) {
    const b = Buffer.from(String(b64 || ''), 'base64');
    if (b.length < 33 || b.readUInt32BE(0) !== 0x89504e47) throw new Error('art png: not a PNG');
    let w = 0, h = 0, o = 8;
    const idat = [];
    while (o + 8 <= b.length) {
        const n = b.readUInt32BE(o), t = b.toString('latin1', o + 4, o + 8);
        if (t === 'IHDR') {
            w = b.readUInt32BE(o + 8); h = b.readUInt32BE(o + 12);
            if (b[o + 16] !== 8 || b[o + 17] !== 6 || b[o + 20] !== 0) throw new Error('art png: needs 8-bit RGBA, not interlaced');
        } else if (t === 'IDAT') idat.push(b.slice(o + 8, o + 8 + n));
        else if (t === 'IEND') break;
        o += 12 + n;
    }
    const raw = zlib.inflateSync(Buffer.concat(idat)), bpr = w * 4, out = Buffer.alloc(w * h * 4);
    if (!w || !h || raw.length !== h * (bpr + 1)) throw new Error('art png: wrong size');
    for (let y = 0; y < h; y++) {
        const f = raw[y * (bpr + 1)], s = y * (bpr + 1) + 1, d = y * bpr;
        for (let i = 0; i < bpr; i++) {
            const a = i >= 4 ? out[d + i - 4] : 0, up = y ? out[d - bpr + i] : 0, c = i >= 4 && y ? out[d - bpr + i - 4] : 0;
            let v = raw[s + i];
            if (f === 1) v += a;
            else if (f === 2) v += up;
            else if (f === 3) v += (a + up) >> 1;
            else if (f === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
            out[d + i] = v & 255;
        }
    }
    return out;
}

const IMAGE_TYPES = { text: true,
'@
[void]$List.Add(@($o, $n, 'decodePng'))
$o = @'
else if (w.type === 'art') this._blit(x, null, Buffer.from(String(w.rgba || ''), 'base64'));
'@
$n = @'
else if (w.type === 'art') this._blit(x, null, w.png ? decodePng(w.png) : Buffer.from(String(w.rgba || ''), 'base64'));
'@
[void]$List.Add(@($o, $n, 'art png'))
$o = @'
        else if (w.type === 'sdash') {
            c.uniform(ref, 'u_size', [w.w, w.h]);

'@
$n = @'
        else if (w.type === 'sdash' || w.type === 'sband') {
            // Sport split: sband is sdash for the rectangle x, y, w, h of the screen "full" (default 1920 x 660)
            if (w.type === 'sband') { c.uniform(ref, 'u_lsize', [w.w, w.h]); c.uniform(ref, 'u_org', [w.x, w.y]); }
            c.uniform(ref, 'u_size', w.type === 'sband' ? (w.full || [1920, 660]) : [w.w, w.h]);

'@
[void]$List.Add(@($o, $n, 'sband create'))
$o = @'
        } else if (w.type === 'sdash') {
            const us = this.setting('units') === 'us';
'@
$n = @'
        } else if (w.type === 'sdash' || w.type === 'sband') {
            // Sport split: the speed rectangle (side L) sends the speed and the fuel, the rev rectangle (side R) the rpm and the oil, both the sparkle
            const sideL = w.side !== 'R', sideR = w.side !== 'L';
            const us = this.setting('units') === 'us';
'@
[void]$List.Add(@($o, $n, 'sband update head'))
$o = @'
            if (w.road) {
                const dt = x.roadT
'@
$n = @'
            if (w.road && w.type === 'sdash') {
                const dt = x.roadT
'@
[void]$List.Add(@($o, $n, 'road only sdash'))
$o = @'
            put('speed', 'u_speed', [
'@
$n = @'
            if (sideL) put('speed', 'u_speed', [
'@
[void]$List.Add(@($o, $n, 'speed side'))
$o = @'
            const rt = this._testRpm(now), rr = isNum(rt) ? rt : this.car.data().rpm;
            if (isNum(rr)) {
'@
$n = @'
            const rt = sideR ? this._testRpm(now) : null, rr = isNum(rt) ? rt : (sideR ? this.car.data().rpm : null);
            if (isNum(rr)) {
'@
[void]$List.Add(@($o, $n, 'rpm side'))
$o = @'
            put('rpm', 'u_rpm', [qs(isNum(x.rF) ? x.rF / (w.rpmMax || 8000) : 0, 500)]);
            put('fuel', 'u_fuel', [qs(isNum(fuel) ? fuel : 0, 100)]);
            put('oil', 'u_oil', [qs(isNum(oil) ? (oil - 50) / 100 : 0, 100)]);
'@
$n = @'
            if (sideR) put('rpm', 'u_rpm', [qs(isNum(x.rF) ? x.rF / (w.rpmMax || 8000) : 0, 500)]);
            if (sideL) put('fuel', 'u_fuel', [qs(isNum(fuel) ? fuel : 0, 100)]);
            if (sideR) put('oil', 'u_oil', [qs(isNum(oil) ? (oil - 50) / 100 : 0, 100)]);
'@
[void]$List.Add(@($o, $n, 'rpm fuel oil side'))
Patch '.\shared\hud.js' 'function decodePng' '.split.bak' $List

$List = New-Object System.Collections.ArrayList
$o = @'
    art: ['rgba'],
'@
$n = @'
    art: [],
    sband: ['geo', 'k', 'band', 'ticks', 'fuelSeg', 'oilSeg', 'strip', 'topEnd', 'side'],
'@
[void]$List.Add(@($o, $n, 'layouts types'))
Patch '.\shared\layouts.js' 'sband:' '.split.bak' $List

Write-Host 'Done. Restart the app on the car.'

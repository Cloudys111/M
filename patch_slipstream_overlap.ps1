# Slipstream: when an upshift comes while the last one's smoke is still showing, that smoke keeps going instead of vanishing.
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_slipstream_overlap.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$raw = [IO.File]::ReadAllText($p, $u8)
$crlf = $raw.Contains("`r`n")
$t = $raw.Replace("`r`n", "`n")
$olds = @(); $news = @()
$olds += @'
                x.brkT = now;
'@
$news += @'
                // keep the previous upshift's time and strength, so its smoke keeps going when a new one starts
                x.prevT = x.brkT && now - x.brkT < 2000 ? x.brkT : null;
                x.prevShk = x.shk || 0;
                x.brkT = now;
'@
$olds += @'
            x.c.uniform(x.ref, 'u_aux', [Math.round((x.shk || 0) * 50) / 50, 0, 0, 0]);
'@
$news += @'
            const pbrk = x.prevT && now - x.prevT < 2000 ? Math.round((now - x.prevT) / 2000 * 100) / 100 : -1;
            x.c.uniform(x.ref, 'u_aux', [Math.round((x.shk || 0) * 50) / 50, pbrk, Math.round((x.prevShk || 0) * 50) / 50, 0]);
'@
$olds = @($olds | ForEach-Object { $_.Replace("`r`n", "`n") })
$news = @($news | ForEach-Object { $_.Replace("`r`n", "`n") })
for ($i = 0; $i -lt $olds.Count; $i++) {
    $n = ([regex]::Matches($t, [regex]::Escape($olds[$i]))).Count
    if ($n -ne 1) { "NOT patched: edit $($i + 1) found $n matches (already patched, or patch_airglass.ps1 was not run). Nothing was changed."; return }
}
Copy-Item $p "$p.overlap.bak" -Force
for ($i = 0; $i -lt $olds.Count; $i++) { $t = $t.Replace($olds[$i], $news[$i]) }
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, $u8)
"patched: overlapping upshifts keep the earlier smoke"

# Adds the upshift sparkle trigger to shared\hud.js (sdash block). Run from the project root (...\SC).
$p = (Resolve-Path .\shared\hud.js).Path
Copy-Item $p "$p.spark.bak" -Force
$u8 = New-Object System.Text.UTF8Encoding($false)
$t = [IO.File]::ReadAllText($p, $u8)
$crlf = $t.Contains("`r`n")
$t = $t.Replace("`r`n", "`n")

$anchor = @'
            const key = vals.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            if (w.road) x.c.uniform(x.ref, 'u_road', [w.road[0], w.road[1], vals[4], 1]);
'@
$new = @'
            // upshift sparkle: a rise in the drive gear starts a 1 s fade (1 -> 0) in 1/30 steps, sent as u_spark
            const dg = this.car.data();
            const gNow = dg && isNum(dg.gear) && dg.gear > 0 && (dg.stage === 'D' || !dg.stage) ? dg.gear : null;
            if (gNow !== null && isNum(x.gPrev) && gNow > x.gPrev) x.sparkT = Date.now();
            x.gPrev = gNow;
            vals.push(x.sparkT ? Math.round(Math.max(0, 1 - (Date.now() - x.sparkT) / 1000) * 30) / 30 : 0);
            const key = vals.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            if (w.road) x.c.uniform(x.ref, 'u_road', [w.road[0], w.road[1], vals[4], 1]);
            x.c.uniform(x.ref, 'u_spark', [vals[vals.length - 1]]);
'@
$anchor = $anchor.Replace("`r`n", "`n").TrimEnd()
$new = $new.Replace("`r`n", "`n").TrimEnd()
$count = ([regex]::Matches($t, [regex]::Escape($anchor))).Count
if ($t.Contains("u_spark") -or $count -ne 1) { "NOT patched: already done=$($t.Contains('u_spark')), anchor count=$count"; return }
$t = $t.Replace($anchor, $new)
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, $u8)
"patched"

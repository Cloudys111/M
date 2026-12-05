# Sport theme: the fuel bar updates slowly (every 15 s) and the oil temperature bar at a medium rate (every 3 s), so a jittery sensor does not redraw the layer.
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_sport_rates.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$raw = [IO.File]::ReadAllText($p, $u8)
if ($raw.Contains("_hold(x, 'fu'")) { "already patched. Nothing was changed."; return }
$re1 = 'q\(isNum\(fuel\) \? fuel : 0\),\s*q\(isNum\(oil\) \? \(oil - 50\) / 100 : 0\),'
$re2 = '(?m)^    _redMarks\(max\) \{'
$n1 = ([regex]::Matches($raw, $re1)).Count
$n2 = ([regex]::Matches($raw, $re2)).Count
if ($n1 -ne 1 -or $n2 -ne 1) { "NOT patched: found $n1 and $n2 matches (expected 1 and 1). Nothing was changed."; return }
$new1 = @'
q(this._hold(x, 'fu', isNum(fuel) ? fuel : 0, 15000)),
                q(this._hold(x, 'oi', isNum(oil) ? (oil - 50) / 100 : 0, 3000)),
'@
$meth = @'
    /** Holds a value for ms before taking a new one (so a jittery sensor does not redraw the layer): the first call takes it at once. */
    _hold(x, key, v, ms) {
        const now = Date.now();
        if (x[key + 'T'] === undefined || now - x[key + 'T'] >= ms) { x[key + 'V'] = v; x[key + 'T'] = now; }
        return x[key + 'V'];
    }

    _redMarks(max) {
'@
Copy-Item $p "$p.rates.bak" -Force
$out = [regex]::Replace($raw, $re1, $new1)
$out = [regex]::Replace($out, $re2, $meth)
[IO.File]::WriteAllText($p, $out, $u8)
"patched: fuel bar updates every 15 s, oil bar every 3 s"

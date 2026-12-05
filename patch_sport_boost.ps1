# Sport theme: the right-hand bar shows boost (0 to 1.4 bar, 20 psi) instead of the oil temperature (works with or without patch_sport_rates.ps1).
# Run from the M folder:  powershell -ExecutionPolicy Bypass -File .\patch_sport_boost.ps1
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$raw = [IO.File]::ReadAllText($p, $u8)
if ($raw.Contains('isNum(boost) ? boost / 1.4 : 0')) { "already patched. Nothing was changed."; return }
$re1 = "oil = this\._raw\('oil'\);"
$re2 = "q\((?:this\._hold\(x, 'oi', )?isNum\(oil\) \? \(oil - 50\) / 100 : 0(?:, 3000\))?\),"
$r1 = [regex]$re1
$r2 = [regex]$re2
$n1 = $r1.Matches($raw).Count
$n2 = $r2.Matches($raw).Count
if ($n1 -lt 1 -or $n2 -ne 1) { "NOT patched: found $n1 and $n2 matches (expected at least 1 and exactly 1). Nothing was changed."; return }
Copy-Item $p "$p.boost.bak" -Force
$out = $r1.Replace($raw, "oil = this._raw('oil'), boost = this._raw('boost');", 1)
$out = $r2.Replace($out, 'q(isNum(boost) ? boost / 1.4 : 0),', 1)
[IO.File]::WriteAllText($p, $out, $u8)
"patched: the right bar shows boost"

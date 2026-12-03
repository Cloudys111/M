# Makes Rainglass's left tube show the boost (the 'oil' uniform now carries it). Needs patch_rainglass.ps1 done first.
$u8 = New-Object System.Text.UTF8Encoding($false)
$p = (Resolve-Path '.\shared\hud.js').Path
$t = [IO.File]::ReadAllText($p, $u8)
$crlf = $t.Contains("`r`n")
$t = $t.Replace("`r`n", "`n")
$anchor = @'
        } else if (w.type === 'rglass') {
            const us = this.setting('units') === 'us';
            const sp = this._raw('speed'), rpm = this._raw('rpm'), fuel = this._raw('fuel'), oil = this._raw('oil');
'@
$new = @'
        } else if (w.type === 'rglass') {
            const us = this.setting('units') === 'us';
            // the left tube shows the boost (0..1.4 bar); it travels in the "oil" slot as 50 + 100 x the fraction
            const bst = this._raw('boost');
            const sp = this._raw('speed'), rpm = this._raw('rpm'), fuel = this._raw('fuel'), oil = isNum(bst) ? 50 + Math.max(0, bst) / 1.4 * 100 : null;
'@
$anchor = $anchor.Replace("`r`n", "`n").TrimEnd()
$new = $new.Replace("`r`n", "`n").TrimEnd()
$count = ([regex]::Matches($t, [regex]::Escape($anchor))).Count
if ($t.Contains('const bst = this._raw') -or $count -ne 1) { "NOT patched: already done=$($t.Contains('const bst = this._raw')), anchor count=$count"; return }
Copy-Item $p "$p.boost.bak" -Force
$t = $t.Replace($anchor, $new)
if ($crlf) { $t = $t.Replace("`n", "`r`n") }
[IO.File]::WriteAllText($p, $t, $u8)
"patched"

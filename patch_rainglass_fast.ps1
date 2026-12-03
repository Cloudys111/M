# Runs Rainglass at about 30 frames a second (its own 33 ms timer) instead of the 20 Hz tick. Needs patch_rainglass.ps1 done first.
$u8 = New-Object System.Text.UTF8Encoding($false)
function Patch($path, $anchor, $new, $mark) {
    $p = (Resolve-Path $path).Path
    $t = [IO.File]::ReadAllText($p, $u8)
    $crlf = $t.Contains("`r`n")
    $t = $t.Replace("`r`n", "`n")
    $anchor = $anchor.Replace("`r`n", "`n").TrimEnd()
    $new = $new.Replace("`r`n", "`n").TrimEnd()
    $count = ([regex]::Matches($t, [regex]::Escape($anchor))).Count
    if ($t.Contains($mark) -or $count -ne 1) { "NOT patched : already done=$($t.Contains($mark)), anchor count=$count for $anchor"; return }
    Copy-Item $p "$p.fast.bak" -Force
    $t = $t.Replace($anchor, $new)
    if ($crlf) { $t = $t.Replace("`n", "`r`n") }
    [IO.File]::WriteAllText($p, $t, $u8)
    "patched $path"
}
$a1 = @'
        this.tickTimer = setInterval(() => this._guard('tick', () => this._tick()), TICK_MS);
'@
$n1 = @'
        this.tickTimer = setInterval(() => this._guard('tick', () => this._tick()), TICK_MS);
        this.rainTimer = setInterval(() => this._guard('rain', () => { if (!this.client.ready) return; const nw = Date.now(); this.widgets.forEach((x) => { if (x.w.type === 'rglass') this._update(x, nw, false); }); }), 33);
'@
Patch '.\shared\hud.js' $a1 $n1 'this.rainTimer'
$a2 = @'
        this.widgets.forEach((x) => this._guard('widget ' + x.w.id, () => this._update(x, now, false)));
    }

    /** This drive's distance
'@
$n2 = @'
        this.widgets.forEach((x) => { if (x.w.type !== 'rglass') this._guard('widget ' + x.w.id, () => this._update(x, now, false)); });
    }

    /** This drive's distance
'@
Patch '.\shared\hud.js' $a2 $n2 "x.w.type !== 'rglass'"
$a3 = @'
        clearInterval(this.tickTimer);
'@
$n3 = @'
        clearInterval(this.tickTimer);
        clearInterval(this.rainTimer);
'@
Patch '.\shared\hud.js' $a3 $n3 'clearInterval(this.rainTimer)'

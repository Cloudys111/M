'use strict';
/**
 * cover.js - the album cover of what is playing, as pixels for the "cover" widget (hud.js): the picture file of the music source (file(), from
 * cover_player.js), or else HmiMediaState.coverArt, the head unit's own media state (feed()). The pieces are put together by cover_chunks.js and decoded by cover_decode.js + jpeg_decoder.js, all three from T3RRORTOAST/afterglow
 * (MIT; the JPEG decoder is jpeg-js, BSD-3-Clause / Apache-2.0: see the app's NOTICE). A cover takes the car's CPU a few tenths of a second, so it is
 * decoded a few ms at a time and the rev bar keeps moving. Plain Node 8.
 */
const crypto = require('crypto');
const { CoverAssembler } = require('./cover_chunks');
const { decodeSteps } = require('./cover_decode');

// BMW's grey stand-in picture, sent for a moment at a song change (found by afterglow on a G23): not a cover
const STAND_IN = ['e93b171d8c10e5a3e4b38e3f9e925f367af257d9'];
const WORK_MS = 4, REST_MS = 16;

class Cover {
    constructor(log) { this.log = log; this.asm = new CoverAssembler({ maxBytes: 1024 * 1024 }); this.img = null; this.rev = 0; this.at = 0; this.job = 0; this.logged = 0; }

    /** A picture file's bytes; the same picture again changes nothing. */
    file(bytes) {
        const sum = crypto.createHash('sha1').update(bytes).digest('hex');
        if (STAND_IN.indexOf(sum) >= 0 || (sum === this.id && this.img) || sum === this.doing) return;
        this._decode(sum, bytes);
    }

    /** The source says: no picture for this song. */
    clear() { this.job++; this.doing = null; if (this.img) this._set(null); }

    /** One coverArt message from the car. */
    feed(v) {
        if (!v || (v.sink !== undefined && v.sink !== 0 && v.sink !== 'FRONT')) return;
        const r = this.asm.push(v);
        if (!r) return;
        if (r.none || r.tooBig) { this.job++; this._say(r.none ? 'none for this song' : 'too big, left out'); this._set(null); return; }
        if (r.id === this.id && this.img) { this.at = Date.now(); return; }
        if (STAND_IN.indexOf(crypto.createHash('sha1').update(r.bytes).digest('hex')) >= 0) return;
        this._decode(r.id, r.bytes);
    }

    _say(s) { if (this.logged++ < 8) this.log.info('album cover: ' + s); }
    _set(img, id) { this.doing = null; this.img = img; this.id = id; this.at = Date.now(); this.rev++; }

    _decode(id, bytes) {
        const job = ++this.job, t0 = Date.now();
        this.doing = id;
        let it;
        const step = () => {
            if (job !== this.job) return;             // a newer cover came
            try {
                const end = Date.now() + WORK_MS;
                let r = it.next();
                while (!r.done && Date.now() < end) r = it.next();
                if (!r.done) { setTimeout(step, REST_MS); return; }
                this._set(r.value, id);
                this._say(bytes.length + ' bytes, ' + r.value.w + 'x' + r.value.h + ', ' + (Date.now() - t0) + ' ms');
            } catch (e) { this.bad = true; this._say('unreadable (' + (e && e.message) + '), ' + bytes.length + ' bytes'); this._set(null); }
        };
        try { it = decodeSteps(bytes); } catch (e) { this._say('unreadable (' + e.message + ')'); this._set(null); return; }
        step();
    }
}

/** RGBA w x h with corners of radius r: the cover's middle square scaled to it, or (img null) a dark tile with a note. */
function paint(img, w, h, r) {
    const out = Buffer.alloc(w * h * 4);
    const side = img ? Math.min(img.w, img.h) : 0, ox = img ? (img.w - side) >> 1 : 0, oy = img ? (img.h - side) >> 1 : 0;
    for (let y = 0; y < h; y++) {
        const y0 = oy + Math.floor(y * side / h), y1 = Math.max(y0 + 1, oy + Math.floor((y + 1) * side / h));
        for (let x = 0; x < w; x++) {
            const o = (y * w + x) * 4;
            if (img) {
                const x0 = ox + Math.floor(x * side / w), x1 = Math.max(x0 + 1, ox + Math.floor((x + 1) * side / w));
                let R = 0, G = 0, B = 0, n = 0;
                for (let sy = y0; sy < y1; sy++) for (let sx = x0; sx < x1; sx++) { const i = (sy * img.w + sx) * 4; R += img.data[i]; G += img.data[i + 1]; B += img.data[i + 2]; n++; }
                out[o] = R / n; out[o + 1] = G / n; out[o + 2] = B / n;
            } else {
                const u = (x + 0.5) / w * 100, v = (y + 0.5) / h * 100;
                const note = Math.hypot((u - 38) / 1.15, v - 68) < 10 || Math.hypot((u - 64) / 1.15, v - 62) < 10 || (u > 45 && u < 49.5 && v > 32 && v < 68) || (u > 71 && u < 75.5 && v > 26 && v < 62)
                    || (u >= 45 && u <= 75.5 && Math.abs(v - (33.5 - (u - 45) * 0.2)) < 5);
                out[o] = note ? 110 : 20 + v * 0.1; out[o + 1] = note ? 132 : 32 + v * 0.12; out[o + 2] = note ? 164 : 54 + v * 0.2;
            }
            const cx = Math.max(r - x - 0.5, x + 0.5 - (w - r), 0), cy = Math.max(r - y - 0.5, y + 0.5 - (h - r), 0);
            out[o + 3] = Math.round(255 * Math.min(1, Math.max(0, r - Math.hypot(cx, cy) + 0.5)));
        }
    }
    return out;
}

module.exports = { Cover, paint };

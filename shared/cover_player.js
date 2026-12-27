'use strict';
/**
 * cover_player.js - the album cover as the car's music sources give it: BMW's MediaPlayer, one instance per source (Bluetooth, CarPlay, Android
 * Auto, USB), names a picture file with each song (metadata COVER_FILE). Read only. After players.js of T3RRORTOAST/afterglow (MIT, see NOTICE),
 * which found on a G23 that over Bluetooth the pieces of HmiMediaState.coverArt (cover.js feed) never arrive complete, while this file is there.
 *
 *   new CoverPlayer(signals, log, { cover(bytes, key), none() }).start(); status() says in a few words what came, for the Performance page.
 *
 * The log and the status hold the source's name, sizes and error codes, never titles or file names. Plain Node 8.
 */
const fs = require('fs');

const MP = 'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer';
const SOURCES = { ExternalDeviceBtA: 'Bluetooth', ExternalDeviceBtB: 'Bluetooth 2', CarPlayMedia: 'CarPlay', AndroidAutoProjected: 'Android Auto', ExternalDeviceUsbFrontA: 'USB' };
const KEY = { 0: 'ITEM_ID', 3: 'TITLE', 5: 'ARTIST', 17: 'COVER_FILE', 54: 'COVER_SIZE' };
const MAX_BYTES = 2 * 1024 * 1024;
// the car writes the new song's picture up to a few seconds after it names the song (until then the file holds the old one, or is missing)
const READ_AT = [0, 1500, 3500, 7000];

function valueOf(v) {
    if (v === null || v === undefined || typeof v === 'string' || typeof v === 'number') return v === undefined ? null : v;
    if (typeof v !== 'object') return null;
    if (typeof v.stringValue === 'string' && v.stringValue !== '') return v.stringValue;
    if (typeof v.numeric === 'number') return v.numeric;
    if (v.id !== undefined && v.id !== null) return Buffer.isBuffer(v.id) ? v.id.toString('hex') : String(v.id);
    return v.value === undefined ? null : valueOf(v.value);
}

/** currentItemMetadata ([{ key, value }]) -> { TITLE, ARTIST, ITEM_ID, COVER_FILE, COVER_SIZE } (those that came), or null */
function items(v) {
    if (!Array.isArray(v)) return null;
    const o = {};
    v.forEach((x) => {
        if (!x || typeof x !== 'object') return;
        const k = x.key !== undefined ? x.key : x.type, n = typeof k === 'number' || /^\d+$/.test(String(k)) ? KEY[Number(k)] : String(k).trim().toUpperCase().replace(/^.*[.:]/, '');
        const val = valueOf(x.value);
        if (n && o[n] === undefined && val !== null && val !== '') o[n] = val;
    });
    return o;
}
const playing = (s) => (typeof s === 'number' ? s === 1 || s === 4 || s === 5 : /(PLAY|FORWARD|BACKWARD)$/i.test(String(s)));

class CoverPlayer {
    constructor(signals, log, to) {
        this.signals = signals; this.log = log; this.to = to;
        this.src = {}; this.key = null; this.timers = []; this.said = 0; this.state = 'waiting for the car';
        Object.keys(SOURCES).forEach((i) => { this.src[i] = { meta: null, play: false, at: 0, up: null }; });
    }

    async start() {
        for (const i of Object.keys(SOURCES)) {
            try {
                this.src[i].up = await this.signals.watch(MP, i, {
                    currentItemMetadata: (v) => { const m = items(v); if (m) { this.src[i].meta = m; this._pick(); } },
                    playerState: (v) => { const p = playing(v && typeof v === 'object' ? v.playerState : v); if (p && !this.src[i].play) this.src[i].at = Date.now(); this.src[i].play = p; this._pick(); },
                }, this.log);
            } catch (e) { this.src[i].up = { error: String(e) }; }
        }
        const bad = Object.keys(SOURCES).filter((i) => !this.src[i].up || this.src[i].up.error);
        if (bad.length === Object.keys(SOURCES).length) this._say('the car has no music sources to ask');
        else if (!this.key && this.state === 'waiting for the car') this.state = 'no song seen yet';
    }

    /** Is a source playing that has a song: then its cover counts, not HmiMediaState's. */
    active() { const s = this.now && this.src[this.now]; return !!(s && s.play); }
    status() { return this.state; }
    _say(s) { this.state = s; if (this.said++ < 20) this.log.info('album cover: ' + s); }

    /** The source to show: one that plays (the last to start), else the one shown before. */
    _pick() {
        let best = null;
        Object.keys(SOURCES).forEach((i) => { const s = this.src[i]; if (s.play && s.meta && (!best || s.at > this.src[best].at)) best = i; });
        if (!best) best = this.now && this.src[this.now].meta ? this.now : Object.keys(SOURCES).find((i) => this.src[i].meta && this.src[i].meta.TITLE) || null;
        if (!best) return;
        this.now = best;
        const m = this.src[best].meta, key = [best, m.TITLE, m.ARTIST, m.ITEM_ID, m.COVER_FILE, m.COVER_SIZE].join('\u0001');
        if (key === this.key) return;
        this.key = key;
        this.timers.forEach(clearTimeout); this.timers = []; this.got = null;
        const file = typeof m.COVER_FILE === 'string' ? m.COVER_FILE.trim().replace(/^file:\/\//, '') : '';
        if (!file) {
            // the picture is often named a moment after the song
            this.timers.push(setTimeout(() => { if (key === this.key) { this._say(SOURCES[best] + ' sends no picture'); this.to.none(); } }, 3000));
            return;
        }
        if (file.charAt(0) !== '/') { this._say(SOURCES[best] + ': not a file on the car'); return; }
        READ_AT.forEach((ms, n) => this.timers.push(setTimeout(() => this._read(best, file, key, n === READ_AT.length - 1), ms)));
    }

    _read(i, file, key, last) {
        if (key !== this.key) return;
        const fail = (code) => { if (key === this.key && last && !this.got) { this._say(SOURCES[i] + ': file not readable (' + code + ')'); this.to.none(); } };
        fs.stat(file, (e, st) => {
            if (e) { fail(e.code || 'error'); return; }
            if (!st.isFile() || st.size > MAX_BYTES || !st.size) { fail(st.size ? 'too big' : 'empty'); return; }
            const stamp = st.size + ':' + st.mtimeMs;
            if (stamp === this.got) return;                    // read already
            fs.readFile(file, (e2, bytes) => {
                if (key !== this.key) return;
                if (e2) { fail(e2.code || 'error'); return; }
                this.got = stamp;
                this._say(SOURCES[i] + ', ' + Math.round(bytes.length / 1024) + ' KB');
                this.to.cover(bytes, SOURCES[i]);
            });
        });
    }
}

module.exports = { CoverPlayer, items, playing };

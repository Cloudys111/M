'use strict';
/**
 * cluster.js - the alert banner on the instrument cluster, through Robert Nisipeanu's cluster-render (the service
 * Cluster Themes draws with). One image layer of class "alert", there only while an alert shows; nothing is
 * connected otherwise. No cluster-render on the car: alerts stay on the center screen, and My car says so.
 */
const { ClusterRender } = require('./cluster_render_client');
const { Canvas } = require('./kit/canvas');
const W = 860, H = 118, X = 530, Y = 92;
const COL = { 1: ['#3a2c04', '#ffb020', 'WATCH'], 2: ['#5a2a00', '#ff8a1f', 'EASE OFF'], 3: ['#6d0a0e', '#ff3b3b', 'STOP'], 0: ['#0f2f1f', '#2fd27a', 'CAR GUARD'] };

function fit(cv, s, size, w, font) {
    s = String(s);
    if (cv.textWidth(s, size, { font }) <= w) return s;
    while (s.length > 4 && cv.textWidth(s + '...', size, { font }) > w) s = s.slice(0, -1);
    return s.trim() + '...';
}
function draw(a) {
    const cv = new Canvas(W, H).clear([0, 0, 0, 255]), c = COL[a.sev] || COL[1];
    cv.fillRect(2, 2, W - 4, H - 4, c[0]);
    cv.fillRect(0, 0, W, 4, c[1]); cv.fillRect(0, H - 4, W, 4, c[1]);
    cv.fillRect(0, 0, 176, H, c[1]);
    cv.text(c[2], 88, H / 2 + 11, c[2].length > 7 ? 26 : 32, '#0a0a0a', { align: 'center', font: 'bold' });
    cv.text(fit(cv, a.title, 36, W - 216, 'bold'), 198, 52, 36, '#ffffff', { font: 'bold' });
    cv.text(fit(cv, a.line || '', 25, W - 216, 'label'), 198, 90, 25, '#e6e9ee', { font: 'label' });
    return Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length);
}
class ClusterBanner {
    constructor(log) { this.log = log; this.cr = null; this.ref = 0; this.until = 0; this.sev = 0; this.state = 'not tried yet'; this.timer = null; }
    /** a: { sev, title, line }; ms: how long. A lower alert never replaces a higher one that still shows. */
    show(a, ms) {
        try {
            const now = Date.now();
            if (this.ref && now < this.until && a.sev < this.sev) return;
            if (!this.cr) {
                const cr = this.cr = new ClusterRender('car_guard', process.env.HUD_CLUSTER_SOCKET || undefined);
                cr.on('error', () => {});
                cr.on('layer', (ref, st, why) => { if (st === 'shown') this.state = 'working'; else if (st === 'error') { this.state = 'refused: ' + (why || 'no reason given'); this.log.warn('cluster banner ' + this.state); } });
                cr.on('refused', (op, ref, why) => { this.state = 'refused: ' + why; this.log.warn('cluster banner ' + this.state); });
                cr.connect();
                this.ref = cr.image({ target: 'panel', klass: 'alert', z: 90, x: X, y: Y, w: W, h: H, iw: W, ih: H });
                const t = setTimeout(() => { if (!cr.ready && this.cr === cr) this.state = 'cluster-render not found'; }, 2500);
                if (t.unref) t.unref();
            }
            this.cr.pixels(this.ref, null, draw(a));
            this.cr._pump();
            this.sev = a.sev; this.until = now + ms;
            if (this.timer) clearTimeout(this.timer);
            this.timer = setTimeout(() => this.hide(), ms);
        } catch (e) { this.state = 'failed'; this.log.warn('cluster banner: ' + (e && e.message || e)); this.hide(); }
    }
    hide() {
        if (this.timer) clearTimeout(this.timer);
        this.timer = null; this.until = 0; this.sev = 0;
        const cr = this.cr; this.cr = null; this.ref = 0;
        if (cr) try { cr.close(); } catch (e) { /* gone already */ }
    }
}
module.exports = { ClusterBanner, draw, fit };

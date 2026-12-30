'use strict';
/**
 * Car Guard - watches a tuned B58 BMW (M440i, M340i ...) while it drives: temperatures, oil pressure, boost, fuel
 * pressure, mixture, knock, misfires, gearbox, 12 V, tires and fault codes, against what is normal for the fuel,
 * engine tune and gearbox tune set in My car. Says what is wrong, why, and what to do. Only reads (link.js).
 *
 * guard.js runs in the background from the car's start; view.js draws the pages.
 */
const mgu = require('./kit/mgu');
const Guard = require('./guard');
const { View, PAGES } = require('./view');

function begin(c) {
    try { const g = new Guard(c); g.start(); process.on('exit', () => { try { g.stop(); } catch (e) { /* leaving */ } }); return g; } catch (e) { c.log.error('Car Guard did not start: ' + (e && e.stack || e)); return null; }
}
mgu.run({
    background(bg) { return begin(bg); },
    async start(ctx) {
        const { ui, log } = ctx, guard = ctx.background || begin(ctx);
        if (!guard) return;
        const view = new View(ctx, guard);
        let loop = null;
        const label = () => ui.text('BTN_ACTION', ['Next alert', 'Next page', 'Next pull', 'Scan now', 'Next alert', 'Test alert'][view.page]);
        const render = async () => {
            const t = ctx.theme(), cv = ctx.canvas(1600, 520).clear(t.bg);
            view.draw(cv, t);
            await ui.image('MAIN_GFX', cv);
        };
        const go = (i) => { view.page = (i + PAGES.length) % PAGES.length; label(); if (loop) loop.kick(); };
        ui.onClick('BTN_PAGE', () => go(view.page + 1));
        ui.onClick('BTN_PREV', () => go(view.page - 1));
        ctx.onTab((i) => { if (i !== view.page) go(i); });
        if (ctx.hideButton) ctx.hideButton('BTN_ACTION');
        ui.onClick('BTN_ACTION', () => {
            const p = view.page;
            if (p === 0) go(4);
            else if (p === 1) go(2);
            else if (p === 3) guard.scanNow();
            else if (p === 5) guard.testBanner();
            else if (view.count()) view.sel[p] = (view.sel[p] + 1) % view.count();
            if (loop) loop.kick();
        });
        if (ctx.onScroll) ctx.onScroll((dy) => {
            const p = view.page, n = view.count();
            if (!n) return false;
            view.acc = (view.acc || 0) + dy;
            const step = view.acc > 60 ? 1 : view.acc < -60 ? -1 : 0;
            if (!step) return true;
            view.acc = 0;
            const s = Math.max(0, Math.min(n - 1, view.sel[p] + step)), moved = s !== view.sel[p];
            view.sel[p] = s;
            return moved;
        });
        loop = ctx.loop('MAIN', 5, render);
        render().catch((e) => log.warn('first picture: ' + (e && e.message || e)));
    },
});

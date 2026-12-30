'use strict';
/**
 * profile.js - what is done to the car (Settings > My car) and what is normal for it.
 *
 * B58B30O1 (M440i, M340i ...). The windows are peak figures of a full pull (3rd gear or higher) as the ENGINE
 * COMPUTER reports them at the crank, from what tuners and owners publish for this engine; cars, maps and weather
 * differ, so they are wide on purpose. Two sharper tests do the real work and need no table: the boost, fuel
 * pressure and mixture the tune itself ASKS for against what it GETS, and each pull against this car's own earlier ones.
 */
// [boost psi lo, hi], [hp lo, hi], [lb-ft lo, hi]
const W = {
    stock: { '91': [[9, 17], [330, 405], [330, 410]], '93': [[9, 17], [340, 410], [340, 415]] },
    s1: { '91': [[14, 20], [370, 445], [370, 460]], '93': [[14, 21], [385, 460], [385, 475]], 'e30': [[15, 22.5], [405, 490], [400, 510]], 'e50': [[15, 23], [410, 510], [405, 530]] },
    s2: { '91': [[15, 21.5], [380, 460], [385, 480]], '93': [[16, 22.5], [400, 485], [400, 505]], 'e30': [[17, 24], [425, 520], [420, 540]], 'e50': [[17, 25], [435, 550], [430, 565]] },
};
const OCT = { '87': 87, '89': 89, '91': 91, '93': 93, 'e30': 96, 'e50': 99 };
const NAME = {
    fuel: { '87': '87', '89': '89', '91': '91', '93': '93', 'e30': 'E30 mix', 'e50': 'E40-E50 mix' },
    mhd: { stock: 'Stock', s1: 'MHD Stage 1', s2: 'MHD Stage 2' },
    xhp: { stock: 'Stock', s1: 'xHP Stage 1', s2: 'xHP Stage 2', s3: 'xHP Stage 3' },
    dp: { stock: 'Stock', catted: 'High-flow catted', catless: 'Catless' },
};
const PSI = 14.5038, HP_W = 745.7, LBFT = 0.737562;

function profile(get) {
    const mhd = W[get('mhd')] ? get('mhd') : 's2', fuel = OCT[get('fuel')] ? get('fuel') : '93', map = OCT[get('mapFuel')] ? get('mapFuel') : '93';
    const w = W[mhd][map] || W[mhd]['93'];
    return {
        mhd, fuel, map, xhp: get('xhp'), dp: get('downpipe'),
        key: [mhd, map, fuel, get('xhp'), get('downpipe')].join('/'),
        boost: w[0].map((x) => x / PSI),                       // bar
        hp: w[1], tq: w[2].map((x) => x / LBFT),               // hp, Nm
        weight: Number(get('weight')) || 1900,
        // what these do on purpose, so it isn't taken for a fault (checks.js, pulls.js)
        burbles: !!get('burbles'), antilag: !!get('antilag'), cooling: get('cooling') === 'sport', cut: !!get('shiftCut'), limit1: !!get('limit1'),
        ethanolMap: map === 'e30' || map === 'e50',
        title: mhd === 'stock' ? 'Stock engine map' : NAME.mhd[mhd] + ', ' + NAME.fuel[map] + ' map',
    };
}

/** the extras that are on, in words */
function extras(p) { return [p.burbles && 'burbles', p.antilag && 'anti-lag', p.cooling && 'sport cooling', p.cut && 'ignition cut shifts', p.limit1 && '1st gear torque limit'].filter(Boolean); }
/** Settings that don't belong together: [{ id, sev, title, detail, causes, action }] */
function conflicts(p) {
    const out = [];
    if (OCT[p.fuel] < OCT[p.map]) out.push({ id: 'cfg-fuel', sev: 2, title: 'Fuel is lower than the map needs',
        detail: 'Tank: ' + NAME.fuel[p.fuel] + '. Engine map: ' + NAME.fuel[p.map] + '.', causes: ['Lower octane fuel than the map was written for'],
        action: 'No full throttle on this tank. Flash the map that matches the fuel, or refill with the right one.' });
    if (p.mhd === 's2' && p.dp === 'stock') out.push({ id: 'cfg-dp', sev: 2, title: 'Stage 2 needs a downpipe',
        detail: 'Stage 2 maps are written for a high-flow downpipe; My car says it is stock.', causes: ['Wrong setting here, or the wrong map on the car'],
        action: 'Correct My car, or go back to the Stage 1 map.' });
    if (p.mhd !== 'stock' && p.xhp === 'stock') out.push({ id: 'cfg-xhp', sev: 1, title: 'Tuned engine, stock gearbox software',
        detail: 'The stock gearbox software limits torque below what this map makes.', causes: ['The gearbox closes the throttle when its torque limit is reached'],
        action: 'Expect flat spots until the gearbox is flashed too.' });
    return out;
}
module.exports = { extras, profile, conflicts, NAME, PSI, HP_W, LBFT, OCT };

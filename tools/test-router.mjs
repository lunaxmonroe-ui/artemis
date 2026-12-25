// Checks Artemis's own route-maker against the real street graph: node tools/test-router.mjs (exit code 0 = all good)
import {createRequire} from 'node:module'; import {readFileSync} from 'node:fs';
const R = createRequire(import.meta.url)('../next/router.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if(!c) fails++ };
let t = Date.now(); R.load(JSON.parse(readFileSync(new URL('../pack/graph-next.json', import.meta.url)))); ok(Date.now() - t < 3000, `graph loads (${Date.now() - t} ms)`);
// about 1 km past every edge of the six postcodes she works (NW1 reaches the furthest west and south)
{ const spots = {'Lisson Grove NW1 6':[51.5255, -.1685], 'Maida Vale, west of NW1':[51.5270, -.1800], 'Paddington, west of NW1':[51.5180, -.1760], 'Oxford Circus, south of NW1':[51.5152, -.1419], 'Old Street, south of N1':[51.5255, -.0875], 'Victoria Park, east of E8':[51.5390, -.0400], 'Harringay, north of N4':[51.5900, -.1000]};
  const out = Object.entries(spots).filter(([, [lat, lon]]) => !R.covers({lat, lon})).map(x => x[0]); ok(!out.length, `map reaches past N7, N1, N4, N5, NW1 and E8${out.length ? ': missing ' + out.join(', ') : ''}`) }
const trips = [
  ['Bounds Green to Holloway', {lat:51.607, lon:-0.125}, {lat:51.5535, lon:-0.1140}],
  ['Holloway Rd to Manse Rd', {lat:51.5536, lon:-0.1146}, {lat:51.5573, lon:-0.0691}],
  ['Archway to Kentish Town', {lat:51.5654, lon:-0.1349}, {lat:51.5503, lon:-0.1404}],
  ['Finsbury Park to Angel', {lat:51.5642, lon:-0.1065}, {lat:51.5322, lon:-0.1058}],
  ['Seven Sisters to Stoke Newington', {lat:51.5822, lon:-0.0749}, {lat:51.5617, lon:-0.0738}],
];
for(const [name, a, b] of trips) for(const shift of [true, false]){
  t = Date.now(); const rs = R.routes(a, b, {shift, ms:6, alts:3, mainSave:0, mainSig:shift ? 30 : 0}); const ms = Date.now() - t;
  ok(rs && rs.length >= 2, `${name} (${shift ? 'Shift' : 'quiet'}): ${rs ? rs.length : 0} routes in ${ms} ms`);
  if(!rs) continue;
  const p = rs[0], st = p.legs[0].steps, quick = Math.min(...rs.map(r => r.duration));
  ok(ms < 1500, '  quick enough');
  ok(p.primary && st[0].maneuver.type === 'depart' && st[st.length-1].maneuver.type === 'arrive', '  first route is the pick, with depart/arrive');
  ok(st.filter(s => s.distance < 15 && s.maneuver.type !== 'arrive').length <= 2, '  no strings of tiny turns');
  ok(p.distance / p.duration > 3 && p.distance / p.duration < 7, `  sensible speed ${(p.distance / p.duration * 3.6).toFixed(1)} km/h`);
  const wait = r => r.duration + r.mainLights * 20;
  if(shift) ok(p.duration - quick <= 120.5 && rs.slice(1).every(r => r.duration - quick > 120 || r.kind === 'alt' || wait(r) >= wait(p) - 0.5), `  2-min rule: fewest main-road lights within 2 min of the quickest (${p.mainPct}% main, ${p.mainLights} lights)`);
  ok(rs.every((r, i) => rs.every((q, j) => i === j || q.geometry.coordinates.length !== r.geometry.coordinates.length || q.distance !== r.distance)), '  no duplicate routes');
}

/* ---------- only checked ways, main-road lights, daylight ---------- */
{ const T = await import('./cycle-rules.mjs'), g = JSON.parse(readFileSync(new URL('../pack/graph-next.json', import.meta.url))), H = t => T.whyNot(t);
  { const X = o => T.bikeCrossing({highway:'footway', footway:'crossing', ...o}); ok(X({bicycle:'yes'}) && X({bicycle:'designated', footway:'traffic_island'}) && X({highway:'cycleway'}) && !X({}) && !X({bicycle:'dismount'}) && !X({bicycle:'yes', access:'private'}) && !X({bicycle:'yes', footway:'sidewalk'}), 'crossings: only the ones the map says bikes may ride over, never a pavement'); }
  ok(!H({highway:'residential'}) && !H({highway:'primary'}) && !H({highway:'cycleway'}) && !H({highway:'path', bicycle:'yes'}) && !H({highway:'footway', bicycle:'designated'}) && !H({highway:'residential', motor_vehicle:'no', bicycle:'yes'}) && !H({highway:'residential', access:'no', bicycle:'yes'}), 'rules: streets, cycleways and ways marked for bikes are open');
  ok(H({highway:'service'}) && H({highway:'path'}) && H({highway:'footway'}) && H({highway:'pedestrian'}) && H({highway:'residential', access:'private'}) && H({highway:'service', access:'customers', bicycle:'yes'}) && H({highway:'residential', vehicle:'no'}) && H({highway:'cycleway', bicycle:'dismount'}) && H({highway:'primary', bicycle:'no'}) && H({highway:'steps', bicycle:'yes'}), 'rules: alleys, private, customers, no cycling and steps are not');
  ok(T.oneWay({oneway:'yes', 'oneway:bicycle':'no'}) === 5 && T.oneWay({oneway:'yes'}) === 1 && T.oneWay({'oneway:bicycle':'yes'}) === 1 && T.oneWay({oneway:'yes', cycleway:'opposite_lane'}) === 5 && !T.oneWay({}), 'rules: contraflows both ways, other one-ways one way');
  ok(!T.barrierShut({barrier:'bollard'}) && !T.barrierShut({barrier:'planter'}) && !T.barrierShut({barrier:'gate', access:'no', bicycle:'yes'}) && T.barrierShut({barrier:'planter', bicycle:'no'}) && T.barrierShut({barrier:'gate', access:'private'}) && T.barrierShut({barrier:'kissing_gate'}), 'rules: bike-friendly filters open, gates and "no cycling" ones shut');
  ok(T.turnRule({restriction:'no_left_turn'}) && !T.turnRule({restriction:'no_left_turn', except:'bicycle'}) && T.turnRule({'restriction:bicycle':'no_right_turn'}), 'rules: banned turns, except where bikes are let off');
  let seed = 11; const rn = () => (seed = seed * 16807 % 2147483647) / 2147483647, spot = () => { const i = Math.floor(rn() * g.nodes.length / 2); return {lat:51 + g.nodes[2*i+1] / 1e6, lon:g.nodes[2*i] / 1e6} }, near = () => { let p; do p = spot(); while(p.lat < 51.530 || p.lat > 51.585 || p.lon < -.155 || p.lon > -.075); return p };
  const flags = e => g.ways[R.look(e).way][1], cls = e => g.ways[R.look(e).way][0];
  let n = 0, none = 0, unchecked = 0, wrong = 0, gates = 0, priv = 0, nightBad = 0, late = 0, saved = 0, main = 0, shown = 0, slow = 0, L0 = 0, L1 = 0; const t1 = Date.now();
  while(n < 130 && Date.now() - t1 < 60000){ const a = near(), b = near(); if(Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 69) < 1) continue; n++; const o = {shift:true, ms:6, sig:10, mainSig:30, mainSave:0, alts:3, offroad:n % 2 === 0}, t2 = Date.now(), rs = R.routes(a, b, o); slow = Math.max(slow, Date.now() - t2);
    if(!rs){ none++; continue }
    for(const r of rs){ let on = false; const last = r.edges.length - 1; r.edges.forEach((e, i) => { const x = R.look(e), f = flags(e), bad = (f & 1024) || cls(e) === 7 || x.unchecked || (!o.offroad && x.night); if(!bad) on = true; else if(on){ if(f & 1024) unchecked++; else if(!o.offroad && (f & 512)) nightBad++; else unchecked++ } if(on && (f & 2048)) priv++; if(x.blocked && i < last) gates++;
        const w = g.ways[x.way], fwd = w.some((v, j) => j >= 3 && v === x.from && w[j+1] === x.to); if(((f & 1) && !(f & 4) && !fwd) || ((f & 2) && !(f & 4) && fwd && !w.some((v, j) => j >= 3 && v === x.to && w[j+1] === x.from))) wrong++ }) }
    const quick = Math.min(...rs.map(r => r.duration)), p = rs.find(r => r.primary), f = rs.find(r => r.kind === 'fast') || p; if(p.duration > quick + 120.5) late++; L0 += f.mainLights; L1 += p.mainLights; saved += p.duration - quick; main += p.mainPct }
  ok(n >= 100 && none === 0, `${n} trips across Camden, Islington, Holloway and Finsbury Park all found a way (${none} didn't), slowest ${slow} ms`);
  ok(!unchecked && !priv, `never back onto an unchecked or private way once on a checked one (${unchecked}, ${priv})`); ok(!nightBad, `no canal or park when switched off (${nightBad})`);
  ok(!wrong && !gates, `never the wrong way up a one-way, or through a shut gate (${wrong}, ${gates})`);
  ok(!late, `the pick is always within 2 minutes of the quickest (${late} weren't); costs ${Math.round(saved / n)} s on average, ${Math.round(main / n)}% main road`); ok(L1 < L0, `fewer main-road lights: ${(L1 / n).toFixed(1)} a trip, down from ${(L0 / n).toFixed(1)}`);
  const close = (d, r, s) => { const q = R.sun(new Date(d)), m = x => (x / 6e4) % 1440, t = x => +x.slice(0, 2) * 60 + +x.slice(3); return Math.abs(m(q.rise) - t(r)) < 4 && Math.abs(m(q.set) - t(s)) < 4 };
  ok(close('2026-12-22T12:00Z', '08:04', '15:53') && close('2026-06-21T12:00Z', '03:43', '20:21') && close('2026-03-20T00:10Z', '06:03', '18:14'), 'London sunrise and sunset, winter, summer and spring');
  // the towpath between Camden and Angel: used by day where it helps, never when off
  const day = R.routes({lat:51.5407, lon:-.1412}, {lat:51.5343, lon:-.1190}, {shift:true, ms:6, mainSig:30, mainSave:0, offroad:true}), dark = R.routes({lat:51.5407, lon:-.1412}, {lat:51.5343, lon:-.1190}, {shift:true, ms:6, mainSig:30, mainSave:0, offroad:false}), np = L => Math.round(Math.max(...L.map(r => r.edges.reduce((s, e) => s + (R.look(e).night ? R.look(e).len : 0), 0))));
  ok(day && dark && np(day) > 200 && np(dark) === 0, `Regent's Canal, Camden to King's Cross: ${np(day)} m of towpath or park by day, ${np(dark)} m when off`);
}
/* ---------- blocked streets, her own shortcuts, and parks that shut before you're there ---------- */
{ const a = {lat:51.555, lon:-.117}, b = {lat:51.538, lon:-.099}, o = {shift:true, ms:5.6, alts:3, mainSig:30, mainSave:0}, r = R.routes(a, b, o)[0], hav = (p, q) => Math.hypot((p[0] - q[0]) * 69150, (p[1] - q[1]) * 111195), at = (r, m) => { const c = r.geometry.coordinates; let w = 0; for(let i = 1; i < c.length; i++){ const l = hav(c[i-1], c[i]); if(w + l >= m) return [c[i-1][0] + (c[i][0] - c[i-1][0]) * (m - w) / l, c[i-1][1] + (c[i][1] - c[i-1][1]) * (m - w) / l]; w += l } return c[c.length-1] };
  let hit = 0, n = 0, near = 0, slowest = 0; for(let m = 60; m < r.distance - 200; m += 150){ const x = R.segAhead(r, m); if(!x) continue; n++; R.setBlocks([x]); const h = at(r, m), h2 = at(r, m + 3), brg = (Math.atan2((h2[0] - h[0]) * .623, h2[1] - h[1]) * 180 / Math.PI + 360) % 360, t0 = Date.now();
    for(const g of [brg, null]){ const q = R.routes({lon:h[0], lat:h[1]}, b, {...o, brg:g})[0]; slowest = Math.max(slowest, Date.now() - t0); if(q.geometry.coordinates.slice(1).some((c, i) => { const p = q.geometry.coordinates[i], L = hav(p, c) || 1, k = Math.max(0, Math.min(1, ((x.p[0] - p[0]) * 69200 * (c[0] - p[0]) * 69200 + (x.p[1] - p[1]) * 110540 * (c[1] - p[1]) * 110540) / L / L)); return hav([p[0] + (c[0] - p[0]) * k, p[1] + (c[1] - p[1]) * k], x.p) < 1 })) hit++ }
    if(hav(h, x.p) < 4) near++; }
  ok(n > 10 && !hit, `blocked just ahead, moving or stopped at the gate: ${n} spots tried, still sent through ${hit}`); ok(!near && slowest < 1500, `the block is ahead of you, not under you; new route in ${slowest} ms at most`);
  const x = R.segAhead(r, r.distance / 2); R.setBlocks([{...x, seg:'gone-0-0'}]); ok(R.stats().blocked === 1, 'a block on a street the map has redrawn goes by its spot'); R.setBlocks([]); ok(R.routes(a, b, o)[0].edges.join() === r.edges.join(), 'block taken off: the old route is back');
  const door = {lon:x.p[0], lat:x.p[1]}; R.setBlocks([x]); const d = R.routes(a, door, o); ok(d && d[0].toDoor < 60, `a door on a blocked street can still be reached (bike left ${d[0].toDoor} m away)`); R.setBlocks([]);
  ok(R.segAt(x.p)?.seg.split('-').slice(0, 2).sort().join() === x.seg.split('-').slice(0, 2).sort().join(), 'a finger on the street finds the same street');
  // a shortcut across a block that takes a long way round
  const s1 = {lat:51.5612, lon:-.0925}, s2 = {lat:51.5617, lon:-.0838}, way = R.routes(s1, s2, {...o, shut:true})[0], L = {a:way.geometry.coordinates[1], b:way.geometry.coordinates[way.geometry.coordinates.length-2]}; ok(R.canLink(L.a, L.b), 'both ends of a shortcut join the map'); R.setLinks([L]);
  const cut = R.routes(s1, s2, {...o, shut:true})[0], back = R.routes(s2, s1, {...o, shut:true})[0]; ok(cut.shortcuts === 1 && !cut.unproven && cut.duration < way.duration && back.shortcuts === 1, `her own shortcut is used straight away, both ways (${Math.round(way.duration)} s, now ${Math.round(cut.duration)})`); R.learn([]); ok(R.routes(s1, s2, {...o, shut:true})[0].shortcuts === 1, 'and still there after learning'); R.setLinks([]);
  // one Artemis spotted itself: only after three rides
  const A = [-.09355, 51.56329], B = [-.09616, 51.56413], P = c => ({lon:c[0], lat:c[1]}), home = {lat:51.5552, lon:-.1168}, full = k => { const out = [], lead = R.routes(home, P(A), o)[0].geometry.coordinates, tail = R.routes(P(B), home, o)[0].geometry.coordinates; let t = 1e12 + k * 1e8, last = null; for(const c of [...lead, A, B, ...tail]){ if(last){ const l = hav(last, c), m = Math.ceil(l / 8); for(let i = 1; i <= m; i++){ t += l / m / 5.5 * 1000; out.push([last[0] + (c[0] - last[0]) * i / m, last[1] + (c[1] - last[1]) * i / m, t]) } } last = c } return out };
  const got = k => { const q = R.learn(Array.from({length:k}, (_, i) => full(i))), r = R.routes(P(A), P(B), {...o, alts:0})[0]; return {n:q.shortcuts, main:r.shortcuts, unproven:r.unproven} }, g1 = got(1), g2 = got(2), g3 = got(3); ok(g1.n > 0 && !g1.main && !g2.main, `a shortcut ridden once or twice isn't in the main route (${g1.n} spotted)`); ok(g3.main > 0 && !g3.unproven, 'ridden three times, it is'); R.learn([]);
  // Clissold Park shuts while you're on the way
  const W = {lat:51.5612, lon:-.0925}, E = {lat:51.5617, lon:-.0838}, day = R.routes(W, E, {...o, alts:0})[0], late = R.routes(W, E, {...o, alts:0, dusk:5})[0]; ok(day.shutPark && !late.shutPark, 'a park that shuts before you get there is ridden round');
  const c1 = {lat:51.5407, lon:-.1412}, c2 = {lat:51.5343, lon:-.1190}, night = r => r.edges.reduce((s, e) => s + (R.look(e).night ? R.look(e).len : 0), 0); ok(night(R.routes(c1, c2, {...o, alts:0, dusk:-1, offroad:true})[0]) === 0, 'and so is a towpath that would be dark by then'); }
process.exit(fails ? 1 : 0);

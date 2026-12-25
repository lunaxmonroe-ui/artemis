// Builds Artemis's own street map for routing: every road, path, cut-through and steps in the zone + commute,
// saved as pack/graph.json so Artemis can work out routes on the phone instead of asking busy public servers.
// Run by .github/workflows/graph.yml every week (and whenever this file changes).
import {writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {BIKE, whyNot, oneWay, barrierShut, turnRule, bikeCrossing} from './cycle-rules.mjs';

const CELL = 0.04;
const MAIN_AREA = {w:-0.170, s:51.515, e:-0.035, n:51.618}; // same area as the zone pack: what pack/graph.json (the main app) covers
const AREA = {w:-0.188, s:51.509, e:-0.035, n:51.618};      // what's fetched, and what pack/graph-next.json covers: about 1 km past the edges of N7, N1, N4, N5, NW1 and E8 (NW1 runs right up to the old west edge)
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const PAD = 0.003;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const HW = '^(trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|service|road|busway|pedestrian|footway|path|cycleway|steps|bridleway|track)$';
const MAIN = /^(trunk|primary|secondary)(_link)?$/;
const ROUGH = /^(sett|cobblestone|unhewn_cobblestone|gravel|fine_gravel|unpaved|dirt|ground|grass|compacted|pebblestone|mud|sand|earth|woodchips)$/;
const YES = /^(yes|designated|permissive|destination)$/;
const NO = /^(no|private)$/;
const WALK_BARRIER = /^(stile|turnstile|full-height_turnstile|kissing_gate|swing_gate)$/; // get off and lift/push the bike through

// classes (index = code): speed factors live in router.js
// 0 main, 1 tertiary, 2 residential, 3 service/living street, 4 cycleway, 5 path/track (bike ok), 6 footway/pedestrian (walk), 7 steps (walk)
function classOf(t){
  const h = t.highway;
  if(MAIN.test(h)) return 0;
  if(/^tertiary/.test(h)) return 1;
  if(/^(unclassified|residential|road|busway)$/.test(h)) return 2;
  if(/^(service|living_street)$/.test(h)) return 3;
  if(h === 'cycleway') return 4;
  if(/^(path|bridleway|track)$/.test(h)) return 5;
  if(/^(pedestrian|footway)$/.test(h)) return 6;
  if(h === 'steps') return 7;
  return 2;
}
// flags: 1 oneway forward, 2 oneway backward, 4 bikes may ride both ways, 8 rough surface, 16 bikes not allowed (walk the bike), 32 unlit, 64 roundabout
function flagsOf(t, cls){
  let f = 0;
  const ow = t.oneway, rb = t.junction === 'roundabout' || t.junction === 'circular';
  if(ow === 'yes' || ow === '1' || ow === 'true' || (rb && ow !== 'no')) f |= 1;
  if(ow === '-1' || ow === 'reverse') f |= 2;
  if(rb) f |= 64;
  const cw = [t.cycleway, t['cycleway:left'], t['cycleway:right'], t['cycleway:both']].join(' ');
  if(t['oneway:bicycle'] === 'no' || /opposite/.test(cw) || t['cycleway:left:oneway'] === 'no' || t['cycleway:right:oneway'] === 'no' || t['cycleway:both:oneway'] === 'no') f |= 4;
  if(ROUGH.test(t.surface || '') || /^(bad|very_bad|horrible|very_horrible)$/.test(t.smoothness || '')) f |= 8;
  const b = t.bicycle || '';
  if(b === 'no' || b === 'dismount' || b === 'use_sidepath') f |= 16;
  else if(cls === 6 && !YES.test(b)) f |= 16;          // footways/pedestrian streets: walk unless bikes are allowed
  else if(cls === 5 && !b && t.foot === 'designated' && t.highway === 'path' && t.segregated !== 'yes') f |= 16; // UK footpaths
  if(cls === 7) f |= 16;
  if(t.lit === 'no') f |= 32;
  return f;
}
function usable(t){
  if(t.area === 'yes') return false;
  if(/^(sidewalk|crossing|traffic_island)$/.test(t.footway || '')) return false; // pavements alongside roads: the road itself is the way
  if(/^(parking_aisle|drive-through|emergency_access)$/.test(t.service || '')) return false;
  if(t.indoor === 'yes' || t.level && +t.level < 0 && t.tunnel !== 'yes') return false;
  const acc = t.access || '', bike = t.bicycle || '', foot = t.foot || '';
  if(NO.test(acc) && !YES.test(bike) && !YES.test(foot)) return false;
  if(NO.test(foot) && NO.test(bike)) return false;
  if(t.highway === 'construction' || t.construction) return false;
  return true;
}

async function ask(q){
  for(let round = 0; round < 4; round++){
    for(const url of SERVERS){
      try{
        const r = await fetch(url, {method:'POST', body:'data=' + encodeURIComponent(q), headers:{'Content-Type':'application/x-www-form-urlencoded', 'User-Agent':'Artemis street graph (personal bike map)'}, signal:AbortSignal.timeout(240000)});
        if(!r.ok){ console.log('  ', new URL(url).host, r.status); continue }
        const d = await r.json(); if(d.remark && /error|timed out|runtime/i.test(d.remark)){ console.log('  ', new URL(url).host, d.remark.slice(0, 80)); continue }
        return d;
      }catch(e){ console.log('  ', new URL(url).host, e.name || e.message) }
      await sleep(5000);
    }
    await sleep(30000 * (round + 1));
  }
  throw new Error('all servers failed');
}
const query = bb => `[out:json][timeout:200][maxsize:536870912];
way["highway"~"${HW}"](${bb})->.w;
.w out body qt;
node(w.w)->.n;
.n out skel qt;
node.n["highway"="traffic_signals"];out tags;
node.n["barrier"];out tags;`;

const ways = new Map(), nodes = new Map(), signals = new Set(), barriers = new Map();
const x0 = Math.floor(AREA.w / CELL), x1 = Math.floor(AREA.e / CELL), y0 = Math.floor(AREA.s / CELL), y1 = Math.floor(AREA.n / CELL);
let failed = 0;
for(let x = x0; x <= x1; x++) for(let y = y0; y <= y1; y++){
  const w = Math.max(AREA.w, x * CELL) - PAD, s = Math.max(AREA.s, y * CELL) - PAD, e = Math.min(AREA.e, (x + 1) * CELL) + PAD, n = Math.min(AREA.n, (y + 1) * CELL) + PAD;
  if(w >= e || s >= n) continue;
  const bb = [s, w, n, e].map(v => v.toFixed(4)).join(',');
  console.log(`cell ${x}_${y}`);
  let d; try{ d = await ask(query(bb)) }catch(err){ console.log('  failed'); failed++; continue }
  let nw = 0, nn = 0;
  for(const el of d.elements || []){
    if(el.type === 'way'){ if(!ways.has(el.id)){ ways.set(el.id, el); nw++ } }
    else if(el.type === 'node'){
      if(el.lat != null){ if(!nodes.has(el.id)){ nodes.set(el.id, [el.lon, el.lat]); nn++ } }
      else if(el.tags){ if(el.tags.highway === 'traffic_signals') signals.add(el.id); if(el.tags.barrier) barriers.set(el.id, el.tags) }
    }
  }
  console.log(`  ${nw} ways, ${nn} nodes`);
  await sleep(8000);
}
if(failed){
  // never publish a map with holes in it: keep last week's
  if(existsSync('pack/graph.json')){ console.log(`${failed} cells failed, keeping last week's graph`); process.exit(0) }
  throw new Error(failed + ' cells failed and there is no previous graph');
}

// parks that are locked at night: a route through one at 5am ends at a locked gate. From opening hours on the map,
// plus the ones the councils say they lock (Islington's locked-parks list, Hackney's Clissold and Springfield, Waterlow, Highgate Wood)
const LOCKED = /^(arlington square|battishill street|biddestone park|caledonian park|colebrooke row|compton terrace|dalmeny park|dartmouth park|duncan terrace|elthorne park|foxham gardens|gillespie park|graham street|granville square|isledon (road )?garden|islington green|joseph grimaldi|king square|kinloch gardens|landseer gardens?|rosemary gardens|whittington park|clissold park|springfield park|abney park|waterlow park|highgate wood|victoria park|haggerston park)/i;
const parks = [];
try{
  const bb = [AREA.s, AREA.w, AREA.n, AREA.e].map(v => v.toFixed(4)).join(',');
  const d = await ask(`[out:json][timeout:180];(nwr["leisure"~"^(park|garden|nature_reserve)$"]["name"](${bb});nwr["landuse"="cemetery"](${bb}););out geom;`);
  for(const el of d.elements || []){
    const t = el.tags || {}, oh = t.opening_hours || '';
    if(!(LOCKED.test(t.name || '') || (oh && !/24\/7/.test(oh)) || t.landuse === 'cemetery')) continue;
    const rings = el.geometry ? [el.geometry] : (el.members || []).filter(m => m.role !== 'inner' && m.geometry).map(m => m.geometry);
    for(const g of rings) if(g.length > 3) parks.push({name:t.name || 'cemetery', c:g.map(q => [q.lon, q.lat]), x0:Math.min(...g.map(q => q.lon)), x1:Math.max(...g.map(q => q.lon)), y0:Math.min(...g.map(q => q.lat)), y1:Math.max(...g.map(q => q.lat))});
  }
  console.log(`${parks.length} park areas locked at night: ${[...new Set(parks.map(q => q.name))].join(', ').slice(0, 1500)}`);
}catch(e){ console.log('parks: failed') }
const shutAt = (lon, lat) => parks.some(q => { if(lon < q.x0 || lon > q.x1 || lat < q.y0 || lat > q.y1) return false; let inR = false; for(let i = 0, j = q.c.length - 1; i < q.c.length; j = i++){ const [xi, yi] = q.c[i], [xj, yj] = q.c[j]; if((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inR = !inR } return inR });

// banned turns (no left, no right, no U-turn, only straight on) that apply to bikes
const bans = [], bans2 = []; let turnsOk = false;
try{
  const bb = [AREA.s, AREA.w, AREA.n, AREA.e].map(v => v.toFixed(4)).join(',');
  const d = await ask(`[out:json][timeout:180];rel["type"="restriction"](${bb});out body;`);
  turnsOk = true;
  for(const el of d.elements || []){ const t = el.tags || {}, k = t.restriction || '';
    { const k2 = turnRule(t), f = el.members.find(m => m.role === 'from' && m.type === 'way'), v = el.members.find(m => m.role === 'via' && m.type === 'node'), o = el.members.find(m => m.role === 'to' && m.type === 'way'); if(k2 && f && v && o) bans2.push([k2, f.ref, v.ref, o.ref]) }
    if(!/^(no|only)_/.test(k) || /bicycle/.test(t.except || '')) continue;
    const f = el.members.find(m => m.role === 'from' && m.type === 'way'), v = el.members.find(m => m.role === 'via' && m.type === 'node'), o = el.members.find(m => m.role === 'to' && m.type === 'way');
    if(f && v && o) bans.push([k, f.ref, v.ref, o.ref]) }
  console.log(`${bans.length} banned turns`);
}catch(e){ console.log('banned turns: failed') }

// never publish a map that has lost its banned turns or its locked parks: keep last week's, for both apps
if((bans.length < 100 || bans2.length < 100 || !parks.length) && existsSync('pack/graph.json')){ console.log(`only ${bans.length} banned turns and ${parks.length} locked parks came back, keeping last week's graph`); process.exit(0) }

// signed cycle routes (Cycleways, Quietways, local cycle routes) = the ways other riders use. One small extra request;
// if it fails the graph is still published, just without these flags this week.
const cycWays = new Set();
try{
  const bb = [AREA.s, AREA.w, AREA.n, AREA.e].map(v => v.toFixed(4)).join(',');
  const d = await ask(`[out:json][timeout:120];rel["route"="bicycle"](${bb});way(r);out ids;`);
  for(const el of d.elements || []) if(el.type === 'way') cycWays.add(el.id);
  console.log(`${cycWays.size} ways on signed cycle routes`);
}catch(e){ console.log('cycle routes: failed, skipping this week') }

// keep the ways that are usable, and the nodes they use
const idx = new Map(), N = [], names = [], nameIdx = new Map(), W = [];
const nid = id => { let i = idx.get(id); if(i == null){ const c = nodes.get(id); if(!c) return -1; i = N.length / 2; idx.set(id, i); N.push(Math.round(c[0] * 1e6), Math.round((c[1] - 51) * 1e6)) } return i };
const nm = t => { const s = t.name || t.ref || ''; if(!s) return -1; let i = nameIdx.get(s); if(i == null){ i = names.length; names.push(s); nameIdx.set(s, i) } return i };
let skipped = 0;
for(const w of ways.values()){
  const t = w.tags || {}; if(!usable(t)){ skipped++; continue }
  if(!(w.nodes || []).some(id => { const c = nodes.get(id); return c && c[0] > MAIN_AREA.w - PAD && c[0] < MAIN_AREA.e + PAD && c[1] > MAIN_AREA.s - PAD && c[1] < MAIN_AREA.n + PAD })) continue; // the wider strip is only for the test app
  const ids = (w.nodes || []).map(nid);
  // split where a node is missing (outside every cell): keep the joined-up pieces
  let run = [];
  const cls = classOf(t), mid = nodes.get((w.nodes || [])[Math.floor((w.nodes || []).length / 2)]);
  const shut = cls >= 2 && mid && !/24\/7/.test(t.opening_hours || '') && (shutAt(mid[0], mid[1]) || /\d/.test(t.opening_hours || ''));
  const fl = flagsOf(t, cls) | (cycWays.has(w.id) ? 128 : 0) | (shut ? 256 : 0), n = nm(t); // 128 = on a signed cycle route, 256 = inside a park that's locked at night
  const flush = () => { if(run.length > 1) W.push([cls, fl, n, ...run]); run = [] };
  for(const i of ids){ if(i < 0) flush(); else run.push(i) }
  flush();
}
const sig = [...signals].map(id => idx.get(id)).filter(i => i != null);
const bar = [...barriers].filter(([, t]) => WALK_BARRIER.test(t.barrier) && t.bicycle !== 'yes').map(([id]) => idx.get(id)).filter(i => i != null);
const blk = [...barriers].filter(([, t]) => /^(gate|lift_gate)$/.test(t.barrier) && (NO.test(t.access || '') || t.locked === 'yes') && !YES.test(t.foot || '') && !YES.test(t.bicycle || '')).map(([id]) => idx.get(id)).filter(i => i != null);
// banned turns as [k, node before, junction, node after]: k 0 = not allowed, 1 = the only way allowed
const res = [];
for(const [k, f, v, o] of bans){
  const fw = ways.get(f)?.nodes, tw = ways.get(o)?.nodes, V = idx.get(v); if(!fw || !tw || V == null) continue;
  const adj = ns => ns.flatMap((id, i) => id === v ? [ns[i-1], ns[i+1]] : []).filter(x => x != null).map(id => idx.get(id)).filter(x => x != null);
  for(const a of adj(fw)) for(const b of adj(tw)) if(a !== b || /u_turn/.test(k)) res.push([/^only/.test(k) ? 1 : 0, a, V, b]);
}
mkdirSync('pack', {recursive:true});
const out = {v:1, built:new Date().toISOString(), area:MAIN_AREA, scale:1e6, lat0:51, nodes:N, ways:W, names, sig, bar, blk, res};
writeFileSync('pack/graph.json', JSON.stringify(out));
console.log(`done: ${W.length} ways, ${N.length / 2} nodes, ${names.length} names, ${sig.length} signals, ${bar.length} walk barriers, ${blk.length} locked gates, ${res.length} banned turns, ${W.filter(w => w[1] & 256).length} ways shut at night, ${skipped} ways skipped`);


/* ---------- the test app's own file: pack/graph-next.json ----------
   Same streets, stricter rules (tools/cycle-rules.mjs). pack/graph.json above is what the main app reads and isn't changed by any of this.
   Flags as above, plus 512 = canal towpath or park (daylight only), 1024 = not checked for cycling (only ever used to get out of a place you're already in), 2048 = private.
   If any part of it can't be fetched, last week's file is kept: a missing rule must never open a way up. */
try{
  if(!turnsOk || !parks.length) throw new Error('turns or locked parks missing');
  const bb = [AREA.s, AREA.w, AREA.n, AREA.e].map(v => v.toFixed(4)).join(',');
  const green = (await ask(`[out:json][timeout:180];(nwr["leisure"~"^(park|nature_reserve|common|recreation_ground)$"](${bb});nwr["leisure"="garden"]["name"](${bb});nwr["landuse"~"^(recreation_ground|cemetery)$"](${bb});nwr["natural"="heath"](${bb}););out geom;`)).elements || [];
  const water = (await ask(`[out:json][timeout:180];way["waterway"~"^(canal|river)$"](${bb});out geom;`)).elements || [];
  if(green.length < 100 || !water.length) throw new Error('parks or canals missing');
  const areas = [];
  for(const el of green){
    // big parks are drawn in several pieces: join them up into closed shapes
    const open = (el.geometry ? [el.geometry] : (el.members || []).filter(m => m.role !== 'inner' && m.geometry).map(m => m.geometry)).map(g => g.map(q => [q.lon, q.lat])), same = (a, b) => a[0] === b[0] && a[1] === b[1];
    while(open.length){ let c = open.pop(); while(!same(c[0], c[c.length-1])){ const e = c[c.length-1], i = open.findIndex(g => same(g[0], e) || same(g[g.length-1], e)); if(i < 0) break; const g = open.splice(i, 1)[0]; c = c.concat(same(g[0], e) ? g.slice(1) : g.reverse().slice(1)) }
      if(c.length > 3) areas.push({c, x0:Math.min(...c.map(q => q[0])), x1:Math.max(...c.map(q => q[0])), y0:Math.min(...c.map(q => q[1])), y1:Math.max(...c.map(q => q[1]))}) } }
  const inGreen = ([x, y]) => areas.some(q => { if(x < q.x0 || x > q.x1 || y < q.y0 || y > q.y1) return false; let inR = false; for(let i = 0, j = q.c.length - 1; i < q.c.length; j = i++){ const [xi, yi] = q.c[i], [xj, yj] = q.c[j]; if((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inR = !inR } return inR });
  const segs = water.flatMap(w => (w.geometry || []).slice(1).map((b, i) => [w.geometry[i].lon, w.geometry[i].lat, b.lon, b.lat]));
  const byWater = ([x, y]) => segs.some(s => { if(Math.min(s[1], s[3]) > y + .0003 || Math.max(s[1], s[3]) < y - .0003 || Math.min(s[0], s[2]) > x + .0004 || Math.max(s[0], s[2]) < x - .0004) return false;
    const ax = (s[0] - x) * 69200, ay = (s[1] - y) * 111000, ex = (s[2] - s[0]) * 69200, ey = (s[3] - s[1]) * 111000, L = ex*ex + ey*ey, k = L ? Math.max(0, Math.min(1, -(ax*ex + ay*ey) / L)) : 0; return Math.hypot(ax + k*ex, ay + k*ey) < 18 });
  const offRoad = (t, pts) => { if(/^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|road|busway)/.test(t.highway)) return false;
    if(t.towpath === 'yes' || /towpath|canal (walk|path)/i.test(t.name || '')) return true;
    const at = [.25, .5, .75].map(k => { const i = Math.min(pts.length - 2, Math.floor(k * (pts.length - 1))), f = k * (pts.length - 1) - i, a = pts[i], b = pts[i+1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f] });
    return at.filter(q => inGreen(q) || (t.highway !== 'service' && byWater(q))).length >= 2 };
  const ix = new Map(), N2 = [], W2 = [], nm2 = names.slice(), nmIx = new Map(names.map((x, i) => [x, i])), why = {}, km = {}; let crossings = 0;
  const id2 = id => { let i = ix.get(id); if(i == null){ const c = nodes.get(id); if(!c) return -1; i = N2.length / 2; ix.set(id, i); N2.push(Math.round(c[0] * 1e6), Math.round((c[1] - 51) * 1e6)) } return i };
  for(const w of ways.values()){
    const t = w.tags || {}; const cross = bikeCrossing(t); if(t.highway === 'steps' || !usable({...t, access:'', foot:'', ...(cross && {footway:''})})) continue; if(cross) crossings++;
    const cls = classOf(t), pts = (w.nodes || []).map(id => nodes.get(id)).filter(Boolean); if(pts.length < 2) continue;
    const no = whyNot(t), mid = pts[Math.floor(pts.length / 2)], off = offRoad(t, pts), foot = no && (cls >= 5 || /^(no|dismount)$/.test(t.bicycle || ''));
    const shut = cls >= 2 && !/24\/7/.test(t.opening_hours || '') && (shutAt(mid[0], mid[1]) || /\d/.test(t.opening_hours || ''));
    const fl = (flagsOf(t, cls) & (8 | 32 | 64)) | oneWay(t) | (foot ? 16 : 0) | (cycWays.has(w.id) ? 128 : 0) | (shut ? 256 : 0) | (off ? 512 : 0) | (no ? 1024 : 0) | (no === 'private' ? 2048 : 0);
    const len = pts.slice(1).reduce((s, q, i) => s + Math.hypot((q[0] - pts[i][0]) * 69200, (q[1] - pts[i][1]) * 111000), 0), k = t.highway + (no ? ': ' + no : off ? ': ok, daylight only' : ': ok'); why[k] = (why[k] || 0) + 1; km[k] = (km[k] || 0) + len / 1000;
    const s = t.name || t.ref || ''; let n = -1; if(s){ n = nmIx.get(s) ?? -1; if(n < 0){ n = nm2.length; nm2.push(s); nmIx.set(s, n) } }
    let run = []; const flush = () => { if(run.length > 1) W2.push([cls, fl, n, ...run]); run = [] };
    for(const i of (w.nodes || []).map(id2)){ if(i < 0) flush(); else run.push(i) } flush();
  }
  const has = i => i != null, blk2 = [...barriers].filter(([, t]) => barrierShut(t)).map(([id]) => ix.get(id)).filter(has);
  const bar2 = [...barriers].filter(([, t]) => t.barrier === 'swing_gate' && !BIKE.test(t.bicycle || '') && !barrierShut(t)).map(([id]) => ix.get(id)).filter(has), res2 = [];
  for(const [k, f, v, o] of bans2){ const fw = ways.get(f)?.nodes, tw = ways.get(o)?.nodes, V = ix.get(v); if(!fw || !tw || V == null) continue;
    const adj = ns => ns.flatMap((id, i) => id === v ? [ns[i-1], ns[i+1]] : []).filter(has).map(id => ix.get(id)).filter(has);
    for(const a of adj(fw)) for(const b of adj(tw)) if(a !== b || /u_turn/.test(k)) res2.push([/^only/.test(k) ? 1 : 0, a, V, b]) }
  writeFileSync('pack/graph-next.json', JSON.stringify({v:2, built:out.built, area:AREA, scale:1e6, lat0:51, nodes:N2, ways:W2, names:nm2, sig:[...signals].map(id => ix.get(id)).filter(has), bar:bar2, blk:blk2, res:res2}));
  console.log(`\ntest app: ${W2.length} ways, ${N2.length / 2} nodes, ${blk2.length} barriers shut to bikes, ${res2.length} banned turns, ${areas.length} parks, ${water.length} canal pieces, ${crossings} crossings bikes may ride over`);
  for(const k of Object.keys(why).sort()) console.log(`  ${k}: ${why[k]} (${km[k].toFixed(1)} km)`);
  const bc = {}; for(const [, t] of barriers){ const k = t.barrier + (barrierShut(t) ? ' shut' : ' open'); bc[k] = (bc[k] || 0) + 1 } console.log('  barriers', JSON.stringify(bc));
  // barriers shut to bikes on a way that's otherwise fine to ride: worth a look, one could be a modal filter that's tagged badly
  { const on = new Map(); for(const w of ways.values()) if(!whyNot(w.tags || {})) for(const id of w.nodes || []) if(barriers.has(id) && barrierShut(barriers.get(id))) on.set(id, w.tags);
    console.log(`  ${on.size} shut barriers on rideable ways:`); for(const [id, t] of on){ const c = nodes.get(id); console.log(`    ${c[1].toFixed(5)},${c[0].toFixed(5)} ${t.name || t.highway} ${JSON.stringify(barriers.get(id))}`) } }
}catch(e){ console.log('test app: ' + e.message + ', keeping last week\'s graph-next.json') }

// Builds pack/moped.json: the roads a moped may use, for next/router.js. Its own file, so the bicycle maps are never touched.
// Run by .github/workflows/moped.yml every week. If anything can't be fetched, last week's file is kept: a missing rule must never open a road up.
// Ways: [class, flags, name, ...points]. Flags: 1 one-way, 2 one-way backwards, 8 rough, 64 roundabout, 1024 shut to motors, 4096 only to get to a door, 8192 fast dual carriageway.
import {writeFileSync, readFileSync, existsSync} from 'node:fs'; import {road, nodeShut, turn, limit, fast} from './moped-rules.mjs';
const AREA = {w:-0.210, s:51.509, e:-0.035, n:51.626}, CELL = 0.045, PAD = 0.003; // her zones, plus Hampstead out to Finchley Road and the way home to New Southgate
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function ask(q){
  for(let round = 0; round < 4; round++){ for(const url of SERVERS){ try{
      const r = await fetch(url, {method:'POST', body:'data=' + encodeURIComponent(q), headers:{'Content-Type':'application/x-www-form-urlencoded', 'User-Agent':'Artemis street graph (personal map)'}, signal:AbortSignal.timeout(200000)});
      if(!r.ok){ console.log('  ', new URL(url).host, r.status); continue } const d = await r.json(); if(d.remark && /error|timed out|runtime/i.test(d.remark)){ console.log('  ', d.remark.slice(0, 80)); continue } return d.elements || [];
    }catch(e){ console.log('  ', new URL(url).host, e.name || e.message) } await sleep(4000) } await sleep(20000 * (round + 1)) }
  throw new Error('all servers failed') }
const HW = '^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|service|road|busway|pedestrian)$';
const box = [AREA.s, AREA.w, AREA.n, AREA.e].join(','), ways = new Map(), nodes = new Map(), signals = new Set(), stops = new Map();
for(let x = AREA.w; x < AREA.e - 1e-9; x += CELL) for(let y = AREA.s; y < AREA.n - 1e-9; y += CELL){
  const bb = [y - PAD, x - PAD, Math.min(AREA.n, y + CELL) + PAD, Math.min(AREA.e, x + CELL) + PAD].map(v => v.toFixed(4)).join(',');
  for(const el of await ask(`[out:json][timeout:170][maxsize:536870912];(way["highway"~"${HW}"](${bb});way["highway"~"^(footway|path|cycleway)$"]["name"](${bb}););out body qt;node(w)->.n;.n out skel qt;node.n["highway"="traffic_signals"];out tags;(node.n["barrier"];node.n["motor_vehicle"];node.n["vehicle"];node.n["access"];node.n["motorcycle"];node.n[~"^(motor_vehicle|vehicle|access):conditional$"~"."];);out tags;`)){
    if(el.type === 'way') ways.set(el.id, el); else if(el.lat != null) nodes.set(el.id, [el.lon, el.lat]); else if(el.tags){ if(el.tags.highway === 'traffic_signals') signals.add(el.id); if(nodeShut(el.tags)) stops.set(el.id, el.tags) } }
  console.log(`${bb}: ${ways.size} ways so far`); await sleep(5000) }
const rels = await ask(`[out:json][timeout:170];rel["type"~"^restriction"](${box});out body;`);
const green = await ask(`[out:json][timeout:170];(way["leisure"~"^(park|nature_reserve|common|recreation_ground|garden)$"](${box});relation["leisure"~"^(park|nature_reserve|common|recreation_ground)$"](${box});way["landuse"~"^(recreation_ground|cemetery)$"](${box});way["natural"="heath"](${box}););out geom;`);
if(ways.size < 10000 || rels.length < 300 || green.length < 100 || signals.size < 500) throw new Error(`too little data (${ways.size} ways, ${rels.length} turn rules, ${green.length} parks), nothing saved`);
const parks = green.flatMap(el => el.geometry ? [el.geometry] : (el.members || []).filter(m => m.role !== 'inner' && m.geometry && m.geometry.length > 3).map(m => m.geometry)).filter(g => g.length > 3).map(g => ({c:g, x0:Math.min(...g.map(q => q.lon)), x1:Math.max(...g.map(q => q.lon)), y0:Math.min(...g.map(q => q.lat)), y1:Math.max(...g.map(q => q.lat))}));
const inPark = ([x, y]) => parks.some(q => { if(x < q.x0 || x > q.x1 || y < q.y0 || y > q.y1) return false; let c = false; for(let i = 0, j = q.c.length - 1; i < q.c.length; j = i++){ const a = q.c[i], b = q.c[j]; if((a.lat > y) !== (b.lat > y) && x < (b.lon - a.lon) * (y - a.lat) / (b.lat - a.lat) + a.lon) c = !c } return c });
const MAIN = /^(motorway|trunk|primary|secondary)(_link)?$/, cls = h => MAIN.test(h) ? 0 : /^tertiary/.test(h) ? 1 : /^(unclassified|residential|road|busway)$/.test(h) ? 2 : /^(service|living_street)$/.test(h) ? 3 : h === 'cycleway' ? 4 : h === 'path' ? 5 : 6;
const ix = new Map(), N = [], W = [], names = [], nIx = new Map(), lim = [], times = [], sets = [], sIx = new Map(), tags = [], why = {};
const id = v => { let i = ix.get(v); if(i == null){ const c = nodes.get(v); if(!c) return -1; ix.set(v, i = N.length / 2); N.push(Math.round(c[0] * 1e6), Math.round((c[1] - 51) * 1e6)) } return i };
const put = (L, M, v) => { let i = M.get(v); if(i == null){ M.set(v, i = L.length); L.push(v) } return i }, KEEP = /^(highway|service|oneway|junction|access|vehicle|motor_vehicle|motorcycle|moped|motorroad|bicycle_road|cyclestreet|maxspeed|ref|towpath|area|bus)(:|$)/;
for(const w of ways.values()){ const t = w.tags || {}, r = road(t), pts = (w.nodes || []).map(v => nodes.get(v)).filter(Boolean); if(pts.length < 2) continue;
  if(!r.no && t.highway === 'service' && [.25, .5, .75].filter(k => inPark(pts[Math.floor(k * (pts.length - 1))])).length >= 2) r.no = 'in a park';
  const k = t.highway + (r.no ? ': ' + r.no : r.dest ? ': to a door only' : ': ok') + (r.fT || r.bT ? ', shut at times' : ''); why[k] = (why[k] || 0) + 1;
  const name = t.name || t.ref || ''; if(r.no && (!name || !/^(residential|unclassified|living_street|pedestrian|tertiary|footway|path|cycleway)/.test(t.highway))) continue; // shut ones are only kept for their name, so an address on one is still found
  const fl = r.f | (/^(sett|cobblestone|unhewn_cobblestone|gravel|unpaved)$/.test(t.surface || '') ? 8 : 0) | (t.junction === 'roundabout' || t.junction === 'circular' ? 64 : 0) | (r.no ? 1024 : 0) | (r.dest ? 4096 : 0) | (fast(t) ? 8192 : 0), T = Object.fromEntries(Object.entries(t).filter(([k]) => KEEP.test(k)));
  let run = []; const flush = () => { if(run.length > 1){ if(r.fT) times.push([W.length, 0, r.fT]); if(r.bT) times.push([W.length, 1, r.bT]); W.push([cls(t.highway), fl, name ? put(names, nIx, name) : -1, ...run]); lim.push(r.no ? 0 : limit(t)); tags.push(put(sets, sIx, JSON.stringify(T))) } run = [] };
  for(const v of (w.nodes || []).map(id)) if(v < 0) flush(); else run.push(v); flush() }
/* banned turns: [only, before, junction, after, times?], and ones that run along a short road in between: [only, before, ...points, after, times?] in long */
const res = [], long = []; let odd = 0; const has = v => ix.has(v), adj = (w, v) => (ways.get(w)?.nodes || []).flatMap((x, i, L) => x === v ? [L[i-1], L[i+1]] : []).filter(x => x != null && has(x)).map(x => ix.get(x));
for(const el of rels){ const r = turn(el.tags || {}); if(!r) continue; const M = role => el.members.filter(m => m.role === role), F = M('from').filter(m => m.type === 'way'), O = M('to').filter(m => m.type === 'way'), via = M('via'), only = /^only/.test(r.rule) ? 1 : 0;
  for(const f of F) for(const o of O){
    if(via.length === 1 && via[0].type === 'node'){ const v = via[0].ref; if(!has(v)) continue; for(const a of adj(f.ref, v)) for(const b of adj(o.ref, v)) if(a !== b || /u_turn/.test(r.rule)) res.push(r.T ? [only, a, ix.get(v), b, r.T] : [only, a, ix.get(v), b]) }
    else if(via.length && via.every(m => m.type === 'way')){ // follow the road in between from end to end
      const L = via.map(m => ways.get(m.ref)?.nodes), fn = ways.get(f.ref)?.nodes; if(L.some(x => !x) || !fn){ odd++; continue } let done = false;
      for(const s of [L[0][0], L[0][L[0].length-1]]){ if(!fn.includes(s)) continue; let c = [s], ok = true; for(const g of L){ const e = c[c.length-1]; if(g[0] === e) c = c.concat(g.slice(1)); else if(g[g.length-1] === e) c = c.concat(g.slice(0, -1).reverse()); else ok = false } if(!ok || !c.every(has) || !(ways.get(o.ref)?.nodes || []).includes(c[c.length-1])) continue;
        const e = c[c.length-1]; for(const a of adj(f.ref, s)) for(const b of adj(o.ref, e)) long.push([only, r.T || 0, a, ...c.map(v => ix.get(v)), b]); done = true } if(!done) odd++ }
    else odd++ } }
const open = W.filter(w => !(w[1] & 1024)).length; if(open < 8000 || res.length < 200) throw new Error(`only ${open} open roads and ${res.length} banned turns, nothing saved`);
if(existsSync('pack/moped.json')){ const old = JSON.parse(readFileSync('pack/moped.json')), was = old.official?.base || {open:old.ways.filter(w => !(w[1] & 1024)).length, res:old.res.length, times:old.times.length}; /* before the councils' closures went on top */ if(open < was.open * 0.8 || res.length < was.res * 0.7 || times.length < was.times * 0.6) throw new Error('much less than last week, nothing saved') }
const built = new Date().toISOString();
writeFileSync('pack/moped.json', JSON.stringify({v:1, motor:true, built, area:AREA, scale:1e6, lat0:51, nodes:N, ways:W, names, lim, times, sig:[...signals].filter(has).map(v => ix.get(v)), bar:[], blk:[...stops.keys()].filter(has).map(v => ix.get(v)), res, long}));
writeFileSync('tools/moped-tags.json', JSON.stringify({built, sets:sets.map(s => JSON.parse(s)), tags})); // the signs behind each road, so test-moped.mjs can check routes against them
console.log(`${W.length} roads (${open} open), ${N.length / 2} points, ${lim.filter((v, i) => v && !(W[i][1] & 1024)).length} with a speed limit, ${times.length} shut at times, ${[...stops.keys()].filter(has).length} barriers, ${res.length} banned turns (${res.filter(r => r[4]).length} at times), ${long.length} longer ones, ${odd} not understood`);
for(const k of Object.keys(why).sort()) console.log(`  ${k}: ${why[k]}`); const bc = {}; for(const t of stops.values()){ const k = t.barrier || 'sign'; bc[k] = (bc[k] || 0) + 1 } console.log('  barriers', JSON.stringify(bc));

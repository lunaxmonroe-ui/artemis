// Builds Artemis's own street map for routing: every road, path, cut-through and steps in the zone + commute,
// saved as pack/graph.json so Artemis can work out routes on the phone instead of asking busy public servers.
// Run by .github/workflows/graph.yml every week (and whenever this file changes).
import {writeFileSync, mkdirSync, existsSync} from 'node:fs';

const CELL = 0.04;
const AREA = {w:-0.170, s:51.515, e:-0.035, n:51.618}; // same area as the zone pack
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
  const ids = (w.nodes || []).map(nid);
  // split where a node is missing (outside every cell): keep the joined-up pieces
  let run = [];
  const cls = classOf(t), fl = flagsOf(t, cls) | (cycWays.has(w.id) ? 128 : 0), n = nm(t); // 128 = on a signed cycle route
  const flush = () => { if(run.length > 1) W.push([cls, fl, n, ...run]); run = [] };
  for(const i of ids){ if(i < 0) flush(); else run.push(i) }
  flush();
}
const sig = [...signals].map(id => idx.get(id)).filter(i => i != null);
const bar = [...barriers].filter(([, t]) => WALK_BARRIER.test(t.barrier) && t.bicycle !== 'yes').map(([id]) => idx.get(id)).filter(i => i != null);
const blk = [...barriers].filter(([, t]) => /^(gate|lift_gate)$/.test(t.barrier) && (NO.test(t.access || '') || t.locked === 'yes') && !YES.test(t.foot || '') && !YES.test(t.bicycle || '')).map(([id]) => idx.get(id)).filter(i => i != null);
mkdirSync('pack', {recursive:true});
const out = {v:1, built:new Date().toISOString(), area:AREA, scale:1e6, lat0:51, nodes:N, ways:W, names, sig, bar, blk};
writeFileSync('pack/graph.json', JSON.stringify(out));
console.log(`done: ${W.length} ways, ${N.length / 2} nodes, ${names.length} names, ${sig.length} signals, ${bar.length} walk barriers, ${blk.length} locked gates, ${skipped} ways skipped`);

// Builds Artemis's zone pack: every map detail Artemis uses, for the delivery zone + commute,
// saved as small files in pack/ so the app loads them from GitHub Pages instead of busy public servers.
// Run by .github/workflows/zone-pack.yml every week (or by hand from the Actions tab).
import {writeFileSync, mkdirSync, readdirSync, unlinkSync} from 'node:fs';

const MC = 0.02;                                     // cell size in degrees (same grid as Artemis's main-road squares)
const AREA = {w:-0.170, s:51.515, e:-0.035, n:51.618}; // Farringdon/Shoreditch/Hackney up to New Southgate, Camden/Chalk Farm across to Clapton
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const PAD = 0.002;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const ROUGH = /^(sett|cobblestone|unhewn_cobblestone|gravel|fine_gravel|unpaved|dirt|ground|grass|compacted|pebblestone|mud|sand|earth|woodchips)$/;
const LANE = /^(lane|opposite_lane|track|opposite_track|share_busway|opposite_share_busway)$/;
const BARRIER = /^(gate|lift_gate|kissing_gate|swing_gate|turnstile|stile|cycle_barrier|full-height_turnstile|bollard|block)$/;
const FOODA = /^(restaurant|fast_food|cafe|ice_cream)$/, FOODS = /^(supermarket|convenience|bakery|pastry|alcohol|greengrocer|deli|butcher)$/;
const MAIN = /^(trunk|primary|secondary)(_link)?$/;
const LITNO = /^(path|footway|cycleway|bridleway|track|steps|pedestrian|service|living_street|residential|unclassified)$/;
const busLane = t => /lane/.test((t.busway || '') + (t['busway:left'] || '') + (t['busway:right'] || '') + (t['busway:both'] || '')) || !!t['lanes:bus'];

function query(bb){
  const L = '^(lane|opposite_lane|track|opposite_track|share_busway|opposite_share_busway)$';
  return `[out:json][timeout:180][maxsize:268435456];
(
node["barrier"~"${BARRIER.source}"](${bb});
way["barrier"~"^(gate|lift_gate)$"](${bb});
node["entrance"](${bb});
way["building"]["name"](${bb});
way["leisure"="park"]["opening_hours"](${bb});
node["amenity"~"^(toilets|drinking_water)$"](${bb});
nwr["leisure"="playground"](${bb});
way["leisure"="pitch"]["sport"](${bb});
nwr["amenity"="motorcycle_parking"](${bb});
nwr["amenity"="bicycle_rental"](${bb});
node["highway"="traffic_signals"](${bb});
node["highway"="crossing"](${bb});
nwr["amenity"~"${FOODA.source}"]["name"](${bb});
nwr["shop"~"${FOODS.source}"]["name"](${bb});
);out center tags;
(
way["oneway"="yes"]["oneway:bicycle"="no"](${bb});
way["highway"]["busway"~"lane"](${bb});way["highway"]["busway:left"~"lane"](${bb});way["highway"]["busway:right"~"lane"](${bb});way["highway"]["busway:both"~"lane"](${bb});way["highway"]["lanes:bus"](${bb});
way["highway"]["surface"~"${ROUGH.source}"](${bb});
way["highway"~"${LITNO.source}"]["lit"="no"](${bb});
way["highway"]["smoothness"~"^(bad|very_bad|horrible|very_horrible|impassable)$"](${bb});
way["highway"~"${MAIN.source}"](${bb});
way["highway"="cycleway"](${bb});way["bicycle"="designated"]["highway"~"^(path|footway)$"](${bb});
way["cycleway"~"${L}"](${bb});way["cycleway:left"~"${L}"](${bb});way["cycleway:right"~"${L}"](${bb});way["cycleway:both"~"${L}"](${bb});
way["bus:lanes"~"designated"](${bb});
);out geom;
relation["route"="bicycle"]["ref"~"^(CS|C|Q) ?[0-9]+"](${bb});out geom(${bb});`;
}

// which Artemis loaders each element belongs to
function pointGroups(t, type){
  const g = [];
  if((type === 'node' && t.barrier && BARRIER.test(t.barrier)) || (type === 'way' && /^(gate|lift_gate)$/.test(t.barrier || '')) || (type === 'node' && t.entrance)
    || (type === 'way' && t.building && t.name) || (type === 'way' && t.leisure === 'park' && t.opening_hours) || (type === 'node' && /^(toilets|drinking_water)$/.test(t.amenity || ''))
    || t.leisure === 'playground' || (type === 'way' && t.leisure === 'pitch' && t.sport) || t.amenity === 'motorcycle_parking' || t.amenity === 'bicycle_rental') g.push('detail');
  if(t.amenity === 'motorcycle_parking' || t.amenity === 'bicycle_rental') g.push('hire');
  if(type === 'node' && (t.highway === 'traffic_signals' || t.highway === 'crossing')) g.push('roads');
  if(t.name && (FOODA.test(t.amenity || '') || FOODS.test(t.shop || ''))) g.push('food');
  return g;
}
function lineGroups(t){
  const g = [], cw = [t.cycleway, t['cycleway:left'], t['cycleway:right'], t['cycleway:both']].filter(Boolean);
  if((t.oneway === 'yes' && t['oneway:bicycle'] === 'no') || (t.highway && busLane(t))) g.push('roads');
  if(t.highway && (ROUGH.test(t.surface || '') || /^(bad|very_bad|horrible|very_horrible|impassable)$/.test(t.smoothness || '') || (t.lit === 'no' && LITNO.test(t.highway)))) g.push('surface');
  if(MAIN.test(t.highway || '')) g.push('main');
  if(t.highway === 'cycleway' || (t.bicycle === 'designated' && /^(path|footway)$/.test(t.highway || '')) || cw.some(v => LANE.test(v)) || (t.highway && busLane(t)) || /designated/.test(t['bus:lanes'] || '')) g.push('lanes');
  return g;
}
const DROP = /^(source|note|fixme|FIXME|check_date|survey|wikidata|wikipedia|wikimedia_commons|created_by|old_name|alt_name:|name:(?!en$)|not:|website|contact:|phone|email|fax|image|description|opening_hours:|payment:|diet:|fhrs:|ref:GB|brand:wiki|operator:wiki|network:wiki|level|indoor|start_date|mapillary|survey:date)/;
const tidy = t => { const o = {}; for(const [k, v] of Object.entries(t || {})) if(!DROP.test(k)) o[k] = v; return o };
const r6 = v => Math.round(v * 1e6) / 1e6;

async function ask(q){
  for(let round = 0; round < 4; round++){
    for(const url of SERVERS){
      try{
        const r = await fetch(url, {method:'POST', body:'data=' + encodeURIComponent(q), headers:{'Content-Type':'application/x-www-form-urlencoded', 'User-Agent':'Artemis zone pack (personal bike map)'}, signal:AbortSignal.timeout(200000)});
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

mkdirSync('pack', {recursive:true});
const cells = [], built = new Date().toISOString();
const x0 = Math.floor(AREA.w / MC), x1 = Math.floor(AREA.e / MC), y0 = Math.floor(AREA.s / MC), y1 = Math.floor(AREA.n / MC);
let failedCells = 0;
for(let x = x0; x <= x1; x++) for(let y = y0; y <= y1; y++){
  const w = x * MC - PAD, s = y * MC - PAD, e = (x + 1) * MC + PAD, n = (y + 1) * MC + PAD;
  const bb = [s, w, n, e].map(v => v.toFixed(4)).join(',');
  console.log(`cell ${x}_${y}`);
  let d; try{ d = await ask(query(bb)) }catch(err){ console.log('  skipped'); failedCells++; continue }
  const p = [], l = [], r = [];
  for(const el of d.elements || []){
    const t = tidy(el.tags);
    if(el.type === 'relation'){ if(el.members) r.push({id:el.id, tags:{ref:t.ref || '', route:t.route}, m:el.members.filter(m => m.type === 'way' && m.geometry).map(m => m.geometry.filter(Boolean).map(q => [r6(q.lat), r6(q.lon)]))}); continue }
    if(el.type === 'way' && el.geometry){ const g = lineGroups(t); if(g.length) l.push({type:'way', id:el.id, g, tags:t, geo:el.geometry.filter(Boolean).map(q => [r6(q.lat), r6(q.lon)])}); continue }
    const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon; if(lat == null) continue;
    const g = pointGroups(t, el.type); if(g.length) p.push({type:el.type, id:el.id, g, tags:t, lat:r6(lat), lon:r6(lon)});
  }
  writeFileSync(`pack/c_${x}_${y}.json`, JSON.stringify({x, y, built, p, l, r}));
  cells.push(`${x}_${y}`);
  console.log(`  ${p.length} points, ${l.length} lines, ${r.length} cycleways`);
  await sleep(8000);
}
if(!cells.length) throw new Error('nothing built');
// keep last week's file for any cell that failed this time
for(const f of readdirSync('pack')){ const m = f.match(/^c_(-?\d+_\d+)\.json$/); if(m && !cells.includes(m[1])){ const [x, y] = m[1].split('_').map(Number); if(x >= x0 && x <= x1 && y >= y0 && y <= y1) cells.push(m[1]); else unlinkSync('pack/' + f) } }
writeFileSync('pack/index.json', JSON.stringify({built, mc:MC, area:AREA, cells:cells.sort(), failed:failedCells}));
console.log(`done: ${cells.length} cells, ${failedCells} failed`);

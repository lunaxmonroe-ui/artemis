// Builds pack/greenways.json: traffic-free routes for the delivery zone + commute
// (canal and river towpaths, Parkland Walk-style greenways, and paths through parks where cycling is allowed),
// so Artemis can draw them boldly even when zoomed right out.
// Run by .github/workflows/greenways.yml (by hand) and every week as part of the zone pack.
import {writeFileSync, mkdirSync} from 'node:fs';

const AREA = {w:-0.170, s:51.515, e:-0.035, n:51.618}; // same area as the zone pack
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const bb = [AREA.s, AREA.w, AREA.n, AREA.e].join(',');
const HW = '^(cycleway|path|footway|bridleway|track)$';
const OK = '^(yes|designated|permissive)$';
const q = `[out:json][timeout:180];
(
  way["highway"~"${HW}"]["towpath"="yes"](${bb});
  way["highway"~"${HW}"]["name"~"towpath|parkland walk|greenway",i](${bb});
)->.named;
(
  way["leisure"~"^(park|nature_reserve|common|recreation_ground)$"](${bb});
  relation["leisure"~"^(park|nature_reserve|common|recreation_ground)$"](${bb});
);
map_to_area->.parks;
(
  way(area.parks)["highway"="cycleway"];
  way(area.parks)["highway"~"${HW}"]["bicycle"~"${OK}"];
)->.inpark;
way["waterway"~"^(canal|river)$"]["tunnel"!~"."]["layer"!~"^-"](${bb})->.ww;
way(around.ww:25)["highway"~"^(path|footway|cycleway|bridleway|track)$"]["footway"!~"^(sidewalk|crossing)$"]["cycleway"!~"^(sidewalk|crossing)$"]["path"!~"^(sidewalk|crossing)$"]->.bank;
(.named; .inpark; .bank; .ww;);
out tags geom;`;

async function ask(){
  for(let round = 0; round < 4; round++){
    for(const url of SERVERS){
      try{
        const r = await fetch(url, {method:'POST', body:'data=' + encodeURIComponent(q), headers:{'Content-Type':'application/x-www-form-urlencoded', 'User-Agent':'Artemis greenways (personal bike map)'}});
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

const d = await ask();
const els = d.elements || [];
// towpaths often aren't tagged as such: treat a path as a towpath if it runs right beside a canal or river
const water = els.filter(e => e.tags && /^(canal|river)$/.test(e.tags.waterway || '') && !e.tags.tunnel && !/^-/.test(e.tags.layer || '') && e.geometry).map(e => e.geometry);
const kx = Math.cos(51.56 * Math.PI / 180) * 111320, ky = 110540;
const near = (pts, lines, m) => { let hit = 0;
  for(const p of pts){ let ok = false;
    for(const L of lines){ for(const w of L){ const dx = (w.lon - p.lon) * kx, dy = (w.lat - p.lat) * ky; if(dx * dx + dy * dy < m * m){ ok = true; break } } if(ok) break }
    if(ok) hit++ }
  return pts.length > 0 && hit >= Math.ceil(pts.length * 0.6) };
const r5 = v => Math.round(v * 1e5) / 1e5;
const seen = new Set(), feats = [];
for(const e of els){
  const t = e.tags || {}; if(!t.highway || !e.geometry || seen.has(e.id)) continue; seen.add(e.id);
  const pts = e.geometry.filter(Boolean);
  const tow = t.towpath === 'yes' || /towpath/i.test(t.name || '') || near(pts.filter((_, i) => i % 3 === 0 || i === pts.length - 1), water, 30);
  const kind = tow ? 'tow' : /parkland walk|greenway/i.test(t.name || '') ? 'greenway' : 'park';
  feats.push({type:'Feature', properties:{k:kind, n:t.name || ''}, geometry:{type:'LineString', coordinates:pts.map(p => [r5(p.lon), r5(p.lat)])}});
}
if(feats.length < 20) throw new Error(`only ${feats.length} paths found, keeping last week's file`);
mkdirSync('pack', {recursive:true});
writeFileSync('pack/greenways.json', JSON.stringify({built:new Date().toISOString(), type:'FeatureCollection', features:feats}));
const c = k => feats.filter(f => f.properties.k === k).length;
console.log(`done: ${feats.length} paths (${c('tow')} towpath, ${c('greenway')} greenway, ${c('park')} park)`);

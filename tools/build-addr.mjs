// Builds pack/addr.json: every mapped house number, named block and flats entrance in the zone,
// so Artemis finds the exact building itself instead of waiting on busy public servers.
// Run by .github/workflows/addresses.yml every week.
// Format: {built, pcs:[postcode], streets:{name:[[number, lat, lon, pcIndex]]}, blocks:[[name, lat, lon, pcIndex]], flats:[[flats, lat, lon]]}
import {writeFileSync, readFileSync} from 'node:fs';

const STEP = 0.0225, AREA = {w:-0.170, s:51.515, e:-0.035, n:51.618}; // same area as the zone pack
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const sleep = ms => new Promise(r => setTimeout(r, ms));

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

const r6 = v => Math.round(v * 1e6) / 1e6;
const streets = {}, blocks = [], flats = [], pcs = [], pcIdx = new Map(), seen = new Set();
const pcOf = t => { const p = String(t['addr:postcode'] || t.postal_code || '').toUpperCase().trim(); if(!p) return -1; if(!pcIdx.has(p)){ pcIdx.set(p, pcs.length); pcs.push(p) } return pcIdx.get(p) };
let n = 0;
for(let x = AREA.w; x < AREA.e - 1e-9; x += STEP) for(let y = AREA.s; y < AREA.n - 1e-9; y += STEP){
  const bb = [y, x, Math.min(AREA.n, y + STEP), Math.min(AREA.e, x + STEP)].map(v => v.toFixed(4)).join(',');
  console.log(bb);
  const d = await ask(`[out:json][timeout:180][maxsize:268435456];(nwr["addr:housenumber"]["addr:street"](${bb});nwr["addr:housename"](${bb});way["building"]["name"](${bb});node["entrance"]["addr:flats"](${bb}););out center tags;`);
  for(const el of d.elements || []){
    const id = el.type + el.id; if(seen.has(id)) continue; seen.add(id);
    const t = el.tags || {}, lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon; if(lat == null) continue;
    if(t.entrance && t['addr:flats']) flats.push([t['addr:flats'], r6(lat), r6(lon)]);
    const pc = pcOf(t), nm = t['addr:housename'] || (t.building ? t.name : '');
    if(nm && /[a-z]{3}/i.test(nm)) blocks.push([nm, r6(lat), r6(lon), pc]);
    if(t['addr:housenumber'] && t['addr:street']){ (streets[t['addr:street']] ||= []).push([t['addr:housenumber'], r6(lat), r6(lon), pc]); n++ }
  }
  await sleep(6000);
}
let old = 0; try{ old = Object.values(JSON.parse(readFileSync('pack/addr.json')).streets).reduce((a, s) => a + s.length, 0) }catch(e){}
if(n < 1000 || n < old * 0.7) throw new Error(`only ${n} addresses (had ${old}), keeping the old file`);
writeFileSync('pack/addr.json', JSON.stringify({built:new Date().toISOString(), pcs, streets, blocks, flats}));
console.log(`${n} addresses on ${Object.keys(streets).length} streets, ${blocks.length} blocks, ${flats.length} flats entrances`);

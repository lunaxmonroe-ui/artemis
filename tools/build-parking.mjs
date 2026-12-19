// Builds pack/parking.json: every mapped cycle stand and motorcycle bay in the zone, so Artemis can say "parking on the left".
// Run by .github/workflows/parking.yml every week. Format: {built, spots:[[lat, lon, kind 0 cycle / 1 motorcycle, spaces, note]]}
import {writeFileSync, readFileSync} from 'node:fs';
const A = {w:-0.170, s:51.515, e:-0.035, n:51.618}, SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
async function ask(q){
  for(let round = 0; round < 4; round++){
    for(const url of SERVERS) try{
      const r = await fetch(url, {method:'POST', body:'data=' + encodeURIComponent(q), headers:{'Content-Type':'application/x-www-form-urlencoded', 'User-Agent':'Artemis zone pack (personal bike map)'}, signal:AbortSignal.timeout(200000)});
      if(!r.ok){ console.log(new URL(url).host, r.status); continue }
      const d = await r.json(); if(d.remark && /error|timed out/i.test(d.remark)){ console.log(d.remark.slice(0, 80)); continue } return d }catch(e){ console.log(new URL(url).host, e.message) }
    await new Promise(r => setTimeout(r, 20000 * (round + 1)));
  }
  throw new Error('all servers failed');
}
const bb = [A.s, A.w, A.n, A.e].join(','), d = await ask(`[out:json][timeout:180];(nwr["amenity"="bicycle_parking"](${bb});nwr["amenity"="motorcycle_parking"](${bb}););out center tags;`), spots = [];
for(const el of d.elements){ const t = el.tags || {}, lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon; if(lat == null) continue;
  if(/^(private|no|residents|permit)$/.test(t.access || '') || /^(lockers|building)$/.test(t.bicycle_parking || '')) continue; // not ones you can just use
  const note = [t.access === 'customers' ? 'customers only' : '', t.fee === 'yes' ? 'paid' : '', t.covered === 'yes' ? 'covered' : ''].filter(Boolean).join(', ');
  spots.push([Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6, t.amenity === 'motorcycle_parking' ? 1 : 0, parseInt(t.capacity) || 0, note]) }
let old = 0; try{ old = JSON.parse(readFileSync('pack/parking.json')).spots.length }catch(e){}
if(spots.length < 500 || spots.length < old * 0.7) throw new Error(`only ${spots.length} spots (had ${old}), keeping the old file`);
writeFileSync('pack/parking.json', JSON.stringify({built:new Date().toISOString(), spots}));
console.log(`${spots.filter(s => !s[2]).length} cycle stands, ${spots.filter(s => s[2]).length} motorcycle bays`);

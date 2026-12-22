// Builds pack/food.json: restaurants, takeaways, pubs and shared kitchens from the Food Standards Agency's hygiene list,
// for the ones OpenStreetMap doesn't have. Dark kitchens are on it, because every food business has to register where it cooks.
// Only kept when the address is found on a real building (address.js): never a postcode centre.
// Run by .github/workflows/addresses.yml after build-addr.mjs. By hand: node tools/build-food.mjs [folder of FHRS*.xml files]
// Contains Food Standards Agency data, Open Government Licence v3.0. Only next/ reads this file.
// Format: {built, places:[[name, '', lat, lon, number, street, postcode, kind, '']]} (same rows as pack/names.json)
import {createRequire} from 'node:module'; import {readFileSync, writeFileSync} from 'node:fs';
const need = createRequire(import.meta.url), A = need('../next/address.js'), R = need('../next/router.js'), N = need('../next/names.js');
const J = f => JSON.parse(readFileSync(new URL('../pack/' + f, import.meta.url)));
const COUNCILS = [502, 506, 508, 510, 512, 514, 519, 530, 533]; // Barnet, Camden, City, Enfield, Hackney, Haringey, Islington, Tower Hamlets, Westminster
const AREA = {w:-0.170, s:51.515, e:-0.035, n:51.618}; // same area as the zone pack
const KIND = [[/^Restaurant/, 'restaurant'], [/^Takeaway/, 'fast_food'], [/^Pub/, 'pub'], [/^Other catering/, 'catering'], [/^Retailers - super/, 'supermarket']];
const M = (a, b) => Math.hypot((a.lon - b.lon) * 69200, (a.lat - b.lat) * 110540), r6 = v => Math.round(v * 1e6) / 1e6;
const text = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const nice = s => { s = s.replace(/\s*\b(ltd|limited|plc|llp)\b\.?\s*$/i, '').trim(); return /[a-z]/.test(s) ? s : s.toLowerCase().replace(/(^|[\s(&\/-])([a-z])/g, (_, a, b) => a + b.toUpperCase()) };
const SURE = /^(exact|building|block|between)$/;

R.load(J('graph.json')); A.load(J('addr.json'), R.names(), R.lines);
const osm = N.index(J('names.json')), out = [], seen = new Set(); let inZone = 0, placed = 0, known = 0;
const place = (lines, pc) => { // the building this address is on, or null
  for(const l of lines){ const m = l.match(/(\d{1,4}[a-z]?(?:\s*[-–]\s*\d{1,4}[a-z]?)?)\s+([a-z][a-z .'’-]{3,})/i); if(!m) continue; const a = {num:m[1].replace(/\s/g, '').replace('–', '-'), street:m[2].replace(/\s+london\s*$/i, '').trim(), pc}, q = A.locate(a); if(q && SURE.test(q.how) && q.off <= 15) return {a, q} }
  for(const a of A.parseAll(lines.join('\n') + '\n' + pc)){ if(a.pc !== pc) continue; const q = A.locate(a); if(q && SURE.test(q.how) && q.off <= 15) return {a, q} }
  return null };
for(const c of COUNCILS){
  const xml = process.argv[2] ? readFileSync(`${process.argv[2]}/${c}.xml`, 'utf8') : await (async () => { const r = await fetch(`https://ratings.food.gov.uk/OpenDataFiles/FHRS${c}en-GB.xml`, {signal:AbortSignal.timeout(120000)}); if(!r.ok) throw new Error(`council ${c}: ${r.status}`); return r.text() })();
  let n = 0;
  for(const [, x] of xml.matchAll(/<EstablishmentDetail>([\s\S]*?)<\/EstablishmentDetail>/g)){
    const g = t => text((x.match(new RegExp('<' + t + '>([^<]*)<')) || [])[1] || ''), kind = (KIND.find(k => k[0].test(g('BusinessType'))) || [])[1], name = nice(g('BusinessName')), pc = g('PostCode').toUpperCase(), mid = pc && A.centre(pc);
    if(!kind || !mid || mid.lat < AREA.s || mid.lat > AREA.n || mid.lon < AREA.w || mid.lon > AREA.e || !/[a-z0-9]{2}/i.test(name) || /^\(/.test(name)) continue; inZone++;
    const lines = [1, 2, 3, 4].map(i => g('AddressLine' + i)).filter(l => l && N.key(l) !== N.key(name)), hit = place(lines, pc); if(!hit) continue; const {a, q} = hit;
    const lat = +g('Latitude'), lon = +g('Longitude'); if(lat && M(q, {lat, lon}) > 120) continue; // the agency puts it somewhere else: can't tell which is right
    placed++; const k = N.key(name), same = osm.find(z => Math.abs(z.x[2] - q.lat) < 0.0011 && M({lat:z.x[2], lon:z.x[3]}, q) < 120 && (z.k.includes(k) || (z.k.length > 3 && k.includes(z.k)))); if(same){ known++; continue }
    const id = k + '|' + q.lat.toFixed(4) + '|' + q.lon.toFixed(4); if(seen.has(id)) continue; seen.add(id); n++;
    out.push([name, '', r6(q.lat), r6(q.lon), a.num || '', nice(a.street || a.block || ''), pc, kind, '']) }
  console.log(`council ${c}: ${n} new places`);
}
if(out.length < 1000) throw new Error(`only ${out.length} places, keeping the old file`);
writeFileSync(new URL('../pack/food.json', import.meta.url), JSON.stringify({built:new Date().toISOString(), places:out}));
console.log(`${inZone} food places in the zone, ${placed} on a real building, ${known} already on the map, ${out.length} added`);

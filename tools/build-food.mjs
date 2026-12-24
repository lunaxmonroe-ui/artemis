// Builds pack/food.json: restaurants, takeaways, pubs and shared kitchens from the Food Standards Agency's hygiene list,
// for the ones OpenStreetMap doesn't have. Dark kitchens are on it, because every food business has to register where it cooks.
// Only kept when the address is found on a real building (address.js): never a postcode centre.
// Run by .github/workflows/addresses.yml after build-addr.mjs. By hand: node tools/build-food.mjs [folder of FHRS*.xml files]
// Contains Food Standards Agency data, Open Government Licence v3.0. Only next/ reads this file.
// Format: {built, places:[[name, '', lat, lon, number, street, postcode, kind, '']]} (same rows as pack/names.json)
// Also builds pack/food-more.json, same rows: places whose building isn't mapped, or that are past the edge of the zone pack. They sit on the agency's
// own pin, which is within 50 m of the door for about 19 in 20, so the app calls them approximate. The offer function doesn't use this file.
import {createRequire} from 'node:module'; import {readFileSync, writeFileSync} from 'node:fs';
const need = createRequire(import.meta.url), A = need('../next/address.js'), R = need('../next/router.js'), N = need('../next/names.js');
const J = f => JSON.parse(readFileSync(new URL('../pack/' + f, import.meta.url)));
const COUNCILS = [502, 506, 508, 510, 512, 514, 519, 530, 533]; // Barnet, Camden, City, Enfield, Hackney, Haringey, Islington, Tower Hamlets, Westminster
const AREA = {w:-0.170, s:51.515, e:-0.035, n:51.618}; // same area as the zone pack
const KIND = [[/^Restaurant/, 'restaurant'], [/^Takeaway/, 'fast_food'], [/^Pub/, 'pub'], [/^Other catering/, 'catering'], [/^Retailers - super/, 'supermarket']];
const WIDE = {w:-0.190, s:51.509, e:-0.035, n:51.626}; // Hampstead, the West End's north side, the City and the way home to New Southgate
const M = (a, b) => Math.hypot((a.lon - b.lon) * 69200, (a.lat - b.lat) * 110540), r6 = v => Math.round(v * 1e6) / 1e6;
const text = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const nice = s => { s = s.replace(/\s*\b(ltd|limited|plc|llp)\b\.?\s*$/i, '').trim(); return /[a-z]/.test(s) ? s : s.toLowerCase().replace(/(^|[\s(&\/-])([a-z])/g, (_, a, b) => a + b.toUpperCase()) };
const SURE = /^(exact|building|block|between)$/;

R.load(J('graph.json')); A.load(J('addr.json'), R.names(), R.lines);
const pcc = J('addr.json').pcc, osm = N.index(J('names.json')), more = [], out = [], seen = new Set(); let inZone = 0, placed = 0, known = 0;
const place = (lines, pc) => { // the building this address is on, or null
  for(const l of lines){ const m = l.match(/(\d{1,4}[a-z]?(?:\s*[-–]\s*\d{1,4}[a-z]?)?)\s+([a-z][a-z .'’-]{3,})/i); if(!m) continue; const a = {num:m[1].replace(/\s/g, '').replace('–', '-'), street:m[2].replace(/\s+london\s*$/i, '').trim(), pc}, q = A.locate(a); if(q && SURE.test(q.how) && q.off <= 15) return {a, q} }
  for(const a of A.parseAll(lines.join('\n') + '\n' + pc)){ if(a.pc !== pc) continue; const q = A.locate(a); if(q && SURE.test(q.how) && q.off <= 15) return {a, q} }
  return null };
const inside = (p, a) => p.lat >= a.s && p.lat <= a.n && p.lon >= a.w && p.lon <= a.e, wide = p => inside(p, WIDE) && !(p.lat < 51.535 && p.lon < AREA.w), count = {centre:0, away:0, nopin:0};
/* the agency's own pin, when it can be believed: not the middle of the postcode, and close to both the postcode and the street it names */
function rough(name, kind, lines, pc, pin){
  const c = pcc[pc], mid = c && {lat:c[0], lon:c[1]}; if(!mid || !wide(mid)) return; if(!pin.lat || !wide(pin)) return void count.nopin++;
  const off = M(pin, mid); if(off < 4) return void count.centre++; if(off > 300) return void count.away++;
  const L = lines.map(l => l.replace(/[\s,]*\blondon\b\s*$/i, '').trim()).filter(l => /[a-z]{3}/i.test(l)), m = L.map(l => l.match(/(?<!\b(?:unit|shop|kiosk|flat|suite|arch|stall|floor)\s)(?<![\w-])(\d{1,4}[a-z]?(?:\s*[-–]\s*\d{1,4}[a-z]?)?)\s+([a-z][a-z .'’-]{3,})$/i)).find(Boolean), street = nice(m ? m[2] : L.find(l => /\b(road|street|lane|place|square|avenue|row|yard|market|parade|walk|way|broadway|hill|terrace|gardens|centre|station)\b/i.test(l)) || L.find(l => !/^(unit|shop|kiosk|ground|first|basement|floor)\b/i.test(l)) || L[0] || ''); if(!street) return;
  const S = m ? R.lines(street).flat() : []; if(S.length && !S.some(q => M(pin, {lon:q[0], lat:q[1]}) < 150)) return void count.away++;
  more.push([name, '', r6(pin.lat), r6(pin.lon), m ? m[1].replace(/\s/g, '').replace('–', '-') : '', street, pc, kind, '']) }
for(const c of COUNCILS){
  const xml = process.argv[2] ? readFileSync(`${process.argv[2]}/${c}.xml`, 'utf8') : await (async () => { const r = await fetch(`https://ratings.food.gov.uk/OpenDataFiles/FHRS${c}en-GB.xml`, {signal:AbortSignal.timeout(120000)}); if(!r.ok) throw new Error(`council ${c}: ${r.status}`); return r.text() })();
  let n = 0;
  for(const [, x] of xml.matchAll(/<EstablishmentDetail>([\s\S]*?)<\/EstablishmentDetail>/g)){
    const g = t => text((x.match(new RegExp('<' + t + '>([^<]*)<')) || [])[1] || ''), kind = (KIND.find(k => k[0].test(g('BusinessType'))) || [])[1], name = nice(g('BusinessName')), pc = g('PostCode').toUpperCase(), mid = pc && A.centre(pc), pin = {lat:+g('Latitude'), lon:+g('Longitude')}, lines = [1, 2, 3, 4].map(i => g('AddressLine' + i)).filter(l => l && N.key(l) !== N.key(name));
    if(!kind || !pc || !/[a-z0-9]{2}/i.test(name) || /^\(/.test(name)) continue;
    if(!mid || mid.lat < AREA.s || mid.lat > AREA.n || mid.lon < AREA.w || mid.lon > AREA.e) { rough(name, kind, lines, pc, pin); continue } inZone++;
    const hit = place(lines, pc); if(!hit){ rough(name, kind, lines, pc, pin); continue } const {a, q} = hit;
    if(pin.lat && M(q, pin) > 120) continue; // the agency puts it somewhere else: can't tell which is right
    placed++; const k = N.key(name), same = osm.find(z => Math.abs(z.x[2] - q.lat) < 0.0011 && M({lat:z.x[2], lon:z.x[3]}, q) < 120 && (z.k.includes(k) || (z.k.length > 3 && k.includes(z.k)))); if(same){ known++; continue }
    const id = k + '|' + q.lat.toFixed(4) + '|' + q.lon.toFixed(4); if(seen.has(id)) continue; seen.add(id); n++;
    out.push([name, '', r6(q.lat), r6(q.lon), a.num || '', nice(a.street || a.block || ''), pc, kind, '']) }
  console.log(`council ${c}: ${n} new places`);
}
if(out.length < 1000) throw new Error(`only ${out.length} places, keeping the old file`);
const have = new Map(); for(const x of [...J('names.json'), ...out]){ const k = Math.round(x[2] / 0.0025); (have.get(k) || have.set(k, []).get(k)).push([N.key(x[0]), {lat:x[2], lon:x[3]}]) }
const extra = more.filter(x => { const k = N.key(x[0]), p = {lat:x[2], lon:x[3]}, y = Math.round(p.lat / 0.0025); // the same name within 250 m is the same shop, and that one's pin is better
  if([y - 1, y, y + 1].some(j => (have.get(j) || []).some(([h, q]) => M(p, q) < 250 && (h.includes(k) || (h.length > 3 && k.includes(h)))))) return false; (have.get(y) || have.set(y, []).get(y)).push([k, p]); return true });
if(extra.length < 1000) throw new Error(`only ${extra.length} approximate places, keeping the old files`);
writeFileSync(new URL('../pack/food-more.json', import.meta.url), JSON.stringify({built:new Date().toISOString(), off:50, places:extra}));
console.log(`${extra.length} more at the agency's own pin (left out: ${count.centre} only at a postcode centre, ${count.away} too far from their street or postcode, ${count.nopin} with no pin)`);
writeFileSync(new URL('../pack/food.json', import.meta.url), JSON.stringify({built:new Date().toISOString(), places:out}));
console.log(`${inZone} food places in the zone, ${placed} on a real building, ${known} already on the map, ${out.length} added`);

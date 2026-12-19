// Builds pack/addr.json: every mapped house number, named block and flats entrance in the zone,
// so Artemis finds the exact building itself instead of waiting on busy public servers.
// Run by .github/workflows/addresses.yml every week.
// Format: {built, pcs:[postcode], streets:{name:[[number, lat, lon, pcIndex]]}, blocks:[[name, lat, lon, pcIndex]], flats:[[flats, lat, lon]]}
import {writeFileSync, readFileSync, mkdirSync, readdirSync} from 'node:fs';
import {execSync} from 'node:child_process';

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
/* numbers mapped without their street: the nearest named road is the street */
const G = JSON.parse(readFileSync('pack/graph.json')), cells = new Map(), CS = 0.001;
for(const w of G.ways){ if(w[0] > 3 || w[2] < 0) continue;
  for(let k = 3; k < w.length - 1; k++){ const a = [G.nodes[2*w[k]] / 1e6, G.lat0 + G.nodes[2*w[k]+1] / 1e6], b = [G.nodes[2*w[k+1]] / 1e6, G.lat0 + G.nodes[2*w[k+1]+1] / 1e6];
    for(let x = Math.floor((Math.min(a[0], b[0]) - 0.0006) / CS); x <= Math.floor((Math.max(a[0], b[0]) + 0.0006) / CS); x++) for(let y = Math.floor((Math.min(a[1], b[1]) - 0.0004) / CS); y <= Math.floor((Math.max(a[1], b[1]) + 0.0004) / CS); y++){ const q = x + ':' + y; if(!cells.has(q)) cells.set(q, []); cells.get(q).push([a, b, G.names[w[2]]]) } } }
function streetAt(lon, lat){ let best = null, bd = 35, second = 99; const k = 69200, K = 110540;
  for(const [a, b, n] of cells.get(Math.floor(lon / CS) + ':' + Math.floor(lat / CS)) || []){ const ax = (a[0]-lon)*k, ay = (a[1]-lat)*K, dx = (b[0]-a[0])*k, dy = (b[1]-a[1])*K, L = dx*dx + dy*dy, t = L ? Math.max(0, Math.min(1, -(ax*dx + ay*dy) / L)) : 0, d = Math.hypot(ax + t*dx, ay + t*dy);
    if(d < bd){ if(best && best !== n) second = bd; bd = d; best = n } else if(n !== best && d < second) second = d }
  return best && second - bd > 8 ? best : null } // too close to call between two streets: leave it out
let guessed = 0;
const places = []; // gyms, hotels, surgeries, offices: drop-offs people give by name
const streets = {}, blocks = [], flats = [], pcs = [], pcIdx = new Map(), seen = new Set();
const pcOf = t => { const p = String(t['addr:postcode'] || t.postal_code || '').toUpperCase().trim(); if(!p) return -1; if(!pcIdx.has(p)){ pcIdx.set(p, pcs.length); pcs.push(p) } return pcIdx.get(p) };
let n = 0;
for(let x = AREA.w; x < AREA.e - 1e-9; x += STEP) for(let y = AREA.s; y < AREA.n - 1e-9; y += STEP){
  const bb = [y, x, Math.min(AREA.n, y + STEP), Math.min(AREA.e, x + STEP)].map(v => v.toFixed(4)).join(',');
  console.log(bb);
  const d = await ask(`[out:json][timeout:180][maxsize:268435456];(nwr["addr:housenumber"]["addr:street"](${bb});nwr["addr:housename"](${bb});way["building"]["name"](${bb});nwr["addr:housenumber"][!"addr:street"](${bb});node["entrance"]["addr:flats"](${bb});nwr["leisure"~"^(fitness_centre|sports_centre)$"]["name"](${bb});nwr["tourism"~"^(hotel|hostel|guest_house|apartment)$"]["name"](${bb});nwr["amenity"~"^(hospital|clinic|doctors|dentist|pharmacy|school|college|university|library|police|community_centre|theatre|cinema|bank|post_office|student_accommodation)$"]["name"](${bb});nwr["office"]["name"](${bb}););out center tags;`);
  for(const el of d.elements || []){
    const id = el.type + el.id; if(seen.has(id)) continue; seen.add(id);
    const t = el.tags || {}, lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon; if(lat == null) continue;
    if(t.entrance && t['addr:flats']) flats.push([t['addr:flats'], r6(lat), r6(lon)]);
    const kind = t.leisure || t.tourism || t.office && 'office' || t.amenity; if(kind && t.name && /^(fitness_centre|sports_centre|hotel|hostel|guest_house|apartment|office|hospital|clinic|doctors|dentist|pharmacy|school|college|university|library|police|community_centre|theatre|cinema|bank|post_office|student_accommodation)$/.test(kind)) places.push([t.name, r6(lat), r6(lon), t['addr:housenumber'] || '', t['addr:street'] || '', t['addr:postcode'] || '', kind]);
    const pc = pcOf(t), nm = t['addr:housename'] || (t.building ? t.name : '');
    if(nm && /[a-z]{3}/i.test(nm)) blocks.push([nm, r6(lat), r6(lon), pc]);
    let st = t['addr:street'] || t['addr:place']; if(t['addr:housenumber'] && !st && (st = streetAt(lon, lat))) guessed++;
    if(t['addr:housenumber'] && st){ (streets[st] ||= []).push([t['addr:housenumber'], r6(lat), r6(lon), pc]); n++ }
  }
  await sleep(6000);
}
/* every postcode in the zone and its centre: Code-Point Open (Ordnance Survey, Open Government Licence) */
function toLatLon(E, N){ // British National Grid to GPS
  const a = 6377563.396, b = 6356256.909, F0 = 0.9996012717, p0 = 49 * Math.PI / 180, l0 = -2 * Math.PI / 180, N0 = -100000, E0 = 400000, e2 = 1 - b*b / (a*a), n = (a - b) / (a + b);
  let p = p0, M = 0; do{ p = (N - N0 - M) / (a * F0) + p; const d = p - p0, s = p + p0;
    M = b * F0 * ((1 + n + 1.25*n*n + 1.25*n**3) * d - (3*n + 3*n*n + 2.625*n**3) * Math.sin(d) * Math.cos(s) + (1.875*n*n + 1.875*n**3) * Math.sin(2*d) * Math.cos(2*s) - 35/24 * n**3 * Math.sin(3*d) * Math.cos(3*s)) }while(N - N0 - M >= 0.00001);
  const sp = Math.sin(p), cp = Math.cos(p), tp = Math.tan(p), nu = a * F0 / Math.sqrt(1 - e2*sp*sp), rho = a * F0 * (1 - e2) / (1 - e2*sp*sp) ** 1.5, eta = nu / rho - 1, d = E - E0;
  const la = p - tp / (2*rho*nu) * d**2 + tp / (24*rho*nu**3) * (5 + 3*tp**2 + eta - 9*tp**2*eta) * d**4, lo = l0 + d / (cp*nu) - d**3 / (6*cp*nu**3) * (nu/rho + 2*tp**2) + d**5 / (120*cp*nu**5) * (5 + 28*tp**2 + 24*tp**4);
  const N1 = a / Math.sqrt(1 - e2 * Math.sin(la)**2), x = N1 * Math.cos(la) * Math.cos(lo), y = N1 * Math.cos(la) * Math.sin(lo), z = (1 - e2) * N1 * Math.sin(la);
  const S = 1 - 20.4894e-6, sec = Math.PI / 648000, rx = 0.1502*sec, ry = 0.2470*sec, rz = 0.8421*sec;
  const X = 446.448 + S*x - rz*y + ry*z, Y = -125.157 + rz*x + S*y - rx*z, Z = 542.060 - ry*x + rx*y + S*z;
  const A = 6378137, E2 = 0.00669437999014, q = Math.hypot(X, Y); let L = Math.atan2(Z, q * (1 - E2)); for(let i = 0; i < 6; i++){ const v = A / Math.sqrt(1 - E2 * Math.sin(L)**2); L = Math.atan2(Z + E2 * v * Math.sin(L), q) }
  return [L * 180 / Math.PI, Math.atan2(Y, X) * 180 / Math.PI];
}
const pcc = {};
try{
  mkdirSync('/tmp/cpo', {recursive:true});
  execSync('curl -fsSL -o /tmp/cpo.zip "https://api.os.uk/downloads/v1/products/CodePointOpen/downloads?area=GB&format=CSV&redirect" && unzip -oq /tmp/cpo.zip -d /tmp/cpo');
  for(const f of readdirSync('/tmp/cpo/Data/CSV')) if(/^(n|e|nw|ec|wc|w|en)\.csv$/i.test(f)) for(const line of readFileSync('/tmp/cpo/Data/CSV/' + f, 'utf8').split(/\r?\n/)){
    const c = line.replace(/"/g, '').split(','); if(c.length < 4 || !+c[2]) continue; const [la, lo] = toLatLon(+c[2], +c[3]);
    if(lo < AREA.w - 0.02 || lo > AREA.e + 0.02 || la < AREA.s - 0.015 || la > AREA.n + 0.02) continue;
    const q = c[0].replace(/\s/g, ''); pcc[q.slice(0, -3) + ' ' + q.slice(-3)] = [Math.round(la * 1e5) / 1e5, Math.round(lo * 1e5) / 1e5] }
  console.log(`${Object.keys(pcc).length} postcodes, e.g. N7 9LY`, pcc['N7 9LY']);
}catch(e){ console.log('postcodes: failed', e.message); try{ Object.assign(pcc, JSON.parse(readFileSync('pack/addr.json')).pcc || {}) }catch(x){} }
let old = 0; try{ old = Object.values(JSON.parse(readFileSync('pack/addr.json')).streets).reduce((a, s) => a + s.length, 0) }catch(e){}
if(n < 1000 || n < old * 0.7) throw new Error(`only ${n} addresses (had ${old}), keeping the old file`);
writeFileSync('pack/addr.json', JSON.stringify({built:new Date().toISOString(), pcs, streets, blocks, flats, places, pcc}));
console.log(`${n} addresses (${guessed} given their nearest street) on ${Object.keys(streets).length} streets, ${blocks.length} blocks, ${flats.length} flats entrances, ${places.length} gyms, hotels, offices and other places`);

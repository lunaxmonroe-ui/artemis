// Builds pack/bays.json: where a moped can and can't stop, from TfL and the councils. Moped mode only.
// Run every week by .github/workflows/bays.yml. A source that can't be read keeps its rows from last week.
// node tools/build-bays.mjs [folder of saved downloads, for testing]
// {built, area, src:{id:{name, licence, date, bays:[[lat, lon, kind, banned, spaces, street, hours, price]], no:[[banned, why, lon, lat, lon, lat, ...]]}}}
//   kind: 0 motorcycle bay, 1 loading bay, 2 parking bay. banned: when you can't stop there, [[days, from, to], ...], 0 = always, [] = never. hours, price: words for the screen, '' = not known
import {readFileSync, writeFileSync, existsSync} from 'node:fs'; import {pathToFileURL} from 'node:url';
import {hours} from './filter-rules.mjs'; import {toLatLon} from './osgb.mjs';
export const A = {w:-0.21, s:51.509, e:-0.035, n:51.626}; // the same area as pack/moped.json
const inA = (lon, lat) => lon > A.w && lon < A.e && lat > A.s && lat < A.n, r5 = x => Math.round(x * 1e5) / 1e5;
const tidy = s => String(s || '').toLowerCase().replace(/(^|[\s(-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/'S\b/g, "'s").trim();
/* "Sat- Sun midnight-6am and 8pm-midnight" the way hours() reads it. 0 = always, or not clear */
export const when = s => hours(String(s || '').replace(/midnight\s*-/gi, '12am-').replace(/-\s*midnight/gi, '-11:59pm'));
/* the banned times, less the times an exemption lets you in */
export function less(ban, open){ let L = ban ? ban : [[127, 0, 1440]];
  for(const [d, a, b] of open) L = L.flatMap(([e, f, t]) => { const both = e & d; if(!both || a >= t || b <= f) return [[e, f, t]]; return [...(e & ~d ? [[e & ~d, f, t]] : []), ...(a > f ? [[both, f, a]] : []), ...(b < t ? [[both, b, t]] : [])] });
  return L }
/* one TfL kerb: is it a bay, and when can't you stop there? */
export function redRoute(p){ const type = p.ORDER_TYPE || '', pro = p.PROHIBITION || '', ex = String(p.EXEMPTION || ''), day = p.DAY_TIME;
  if(/^Borough|yellow box|^None$|^Red Route \/ Clearway Exemption/i.test(pro)) return null;
  if(/^Solo Motor/i.test(type)) return {kind:0, no:[], hours:'', max:''};
  const max = (/max (\d+ mins)/.exec(ex) || /(\d+ (?:mins|hours?)) No return/i.exec(ex) || [])[1] || '';
  if(/^(Loading|Parking)/i.test(type) && !/^Disabled|taxi|bus|ambulance|police|pick up/i.test(ex)){ const load = /^Loading/i.test(type), kind = load ? 1 : 2;
    if(/parking/i.test(pro)) return {kind, no:[], hours:'', max};
    const m = /^Except (.*?)(?:loading|parking)/i.exec(ex); if(m || /^Parking/i.test(ex)){ const w = (m ? m[1] : '').trim(), ban = day ? when(day) : 0; if(!w) return {kind, no:[], hours:'', max};
      const open = /pm-\d+am/i.test(w) || (w.match(/\d+[ap]m/g) || []).length !== 2 ? 0 : when(w); // overnight or two sets of times: not read, so it stays shut
      return {kind, no:open ? less(ban, open) : ban, hours:'', max} } }
  return {no:day ? when(day) : 0, why:/bus/i.test(type) ? 'Bus stop' : 'Red route'} }
/* the shape without points that don't matter */
export function thin(c, tol = 1.5){ const K = 110540, k = 111320 * Math.cos(51.56 * Math.PI / 180), P = c.map(q => [q[0] * k, q[1] * K]), keep = new Set([0, c.length - 1]);
  const go = (i, j) => { let m = 0, at = -1; const [ax, ay] = P[i], dx = P[j][0] - ax, dy = P[j][1] - ay, L = dx * dx + dy * dy; for(let q = i + 1; q < j; q++){ const t = L ? Math.max(0, Math.min(1, ((P[q][0] - ax) * dx + (P[q][1] - ay) * dy) / L)) : 0, d = Math.hypot(P[q][0] - ax - t * dx, P[q][1] - ay - t * dy); if(d > m){ m = d; at = q } } if(m > tol){ keep.add(at); go(i, at); go(at, j) } };
  if(c.length > 2) go(0, c.length - 1); return c.filter((q, i) => keep.has(i)) }
const parts = g => !g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiLineString' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0]) : [];
const mid = c => { let x0 = 9, x1 = -9, y0 = 99, y1 = 0; for(const [x, y] of c){ x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) } return [(x0 + x1) / 2, (y0 + y1) / 2] };
/* the middle of a line, along it: on a bend that's still at the kerb */
const half = c => { const L = c.slice(1).map((q, i) => Math.hypot((q[0] - c[i][0]) * .62, q[1] - c[i][1])); let t = L.reduce((a, b) => a + b, 0) / 2; for(let i = 0; i < L.length; i++){ if(L[i] >= t && L[i]) return [c[i][0] + (c[i+1][0] - c[i][0]) * t / L[i], c[i][1] + (c[i+1][1] - c[i][1]) * t / L[i]]; t -= L[i] } return c[0] };
const line = (T, why, c) => [T, why, ...thin(c).flatMap(q => [r5(q[0]), r5(q[1])])];
const today = new Date().toISOString().slice(0, 10), nice = d => d ? new Date(d).toISOString().slice(0, 10) : today;

/* ---------- each source: raw download in, rows out ---------- */
export const READ = {
  tfl(pages){ const bays = [], no = []; let date = 0; for(const x of pages.flatMap(d => d.features)){ const p = x.properties, q = redRoute(p); if(!q) continue; date = Math.max(date, +p.DATA_LAST_UPDATED || 0);
      for(const c of parts(x.geometry)){ if(!c.some(v => inA(v[0], v[1]))) continue; no.push(line(q.no, q.why || 'Red route', c)); if(q.kind != null){ const m = half(c); if(inA(...m)) bays.push([r5(m[1]), r5(m[0]), q.kind, q.no, 0, tidy(p.STREET_NAME || p.ROAD_NAME || ''), q.max ? 'Up to ' + q.max : '', q.kind === 0 ? '' : 'Free']) } } }
    return {date:nice(date), bays, no} },
  camden(rows){ const bays = []; let date = ''; for(const x of rows){ const t = String(x.restriction_type || '').toLowerCase(), kind = /solo motorcycles/.test(t) ? 0 : /^loading$/.test(t) ? 1 : null, lat = +x.latitude, lon = +x.longitude; if(kind == null || !inA(lon, lat)) continue;
      const e = /EV Motorcycle Bay: (£[\d.]+)/.exec(x.tariff || ''), g = /\/ Motorcycle Bay (£[\d.]+)/.exec(x.tariff || ''), max = x.maximum_stay && x.maximum_stay !== 'N/A' ? ', up to ' + x.maximum_stay : ''; date = date > x.last_uploaded ? date : x.last_uploaded;
      bays.push([r5(lat), r5(lon), kind, [], +x.parking_spaces || 0, x.road_name || '', tidy(x.times_of_operation === 'N/A' ? '' : x.times_of_operation) + max, e ? `Electric ${e[1]} a day${g ? `, petrol ${g[1]}` : ''}` : /^paid/.test(t) ? 'Paid' : '']) }
    return {date:nice(date), bays, no:[]} },
  city([mc, load, ban]){ const bays = [], no = [], say = s => String(s || '').replace(/,? except(?: a| for)? .*$| excluding .*$/i, '').replace(/Monday/g, 'Mon').replace(/Friday/g, 'Fri').replace(/Saturday/g, 'Sat').replace(/Sunday/g, 'Sun').replace(/ to (?=Fri|Sun|Sat)/g, '-').replace(/\b(at any) ?time/i, 'At any time');
    for(const [d, kind] of [[mc, 0], [load, 1]]) for(const x of d.features){ const p = x.properties; if(p.DATE_REVOKED && p.DATE_REVOKED < Date.now()) continue; for(const c of parts(x.geometry)){ const m = mid(c); if(inA(...m)) bays.push([r5(m[1]), r5(m[0]), kind, [], 0, p.STREET_NAME || '', say(p.PRESCRIBED_HOURS) + (/max stay (\d+ mins)/i.test(p.TIME_LIMIT || '') ? ', up to ' + /max stay (\d+ mins)/i.exec(p.TIME_LIMIT)[1] : ''), '']) } }
    for(const x of ban.features){ if(x.properties.DATE_REVOKED && x.properties.DATE_REVOKED < Date.now()) continue; for(const c of parts(x.geometry)) if(c.some(v => inA(v[0], v[1]))) no.push(line(when(x.properties.HOURS), 'No loading', c)) }
    return {date:today, bays, no} },
  hackney([d, inv]){ const bays = [], no = []; for(const x of [...d.features, ...inv.features]){ const p = x.properties, t = p.order_type, s = p.schedule_description_detail || ''; if((p.date_from || '').slice(0, 10) > today || (p.date_to && p.date_to.slice(0, 10) < today)) continue;
      const kind = /^Solo Motorcycle|^Inv - Motorcycle/i.test(s || t) || /Motorcycle/i.test(t) ? 0 : t === 'Other bays' && /^Loading bay/i.test(s) ? 1 : null, why = /^No Loading/i.test(t) ? 'No loading' : t === 'School Keep Clear' ? 'School Keep Clear' : t === 'Inv - Bus Cage' ? 'Bus stop' : t === 'Pedestrian Crossing' ? 'Crossing' : '';
      if((kind == null && !why) || /\bestate\b/i.test(p.street_name || '')) continue; // bays on an estate are the residents'
      for(const c of parts(x.geometry)){ if(kind != null){ const m = mid(c); if(inA(...m)) bays.push([r5(m[1]), r5(m[0]), kind, [], +p.no_of_spaces || 0, tidy(p.street_name), s.replace(/^(Loading bay|Solo Motorcycles Only)\s*/i, ''), '']) } else if(c.some(v => inA(v[0], v[1]))) no.push(line(/No loading|Keep Clear/.test(why) ? when(s.replace(/^(No loading|School Keep Clear)/i, '')) : 0, why, c)) } }
    return {date:today, bays, no} },
  westminster(rows){ const by = new Map(); let date = ''; for(const x of rows){ const [lat, lon] = toLatLon(+x.wcc_easting, +x.wcc_northing); if(!inA(lon, lat)) continue; const b = by.get(x.wcc_bay_id) || {n:0, lat:0, lon:0, kind:/MOTOR/.test(x.wcc_permit_type) ? 0 : 1, st:tidy(x.wcc_lsg_street_name)}; b.n++; b.lat += lat; b.lon += lon; by.set(x.wcc_bay_id, b); date = date > x.wcc_last_updated ? date : x.wcc_last_updated }
    return {date:nice(date), bays:[...by.values()].map(b => [r5(b.lat / b.n), r5(b.lon / b.n), b.kind, [], b.n, b.st, '', '']), no:[]} }
};
const TFL = o => 'https://services1.arcgis.com/YswvgzOodUvqkoCN/arcgis/rest/services/TfL_Red_Route_Controls/FeatureServer/1/query?where=1%3D1&geometry=' + [A.w, A.s, A.e, A.n].join() + '&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&outFields=*&f=geojson&orderByFields=OBJECTID&resultRecordCount=2000&resultOffset=' + o;
const CITY = n => `https://www.mapping.cityoflondon.gov.uk/arcgis/rest/services/INSPIRE/MapServer/${n}/query?where=1%3D1&outFields=*&outSR=4326&f=geojson`, HK = (t, q) => 'https://map2.hackney.gov.uk/geoserver/ows?service=WFS&version=1.1.0&request=GetFeature&outputFormat=application/json&srsName=EPSG:4326&typeName=parking:' + t + '&cql_filter=' + encodeURIComponent(q);
export const SRC = {
  tfl:{name:'TfL red routes', licence:'not confirmed', min:[150, 4000], get:async j => { const L = []; for(let o = 0; o < 40000; o += 2000){ const d = await j(TFL(o)); L.push(d); if(d.features.length < 2000 && !d.properties?.exceededTransferLimit) break } return L }},
  camden:{name:'Camden', licence:'Open Government Licence', min:[300, 0], get:j => j('https://opendata.camden.gov.uk/resource/7hiv-3r9k.json?$limit=30000&$select=restriction_type,parking_spaces,times_of_operation,maximum_stay,tariff,road_name,latitude,longitude,last_uploaded')},
  city:{name:'City of London', licence:'restricted', min:[50, 200], get:j => Promise.all([69, 71, 51].map(n => j(CITY(n))))},
  hackney:{name:'Hackney', licence:'not stated', min:[100, 800], get:j => Promise.all([j(HK('parking_order_published', "order_type IN ('Other bays','Solo Motorcycles Only','No Loading at any time','No loading','School Keep Clear','Pedestrian Crossing','Inv - Bus Cage')")), j(HK('inventory_parking_published', "order_type='Inv - Motorcycle Stand'"))])},
  westminster:{name:'Westminster', licence:'not stated', min:[60, 0], get:j => j("https://opendata.camden.gov.uk/resource/2579-98vt.json?$limit=5000&$where=wcc_permit_type%20in('MOTORCYCLE%20BAY','LOADING%20BAY')")}
};
async function main(dir){
  const file = 'pack/bays.json', old = existsSync(file) ? JSON.parse(readFileSync(file)) : {src:{}}, out = {built:new Date().toISOString(), area:A, src:{}}, notes = [];
  const j = async u => { let err; for(let i = 0; i < 3; i++){ try{ const r = await fetch(u, {headers:{'User-Agent':'Artemis zone pack (personal delivery map)'}, signal:AbortSignal.timeout(120000)}); if(!r.ok) throw new Error('status ' + r.status); const d = await r.json(); if(d.error) throw new Error(d.error.message || 'refused'); return d }catch(e){ err = e; await new Promise(ok => setTimeout(ok, 5000 * (i + 1))) } } throw err };
  await Promise.all(Object.entries(SRC).map(async ([id, s]) => { const was = old.src[id]; let got;
    try{ const raw = dir ? JSON.parse(readFileSync(`${dir}/${id}.json`)) : await s.get(j); got = READ[id](raw);
      if(got.bays.length < Math.max(s.min[0], (was?.bays.length || 0) * .7) || got.no.length < Math.max(s.min[1], (was?.no.length || 0) * .7)) throw new Error(`only ${got.bays.length} bays and ${got.no.length} kerbs`) }
    catch(e){ notes.push(`${s.name}: ${e.message}. ${was ? 'Kept the rows from ' + was.date : 'Nothing saved from before'}`); got = was }
    if(got) out.src[id] = {name:s.name, licence:s.licence, date:got.date, bays:got.bays, no:got.no} }));
  if(!Object.keys(out.src).length) throw new Error('nothing could be read, keeping the old file');
  /* bays on the public map, only where no official one is within 25 m */
  try{ const all = Object.values(out.src).flatMap(s => s.bays), P = JSON.parse(readFileSync('pack/parking.json')), k = 111320 * Math.cos(51.56 * Math.PI / 180);
    out.src.map = {name:'Public map', licence:'OpenStreetMap (ODbL)', date:P.built.slice(0, 10), no:[], bays:P.spots.filter(q => q[2] === 1 && !/customers/.test(q[4]) && inA(q[1], q[0]) && !all.some(b => Math.hypot((b[1] - q[1]) * k, (b[0] - q[0]) * 110540) < 25)).map(q => [r5(q[0]), r5(q[1]), 0, [], q[3], '', '', /paid/.test(q[4]) ? 'Paid' : ''])} }catch(e){ if(old.src.map) out.src.map = old.src.map }
  out.src = Object.fromEntries([...Object.keys(SRC), 'map'].filter(k => out.src[k]).map(k => [k, out.src[k]]));
  writeFileSync(file, JSON.stringify(out)); writeFileSync('docs/PARKING.md', report(out, notes));
  for(const s of Object.values(out.src)) console.log(`${s.name}: ${s.bays.filter(b => !b[2]).length} motorcycle, ${s.bays.filter(b => b[2] === 1).length} loading, ${s.bays.filter(b => b[2] === 2).length} parking bays, ${s.no.length} kerbs (${s.date})`); notes.forEach(n => console.log('! ' + n)) }
export function report(d, notes = []){ const n = (id, k) => d.src[id] ? d.src[id].bays.filter(b => b[2] === k).length || '–' : '–', row = (name, id, kerb, hrs, price) => `| ${name} | ${n(id, 0)} | ${n(id, 1)} | ${kerb} | ${hrs} | ${price} |`;
  return `# Moped parking: what's known\n\nMade by \`tools/build-bays.mjs\`, ${d.built.slice(0, 10)}. Signs always win.\n\n| Council | Motorcycle bays | Loading bays | No-stopping kerbs | Hours | Prices |\n|---|---|---|---|---|---|\n${[
    row('Camden', 'camden', 'red routes only', 'yes', 'motorcycle bays'), row('Hackney', 'hackney', 'yes', 'some', 'no'), row('City', 'city', 'yes', 'yes', 'no'), row('Westminster', 'westminster', 'red routes only', 'no', 'no'),
    ...['Islington', 'Haringey', 'Tower Hamlets', 'Barnet and Enfield'].map(c => `| ${c} | public map only | – | red routes only | no | no |`)].join('\n')}\n\nTfL's red routes cover every council: ${d.src.tfl ? d.src.tfl.no.length : 0} kerbs, ${n('tfl', 1)} loading bays, ${n('tfl', 2)} parking bays and ${n('tfl', 0)} motorcycle bays. The public map adds ${d.src.map ? d.src.map.bays.length : 0} motorcycle bays that no official list has.\n\nYellow lines aren't included: loading is often allowed on them, but not always, so Artemis says "check signs". Councils' car pay bays are left out, because the data doesn't say a moped can use them.\n\n## Sources\n\n${Object.values(d.src).map(s => `- **${s.name}**: ${s.date}. Licence: ${s.licence}`).join('\n')}\n${notes.length ? '\n## Problems this time\n\n' + notes.map(x => '- ' + x).join('\n') + '\n' : ''}` }
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);

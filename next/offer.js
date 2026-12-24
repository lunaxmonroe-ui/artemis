/* Offers: reads an Uber Eats offer card and says take it or skip it, by Luna's rules. Used by the £ button and, later, the offer Shortcut.
   Never guesses: anything it can't read or place comes back as ok:null, "check it yourself". Also loads in Node. */
(function(root){
'use strict';
const O = {}, KX = 69200, KY = 110540;
O.RULES = {ride:3.5, perHour:12, minPay:3, climb:25}; // ride: £ for every 10 minutes of riding, to the pickup and on to the door. perHour: with the waiting as well, so a slow job doesn't slip through
// and the drop-off has to be in the zone or just outside it, however short the trip. climb: metres gained in the steepest 1 km. In the zone it's 24 or less on the rides tried; Dartmouth Park Hill and Crouch Hill are 26 or more

/* her work zone. North edge stops at the foot of Dartmouth Park Hill, Highgate Hill and Crouch Hill */
O.ZONE = [[-0.1366,51.5664],[-0.1335,51.5668],[-0.1290,51.5695],[-0.1235,51.5718],[-0.1195,51.5718],[-0.1166,51.5703],[-0.1050,51.5705],[-0.0905,51.5748],[-0.0722,51.5660],[-0.0680,51.5560],[-0.0660,51.5460],
[-0.0700,51.5360],[-0.0705,51.5260],[-0.0720,51.5215],[-0.0760,51.5200],[-0.0880,51.5185],[-0.0960,51.5170],[-0.1050,51.5160],[-0.1115,51.5190],[-0.1180,51.5240],
[-0.1290,51.5262],[-0.1365,51.5300],[-0.1460,51.5360],[-0.1530,51.5400],[-0.1585,51.5440],[-0.1555,51.5482],[-0.1490,51.5530],[-0.1400,51.5563],[-0.1380,51.5572],[-0.1380,51.5645],[-0.1366,51.5664]];
O.inZone = (p, Z = O.ZONE) => { let c = false; for(let i = 0, j = Z.length - 1; i < Z.length; j = i++){ const a = Z[i], b = Z[j]; if((a[1] > p.lat) !== (b[1] > p.lat) && p.lon < (b[0] - a[0]) * (p.lat - a[1]) / (b[1] - a[1]) + a[0]) c = !c } return c };

/* just outside it: flat, busy with food places and next to the zone, so a drop there still has another job at the end. Measured: mostly 36 or more shops within 400 m, under 20 m of climb in any 1 km from Holloway.
   Harringay Green Lanes; Clapton, Hackney, London Fields, Bethnal Green, Whitechapel; Bloomsbury, Fitzrovia, Holborn; and, picked by Luna from a map, Seven Sisters and South Tottenham; Homerton and Victoria Park; Marylebone. Crouch End, Highgate and Belsize Park are too steep, Gospel Oak too quiet, Wood Green a long ride back */
O.AREAS = [
{id:'harringay', name:'Harringay', z:[[-0.1050,51.5705],[-0.1050,51.5850],[-0.0935,51.5850],[-0.0905,51.5748],[-0.1050,51.5705]]},
{id:'hackney', name:'Hackney to Whitechapel', z:[[-0.0680,51.5560],[-0.0660,51.5575],[-0.0580,51.5605],[-0.0500,51.5580],[-0.0500,51.5400],[-0.0530,51.5340],[-0.0530,51.5185],[-0.0760,51.5185],[-0.0760,51.5200],[-0.0720,51.5215],[-0.0705,51.5260],[-0.0700,51.5360],[-0.0660,51.5460],[-0.0680,51.5560]]},
{id:'holborn', name:'Bloomsbury to Holborn', z:[[-0.1365,51.5300],[-0.1420,51.5315],[-0.1445,51.5285],[-0.1465,51.5245],[-0.1445,51.5188],[-0.1230,51.5180],[-0.1115,51.5180],[-0.1115,51.5190],[-0.1180,51.5240],[-0.1290,51.5262],[-0.1365,51.5300]]},
{id:'sevensisters', name:'Seven Sisters', z:[[-0.0905,51.5748],[-0.0935,51.5850],[-0.0790,51.5885],[-0.0660,51.5885],[-0.0665,51.5770],[-0.0722,51.5660],[-0.0905,51.5748]]},
{id:'homerton', name:'Homerton', z:[[-0.0500,51.5580],[-0.0395,51.5515],[-0.0375,51.5310],[-0.0530,51.5305],[-0.0530,51.5340],[-0.0500,51.5400],[-0.0500,51.5580]]},
{id:'marylebone', name:'Marylebone', z:[[-0.1465,51.5245],[-0.1580,51.5252],[-0.1585,51.5185],[-0.1445,51.5188],[-0.1465,51.5245]]}];
/* what a rider would call the part of town a drop is in: the nearest of these, said out loud with the offer */
O.TOWN = [['Holloway',51.5555,-.1165],['Lower Holloway',51.5515,-.1150],['Archway',51.5655,-.1345],['Upper Holloway',51.5625,-.1290],['Tufnell Park',51.5567,-.1380],['Finsbury Park',51.5642,-.1065],['Stroud Green',51.5715,-.1130],['Crouch Hill',51.5710,-.1180],['Crouch End',51.5795,-.1235],['Hornsey',51.5870,-.1190],['Highgate',51.5715,-.1470],['Manor House',51.5705,-.0960],['Arsenal',51.5575,-.1050],['Highbury',51.5530,-.0980],['Highbury Corner',51.5460,-.1035],['Barnsbury',51.5410,-.1120],['Caledonian Road',51.5480,-.1185],['Canonbury',51.5455,-.0925],['Newington Green',51.5515,-.0850],['Essex Road',51.5405,-.0960],['Angel',51.5325,-.1055],['Upper Street',51.5385,-.1025],['Pentonville',51.5318,-.1135],["King's Cross",51.5310,-.1220],['Coal Drops Yard',51.5365,-.1255],['Euston',51.5280,-.1330],['Bloomsbury',51.5225,-.1265],["Gray's Inn Road",51.5245,-.1160],['Clerkenwell',51.5235,-.1070],['Farringdon',51.5200,-.1050],['Holborn',51.5175,-.1180],['Old Street',51.5255,-.0880],['Barbican',51.5200,-.0960],['Shoreditch',51.5250,-.0780],['Hoxton',51.5320,-.0820],['De Beauvoir',51.5410,-.0810],['Haggerston',51.5375,-.0740],['Dalston',51.5465,-.0755],['Stoke Newington',51.5620,-.0760],['Clissold Park',51.5610,-.0880],['Clapton',51.5600,-.0580],['Hackney Central',51.5470,-.0560],['London Fields',51.5410,-.0600],['Bethnal Green',51.5275,-.0600],['Stamford Hill',51.5720,-.0730],['Camden Town',51.5392,-.1426],['Camden Road',51.5425,-.1330],['Kentish Town',51.5505,-.1405],['Gospel Oak',51.5550,-.1510],["Regent's Park",51.5260,-.1440],['Chalk Farm',51.5440,-.1535],['Belsize Park',51.5503,-.1642],['Hampstead',51.5565,-.1780],['Fitzrovia',51.5195,-.1385],['Soho',51.5135,-.1330],['Covent Garden',51.5125,-.1240],['Seven Sisters',51.5825,-.0750],['Harringay',51.5790,-.0985],['Wood Green',51.5975,-.1095],['Turnpike Lane',51.5900,-.1030],['Tottenham',51.5900,-.0700],['Muswell Hill',51.5905,-.1435],['City',51.5140,-.0900]];
O.town = p => { let b = '', bd = 1300; if(p) for(const [n, lat, lon] of O.TOWN){ const d = Math.hypot((p.lat - lat) * 110540, (p.lon - lon) * 69200); if(d < bd){ bd = d; b = n } } return b };
/* stations (from OpenStreetMap), for saying where a drop is: the street, then the nearest station when it's within 800 m, else the part of town: "Denmark Grove, near Angel station" */
O.STATION = [["Angel",51.53249,-0.10604],["Archway",51.56531,-0.13482],["Arsenal",51.55838,-0.10749],["Baker Street",51.52259,-0.15674],["Barbican",51.52018,-0.09863],["Belsize Park",51.55031,-0.16461],["Caledonian Road",51.54848,-0.11836],["Caledonian Road & Barnsbury",51.54355,-0.11489],["Cambridge Heath",51.53195,-0.05742],["Camden Road",51.54195,-0.13953],["Camden Town",51.53944,-0.1427],["Canonbury",51.54856,-0.09302],["Chalk Farm",51.54411,-0.15348],["Chancery Lane",51.51817,-0.11176],["Clapton",51.56165,-0.05686],["Crouch Hill",51.57143,-0.11687],["Dalston Junction",51.54528,-0.07497],["Dalston Kingsland",51.54819,-0.07605],["Drayton Park",51.55311,-0.10577],["Essex Road",51.54073,-0.09619],["Euston",51.52829,-0.13387],["Euston Square",51.52569,-0.13557],["Farringdon",51.51996,-0.10455],["Finsbury Park",51.56483,-0.10641],["Goodge Street",51.5206,-0.13436],["Gospel Oak",51.55549,-0.15158],["Great Portland Street",51.52381,-0.1437],["Hackney Central",51.54706,-0.05687],["Hackney Downs",51.54865,-0.06069],["Haggerston",51.53866,-0.07558],["Harringay",51.57756,-0.10527],["Harringay Green Lanes",51.57724,-0.09789],["Highbury & Islington",51.54637,-0.10365],["Highgate",51.57768,-0.14583],["Holborn",51.51711,-0.12007],["Holloway Road",51.55287,-0.11301],["Homerton",51.54708,-0.04312],["Hornsey",51.58632,-0.11168],["Hoxton",51.53159,-0.07565],["Kentish Town",51.55017,-0.13887],["Kentish Town West",51.54699,-0.14676],["King's Cross",51.53061,-0.12395],["Liverpool Street",51.51768,-0.08252],["London Fields",51.54105,-0.05777],["Manor House",51.57032,-0.0964],["Moorgate",51.51825,-0.08906],["Mornington Crescent",51.53406,-0.13809],["Old Street",51.52563,-0.08761],["Oxford Circus",51.51544,-0.14196],["Rectory Road",51.55911,-0.06862],["Russell Square",51.52305,-0.12425],["Seven Sisters",51.58247,-0.07493],["Shoreditch High Street",51.52325,-0.07447],["South Tottenham",51.58044,-0.07172],["Stamford Hill",51.57488,-0.07628],["Stoke Newington",51.56504,-0.07255],["Tottenham Court Road",51.51534,-0.13252],["Tufnell Park",51.5568,-0.13846],["Turnpike Lane",51.59015,-0.10274],["Upper Holloway",51.56347,-0.12965],["Warren Street",51.52472,-0.13853],["Whitechapel",51.51976,-0.06009]];
O.place = (p, street) => { if(!p) return ''; let s = '', sd = 800; for(const [n, lat, lon] of O.STATION){ const d = Math.hypot((p.lat - lat) * 110540, (p.lon - lon) * 69200); if(d < sd){ sd = d; s = n } } const town = O.town(p), at = s ? (sd < 200 ? 'by ' : 'near ') + s + ' station' : '';
  return street ? street + (at ? ', ' + at : town ? ', ' + town : '') : [town, at].filter(Boolean).join(', ') };
/* n: food places within 600 m. Manor House 37, Highbury Barn 49; Nag's Head 200, Angel 296. '' = in between */
O.bustle = n => n == null ? '' : n < 70 ? 'quiet area' : n >= 200 ? 'busy area' : '';
O.zoneOf = (p, rules) => { const R = rules || {}; return O.inZone(p, R.zone || O.ZONE) ? true : O.AREAS.some(a => !(R.off || []).includes(a.id) && O.inZone(p, a.z)) ? 'edge' : false }; // 'edge' = just outside: counts as in the zone

/* her own settings, from the phone or the cloud -> only what's usable and different from the usual. off: areas switched off. zone: moved corners, closed. climb 999 = any hill */
O.crosses = Z => { const c = (a, b, p) => Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])), n = Z.length - 1; for(let i = 0; i < n; i++) for(let j = i + 2; j < n; j++){ if(!i && j === n - 1) continue; const [a, b, d, e] = [Z[i], Z[i+1], Z[j], Z[j+1]]; if(c(a, b, d) !== c(a, b, e) && c(d, e, a) !== c(d, e, b)) return true } return false };
O.LIMITS = {ride:[1.5, 8, 0.25], perHour:[6, 30, 0.5], minPay:[0, 15, 0.5], climb:[10, 60, 5]}; // least, most, step
O.clean = r => { const o = {}; r = r && typeof r === 'object' ? r : {}; for(const [k, [lo, hi]] of Object.entries(O.LIMITS)){ const v = r[k]; if(typeof v === 'number' && ((v >= lo && v <= hi) || (k === 'climb' && v === 999)) && v !== O.RULES[k]) o[k] = v }
  const off = Array.isArray(r.off) ? O.AREAS.map(a => a.id).filter(id => r.off.includes(id)) : []; if(off.length) o.off = off;
  const Z = r.zone, n = Array.isArray(Z) ? Z.length : 0; if(n >= 4 && n <= 80 && Z.every(c => Array.isArray(c) && c.length === 2 && c[0] > -0.35 && c[0] < 0.1 && c[1] > 51.45 && c[1] < 51.66) && Z[0].join() === Z[n-1].join() && !O.crosses(Z) && JSON.stringify(Z) !== JSON.stringify(O.ZONE)) o.zone = Z; return o };

/* the card's text -> {pay, min, mi, orders, hidden, pickups, drop}. Map labels round the card are ignored: names are only taken from under the "min total" line */
const PC = /\b([A-Z]{1,2}\d[A-Z\d]?)\s+(\d[A-Z]{2})\b/i;
const fixPc = s => s.replace(/\b([A-Z]{1,2}[\dIl][A-Z\d]?\s+)O([A-Z]{2})\b/g, (m, a, b) => a + '0' + b).replace(/\b([A-Z]{1,2})[Il]([A-Z\d]?\s+\d[A-Z]{2})\b/g, (m, a, b) => a + '1' + b); // W1F often comes out as WIF, N1 0XY as NI OXY
const NOTE = /^\W*(?:\S{1,2}\s+)?(?:must verify (?:id|age)|(?:id|age) (?:check|verification)\b.*|return[- ]eligible(?: delivery)?|(?:drop.?o[ft]{1,2}|delivery) (?:photo|pin))\W*$/i; // Uber's notes under a restaurant, not another restaurant
const LOOK = {'З':3, 'з':3, 'О':0, 'о':0, 'O':0, 'б':6, 'Ч':4}; // Russian letters the iPhone sometimes reads instead of a digit, only ever put right after a £
/* is this an Uber offer at all? The floating button scans whatever is on the screen. 'yes': the minutes and miles, with Delivery, Confirm, or the pay and an address. 'part': some of a card. '': something else, whose text is never kept */
O.seen = text => { const L = String(text || '').split(/\n+/).map(l => l.trim()), head = L.some(l => l.length < 22 && /(?:^|\s)delivery\s*(?:\(\d\))?$/i.test(l)), go = L.some(l => /^confirm\W*$/i.test(l)), o = O.read(text), t = o.mi != null; return t && (head || go || (o.pay && o.drop)) ? 'yes' : t || head && go ? 'part' : '' };
O.read = text => {
  const L = String(text || '').replace(/£\s*[\dЗзОоOбЧ.,]+/g, m => m.replace(/[ЗзОоOбЧ]/g, c => LOOK[c])).split(/\n+/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean), all = L.join('\n');
  const T = /(?:([\dIl|]{1,2})?\s*(h(?:rs?|ours?)?)\b\.?\s*)?(?:(\d{1,3})\s*mins?\b\.?)?\s*\(?\s*\+?\s*(\d{1,2}(?:[.,]\d+)?)\s*mi\b/i, timed = l => { const m = T.exec(l); return m && (m[2] || m[3]) ? m : null }, at = L.findIndex(timed), t = at >= 0 ? timed(L[at]) : null, num = s => +s.replace(',', '.');
  const pays = [...(at >= 0 ? L.slice(0, at).join('\n') : all).matchAll(/£\s*(\d{1,3}[.,]\d\d)(?!\d)/g)], n = /\bdelivery\s*\((\d)\)/i.exec(all);
  const hrs = t && t[2] ? +String(t[1] || '').replace(/[Il|]/g, '1') || NaN : 0, mi = t ? num(t[4]) : null; let min = t ? hrs * 60 + +(t[3] || 0) : null; if(!(min > 0) || min < mi * 3) min = null; // an hour it can't read, or faster than 20 mph: misread, so never an answer
  let up = at - 1; while(up > 0 && up > at - 6 && !/[£\d]/.test(L[up]) && L[up].length <= 12 && !/\bdelivery\b/i.test(L[up])) up--; // scraps of map words from beside the card can land in between
  const whole = at > 0 && !pays.length ? /^\W*£\s*(\d{1,2})$/.exec(L[up]) : null; // "£3" on its own line above the minutes. If the pence were missed it only ever counts as less
  const odd = at > 1 && !pays.length && !whole && /\bdelivery\s*(?:\(\d\))?$/i.test(L[up-1] || '') ? /^(?:\W{0,2}|[EeFf]\s?)(\d{1,2}[.,]\d\d)$/.exec(L[up]) : null; // the £ read as a dot or a letter: only right under the "Delivery" heading, where nothing but the pay goes
  const o = {pay:pays.length ? num(pays[pays.length - 1][1]) : whole ? +whole[1] || null : odd ? num(odd[1]) || null : null, min, mi, orders:n ? +n[1] : 1, hidden:0, pickups:[], drop:''}; // the last £ before the minutes: a banner above the card can have one too
  if(L.slice(0, at < 0 ? L.length : at).some(l => /\badd a delivery\b/i.test(l))) o.extra = true; // "Add a delivery": pay, minutes and miles are all on top of the job she's on
  if(at < 0) return o;
  const end = L.findIndex((l, i) => i > at && /^confirm$/i.test(l)), B = (end < 0 ? L.slice(at + 1) : L.slice(at + 1, end)).filter(l => { const h = /^\W*(\d) drop.?o[ft]{1,2}s?$/i.exec(l); if(h) o.hidden = +h[1]; return !h && !/^\W*.{0,2}$/.test(l) || /^\d[A-Z]{2}$/i.test(l) });
  const single = !n && !o.hidden && L.slice(0, at).some(l => /\bdelivery$/i.test(l)); // "Delivery" with no (2) after it, and no hidden drop-off: one restaurant, even if its name takes two lines
  let from = -1, to = -1; for(let i = 0; i < B.length; i++){ if(!B[i].includes(',')) continue; for(let j = i; j < Math.min(B.length, i + 4); j++) if(PC.test(fixPc(B.slice(i, j + 1).join(' ')))){ from = i; to = j; break } if(from >= 0) break }
  if(from >= 0){ const s = fixPc(B.slice(from, to + 1).join(' ')), m = PC.exec(s); o.drop = s.slice(0, m.index + m[0].length) }
  const names = [], noted = B.some(l => NOTE.test(l)); let fresh = true; for(const l of from >= 0 ? B.slice(0, from) : B){ if(NOTE.test(l)){ fresh = true; continue } if(!/[a-z]{2}/i.test(l) || (from < 0 && l.includes(','))) continue; if(!fresh && names.length && (single || noted)) names[names.length-1] += ' ' + l; else names.push(l); fresh = false } // a note ends a restaurant's name
  o.pickups = from >= 0 ? names : names.slice(0, o.orders);
  if(o.orders < o.pickups.length) o.orders = o.pickups.length; if(o.hidden) o.orders = Math.max(o.orders, o.hidden + 1);
  return o };

/* minutes for the whole job. ride1, wait, ride2 in seconds. A double hides a stop, and a place not found can't be ridden to: Uber's minutes alone */
O.minutes = ({ride1, wait, ride2, uber, orders = 1}) => { const own = orders === 1 && ride1 >= 0 && ride2 > 0 && wait >= 0 && ride1 != null && wait != null ? (ride1 + wait + ride2) / 60 : null; return own != null && !(uber >= own) ? {min:own, from:'route'} : uber > 0 ? {min:uber, from:'uber'} : {min:null, from:''} }; // Uber's minutes, never fewer: its own times leave out finding the door and handing over. More only when the ride and the wait alone already take longer

/* how long her jobs really took against Uber's minutes: L = [{uber, real, orders}]. {n, pct}: pct 40 = 40% longer, the middle one of the last 40. Doubles are left out, as only one end of them is followed */
O.real = L => { const r = (L || []).filter(x => x.uber > 0 && x.real > 0 && !(x.orders > 1)).slice(-40).map(x => x.real / x.uber).sort((a, b) => a - b), h = r.length >> 1; return {n:r.length, pct:r.length ? Math.round(((r.length % 2 ? r[h] : (r[h-1] + r[h]) / 2) - 1) * 100) : null} };

/* minutes of riding: its own routes when both ends are known, else Uber's miles. 6 minutes a mile at 6.11 m/s, from today's offers (5.3 to 6.6) */
O.riding = ({ride1, ride2, mi, ms, orders = 1}) => orders === 1 && ride1 != null && ride1 >= 0 && ride2 > 0 ? (ride1 + ride2) / 60 : mi > 0 ? mi * 6 * 6.11 / (ms > 0 ? Math.max(3.5, Math.min(7.5, ms)) : 6.11) : null;

/* most metres gained within any 1 km of a route. c = [[lon, lat], ...], h = (lat, lon) => metres. null = not known */
O.climb = (c, h, span = 1000) => { const S = []; let d = 0, best = 0;
  for(let i = 1; i < c.length; i++){ const a = c[i-1], b = c[i], l = Math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY), n = Math.max(1, Math.ceil(l / 25));
    for(let k = i === 1 ? 0 : 1; k <= n; k++){ const y = h(a[1] + (b[1] - a[1]) * k / n, a[0] + (b[0] - a[0]) * k / n); if(y == null) return null; S.push([d + l * k / n, y]) } d += l }
  if(!S.length) return null;
  for(let i = 0; i < S.length; i++) for(let j = i - 1; j >= 0 && S[i][0] - S[j][0] <= span; j--) best = Math.max(best, S[i][1] - S[j][1]);
  return best };

/* {pay, min, zone:true|false|null, climb:metres|null, side:'left'|'right'|''} -> {ok:true|false|null, perHour, code, why (to read), say (to hear)}. code 'call' = close, her decision
   Said: "Accept. 6 pounds 60, 22 minutes, 2.4 miles, in zone, door on left" / "Skip. 6 pounds, 38 minutes, 4.1 miles, outside zone". The hourly rate is only said when it's the reason to skip */
const quid = v => '£' + (Number.isInteger(v) ? v : v.toFixed(2)), one = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, pence = v => { const p = Math.round(v * 100); return one(Math.floor(p / 100), 'pound') + (p % 100 > 9 ? ' ' + p % 100 : p % 100 ? ` and ${p % 100} pence` : '') };
/* close ones are hers to decide: a bit under her rate in the zone (£10.50 to £12), or well over it outside (£15+). Shares of her rate, so they move with it. Never under her minimum or up a steep hill */
O.SPEED = 6.25; // m/s, 22.5 km/h: her usual pace, one fixed speed for every offer (her choice), so a slow evening can't change the answers
O.CLOSE = 0.875; O.WORTH = 1.25;
/* minutes added to Uber's own when a job has two orders, before it's judged: another counter to wait at, another door to find. same: the add-on is from the restaurant she's already going to */
O.EXTRA = 5; O.DOUBLE = 4; O.spare = ({extra, same, orders}) => extra ? (same ? 0 : O.EXTRA) : orders > 1 ? O.DOUBLE : 0;
O.decide = ({pay, min, ride = null, mi = null, zone = null, climb = null, side = '', after = false, extra = false, same = false, town = '', orders = 1}, rules) => { // after: timed from the end of the job she's on
  const spare = min > 0 ? O.spare({extra, same, orders}) : 0, said = min; min = min > 0 ? min + spare : min; const R = {...O.RULES, ...rules}, perHour = pay > 0 && min > 0 ? pay / min * 60 : null, heard = [extra ? 'Add-on' : orders > 1 ? 'Double' : '', pay > 0 ? pence(pay) + (town ? ' to ' + town : '') : '', ride > 0 ? one(Math.max(1, Math.round(ride)), 'minute') + ' riding' : said > 0 ? one(Math.round(said), 'minute') : '', after ? 'after this drop' : ''].filter(Boolean);
  const no = (code, why, ...say) => ({ok:false, perHour, code, why, say:'Skip. ' + say.join(', ')}), ask = (code, why, say) => ({ok:null, perHour, code, why, say:'Check it yourself. ' + say});
  if(!(pay > 0)) return ask('pay', "Couldn't read the pay", "I couldn't read the pay");
  if(pay < R.minPay && !extra) return no('min', `Under your ${quid(R.minPay)} minimum`, ...heard, 'under your minimum');
  if(!(min > 0)) return ask('time', "Couldn't read the time", "I couldn't read the time");
  const per10 = ride > 0 ? pay / ride * 10 : null, effort = per10 != null && per10 / R.ride <= perHour / R.perHour, part = Math.min(perHour / R.perHour, per10 == null ? Infinity : per10 / R.ride) + 1e-9, plain = Math.min(pay / said * 60 / R.perHour, per10 == null ? Infinity : per10 / R.ride) + 1e-9; // part: how much of her rate it pays, on whichever of the two is worse
  const got = effort ? pence(Math.floor(per10 * 100 + 1e-6) / 100) + ' for 10 minutes riding' : one(Math.floor(perHour + 1e-9), 'pound') + ' an hour' + (ride > 0 ? ' with the wait' : ''), need = effort ? ride * R.ride / 10 : min * R.perHour / 60, span = effort ? `${Math.max(1, Math.round(ride))} min riding` : `${Math.round(min)} min${spare ? ` (${spare} added for the second order)` : ''}`;
  const low = part < 1, far = zone === false, steep = climb != null && climb > R.climb;
  if(!steep && (far ? part >= O.WORTH : low && (part >= O.CLOSE || (spare && plain >= 1)))) // only the minutes added for a second order make it low: those are a guess, so never a skip
    return {ok:null, perHour, code:'call', why:far ? 'Good pay, outside your zone' + (climb == null ? '. Hills not checked' : '') : (effort ? `Just under your ${quid(R.ride)} for 10 min riding` : spare && plain >= 1 && part < O.CLOSE ? `Under your ${quid(R.perHour)}/hour if the second order keeps you waiting` : `Just under your ${quid(R.perHour)}/hour`) + (zone == null ? '. Only if it’s in your zone' : ''),
    say:'Your call. ' + [...heard, got, far ? 'outside zone' : zone == null ? "I couldn't place the drop-off" : '', !far && side ? 'door on ' + side : ''].filter(Boolean).join(', ')};
  if(low || far || steep) return no(far ? 'zone' : steep ? 'hill' : 'rate', far ? 'The drop-off is outside your zone' : steep ? `Steep: ${Math.round(climb)} m up in 1 km` : `Needs £${need.toFixed(2)}+ for ${span}`,
    ...heard, ...(far ? ['outside zone'] : []), ...(steep ? ['steep hill'] : []), ...(low && !far && !steep ? ['only ' + got] : [])); // rounded down, so £11.90 is never called £12
  if(zone == null) return ask('zone', "Only if the drop-off is in your zone", [...heard, "I couldn't place the drop-off"].join(', '));
  return {ok:true, perHour, code:'ok', why:`Your minimum is £${Math.max(extra ? 0 : R.minPay, need).toFixed(2)} for ${span}`, say:'Accept. ' + [...heard, zone === true ? 'in zone' : zone === 'edge' ? 'just outside zone' : '', side ? 'door on ' + side : ''].filter(Boolean).join(', ')} };
/* what a job of this many of Uber's minutes has to pay, and the longest job a pay is worth, in the zone. share: how much of those minutes is riding */
const rate = (R, share) => Math.max(R.perHour / 60, R.ride / 10 * share);
O.needPay = (min, rules, share = 0) => { const R = {...O.RULES, ...rules}; return Math.max(R.minPay, min * rate(R, share)) };
O.maxMin = (pay, rules, share = 0) => { const R = {...O.RULES, ...rules}; if(!(pay >= R.minPay)) return 0; return Math.floor(pay / rate(R, share) + 1e-9) };
if(typeof module !== 'undefined' && module.exports) module.exports = O; else root.ArtemisOffer = O;
})(typeof window !== 'undefined' ? window : globalThis);

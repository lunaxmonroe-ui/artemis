// Small search index of every named restaurant/shop/place in the zone pack (pack/names.json), so name search needs no server.
import {readFileSync, writeFileSync, readdirSync} from 'node:fs';
const seen = new Set(), out = [];
for(const f of readdirSync('pack')) if(/^c_.*\.json$/.test(f)){
  const d = JSON.parse(readFileSync('pack/' + f));
  for(const el of d.p){ const t = el.tags || {}; if(!(t.amenity || t.shop) || !(t.name || t.brand)) continue;
    const id = el.type[0] + el.id; if(seen.has(id)) continue; seen.add(id);
    out.push([t.name || t.brand, t.brand && t.brand !== t.name ? t.brand : '', el.lat, el.lon, t['addr:housenumber'] || '', t['addr:street'] || '', t['addr:postcode'] || '', t.amenity || t.shop, (t.cuisine || '').split(';')[0].trim().toLowerCase()]) }
}
writeFileSync('pack/names.json', JSON.stringify(out));
console.log(out.length + ' names');

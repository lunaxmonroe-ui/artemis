// The offer Shortcut asks here: POST {key, text, lat, lon} -> {say, url, ...}. The rules and maps are the app's own files, fixed to one saved version.
// The key is checked against its SHA-256 in offer_setup, so there's no sign-in on the Shortcut. Reads doors, photos and drops, writes only to offers and offer_log.
import "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/0e9062bfef8e7c60bb8bdaa1a67568a2f51cbdff/next/router.js";
import "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/0e9062bfef8e7c60bb8bdaa1a67568a2f51cbdff/next/address.js";
import "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/0e9062bfef8e7c60bb8bdaa1a67568a2f51cbdff/next/names.js";
import "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/0e9062bfef8e7c60bb8bdaa1a67568a2f51cbdff/next/doors.js";
import "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/0e9062bfef8e7c60bb8bdaa1a67568a2f51cbdff/next/offer.js";
import "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/0e9062bfef8e7c60bb8bdaa1a67568a2f51cbdff/supabase/functions/offer/brain.js";

const W = globalThis as any, B = W.ArtemisBrain, SITE = "https://lunaxmonroe-ui.github.io/artemis/";
const lib = { R: W.ArtemisRouter, A: W.ArtemisAddress, N: W.ArtemisNames, D: W.ArtemisDoors, O: W.ArtemisOffer };
const URL0 = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = (path: string, opt: RequestInit = {}) => fetch(URL0 + "/rest/v1/" + path, { ...opt, headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json", Prefer: "return=minimal", ...(opt.headers as Record<string, string> ?? {}) } });
const rows = async (path: string) => { const r = await db(path); if (!r.ok) throw new Error(path.split("?")[0] + " " + r.status); return await r.json() };

const sign = async (path: string) => { if (!/^[0-9a-f-]{36}\/[\w-]+\.jpg$/.test(path)) throw new Error("path"); const r = await fetch(URL0 + "/storage/v1/object/sign/door-photos/" + path, { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" }, body: '{"expiresIn":600}' }); if (!r.ok) throw new Error("sign " + r.status); return URL0 + "/storage/v1" + (await r.json()).signedURL };

// the maps start downloading as soon as the function wakes up: the weekly ones from the site, or the ones saved with this version
const SAVED = "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/0e9062bfef8e7c60bb8bdaa1a67568a2f51cbdff/";
const pack = async (f: string) => { for (const from of [SITE, SAVED]) { const r = await fetch(from + "pack/offer/" + f).catch(() => null); if (r?.ok) return await r.text(); await r?.body?.cancel() } throw new Error(f + " not found") };
const file = pack("base.json"); file.catch(() => {});
let ready = false, loading: Promise<void> | null = null; const areas = new Map<string, unknown>();
const load = () => loading ??= file.then((s) => { B.load(lib, JSON.parse(s)); ready = true });
const area = async (o: string) => { if (!/^[A-Z0-9]{2,4}$/.test(o) || areas.has(o)) return; try { areas.set(o, JSON.parse(await pack("a_" + o + ".json"))) } catch (_) { /* outside the map */ } };
// which addresses are blocks of flats: only a warning, so without it the answer just doesn't have one
const flats = new Map<string, unknown>(), flat = async (o: string) => { if (!/^[A-Z0-9]{2,4}$/.test(o) || flats.has(o)) return; try { flats.set(o, JSON.parse(await pack("f_" + o + ".json"))) } catch (_) { /* no list for there */ } };
const within = <T>(p: Promise<T>, ms: number) => Promise.race([p.catch(() => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);

const out = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
// a new ?v= each time, so Safari never reuses an old copy of the page. Kept short and with the id first: Shortcuts cuts long links, and opens any web address it sees inside one
const reply = (word: string, line: string, say: string, more = {}, pics = "") => out({ say, url: SITE + "next/flash.html?v=" + Date.now().toString(36) + "#" + word + pics + "&m=" + encodeURIComponent(line), ...more });

// GET ?i=<offer id>, from the green page: both doors of a yes from the last 10 minutes. Her own photos by a link that runs out in 10 minutes, else Street View. The id can't be guessed, and is the only way in
const SHOWN = "or=(ok.is.true,answer->>code.eq.call)"; // a yes, or a close one that's hers to decide
const YES_DAY = 100; // Street View for this many green offers in 24 hours, so 200 pictures at most: with the app's own 3,000 a month that stays under the 10,000 Google gives free. Her own photos always show
const pictures = async (id: string) => { const send = (o: unknown, status = 200) => { const r = out(o, status); r.headers.set("Access-Control-Allow-Origin", new URL(SITE).origin); return r };
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return send({}, 404);
  try { const o = (await rows("offers?select=user_id,answer&" + SHOWN + "&id=eq." + id + "&created_at=gte." + new Date(Date.now() - 6e5).toISOString()))[0], P = o?.answer?.pics; if (!P) return send({}, 404);
    const [set, day] = await Promise.all([rows("offer_setup?select=gkey&user_id=eq." + o.user_id), rows("offers?select=id&" + SHOWN + "&user_id=eq." + o.user_id + "&created_at=gte." + new Date(Date.now() - 864e5).toISOString() + "&limit=" + (YES_DAY + 1))]);
    const g = day.length > YES_DAY ? null : set[0]?.gkey, one = async (v: any) => !v ? "" : v.path ? await sign(v.path).catch(() => "") : g ? "https://maps.googleapis.com/maps/api/streetview?size=400x500&location=" + v.lat.toFixed(6) + "," + v.lon.toFixed(6) + "&heading=" + v.h + "&pitch=5&fov=" + v.f + "&source=outdoor&return_error_code=true&key=" + g : "";
    const hidden = o.answer.drop?.hidden || 0, E = B.ends(o.answer), [p, d] = await Promise.all([one(P.pickup), one(P.drop)]); return send({ p, d, from: E.from, to: E.to, s: hidden ? "" : o.answer.side || "", h: hidden, n: P.drop?.near ? 1 : 0, l: P.pickup?.maybe ? 1 : 0, u: o.answer.pickup?.lat || P.pickup || o.answer.orders > 1 ? 0 : 1 })
  } catch (e) { console.error("pictures", (e as Error).message); return send({}, 500) } };

/* GET ?warm: the database asks every 30 s while offers are coming in (cron job offer_warm), so the next offer finds the map already loaded.
   Each copy of this function lives about 75 s, and loading the map is most of a cold answer's second. Also loads the areas of the last 3 hours' drop-offs. Says nothing back */
const warm = async () => { const t = performance.now(); await within(load(), 8000);
  try { const L = await rows("offer_log?select=drop_out&source=eq.scan&drop_out=not.is.null&order=at.desc&limit=40&at=gte." + new Date(Date.now() - 3 * 36e5).toISOString());
    await within(Promise.all([...new Set(L.map((r: any) => r.drop_out))].slice(0, 12).flatMap((o) => [area(o as string), flat(o as string)])), 6000) } catch (_) { /* the map alone is the most of it */ }
  return out({ ready, ms: Math.round(performance.now() - t) }) };

// the end-of-shift tap: matched to her own history by B.earnPlan. Rows are only added or filled in, never deleted. The page says how many
const earned = async (user: string, E: any) => { const say = (line: string, more = line) => reply("check&earn", line, more), n = (k: number, w: string) => k + " " + w + (k === 1 ? "" : "s"), who = "user_id=eq." + user;
  const near = (a: number, b: number) => rows("offer_log?select=sig,at,pay,pickup,taken,taken_at,delivered_at,real_min,source,uber_at,extra&source=in.(scan,uber,copied)&pay=not.is.null&order=at.desc&limit=1000&" + who + "&at=gte." + new Date(a - 5 * 36e5).toISOString() + "&at=lte." + new Date(b + 5 * 36e5).toISOString());
  let L: any = null; if (!E.jobs.length && E.loose) { L = await near(Date.now() - 16 * 864e5, Date.now()); E.jobs = B.earnDay(E.loose, L, new Date()) } // no day on the screen: worked out from her history
  const at = E.jobs.map((j: any) => j.at);
  if (!at.length) return E.undated ? say("I can't tell the day. Scroll so the date shows, then tap again") : say("No whole job on screen. Scroll a little, then tap again");
  L ??= await near(Math.min(...at), Math.max(...at));
  const p = B.earnPlan(E.jobs, L), send = [...p.save.map((x: any) => db("offer_log?" + who + "&sig=eq." + encodeURIComponent(x.sig), { method: "PATCH", body: JSON.stringify(x.set) })), ...(p.add.length ? [db("offer_log?on_conflict=user_id,sig", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify(p.add.map((r: any) => ({ user_id: user, ...r }))) })] : [])];
  const bad = (await Promise.all(send)).filter((r) => !r.ok); if (bad.length) { console.error("earned", bad.map((r) => r.status).join()); return say("Couldn't save them all. Tap again") }
  const done = new Set([...p.save.map((x: any) => x.set.uber_at), ...p.add.map((r: any) => r.uber_at)]).size, bits = [done ? n(done, "job") + " saved" : "", p.had ? p.had + " already saved" : "", p.unsure ? p.unsure + " not sure, left alone" : ""].filter(Boolean).join(", ");
  return bits ? say(bits + ". Scroll down for more") : say("No whole job on screen. Scroll a little, then tap again") };

// the door on Uber's drop-off screen: her saved doors, then the map of that postcode area
const FN = URL0 + "/functions/v1/offer", MAPS = "https://maps.googleapis.com/maps/api/streetview";
const doorOn = async (me: any, who: string, text: string, b: any) => { const num = (v: unknown) => v == null || v === "" ? null : Number(String(v).replace(",", ".")), lat = num(b.lat), lon = num(b.lon);
  const [doors, photos] = await Promise.all([rows("saved_doors?select=*&limit=2000&" + who), rows("door_photos?select=label,match_address,match_key,lat,lon,photo_path,view&limit=1000&" + who).catch(() => []), within(load(), 3500)]);
  await Promise.all(B.outs(text).flatMap((o: string) => [within(area(o), 3500), within(flat(o), 1500)]));
  return B.doorIn(lib, { text, me: lat && lon ? { lat, lon } : null, doors, photos, ready, ms: lib.O.SPEED, now: new Date() }, (o: string) => { if (!ready || !areas.has(o)) return false; B.setArea(lib, o, areas.get(o)); B.setFlats(o, flats.get(o)); return true }) };
const street = (v: any, key: string) => "?size=600x600&location=" + v.lat.toFixed(6) + "," + v.lon.toFixed(6) + "&heading=" + v.h + "&pitch=5&fov=" + v.f + "&source=outdoor&return_error_code=true&key=" + key;
const google = (u: string) => fetch(u, { headers: { Referer: SITE }, signal: AbortSignal.timeout(4000) }); // the key only works for the app's own site
// is there a picture at all? Asking Google that is free
const seen = async (v: any, key: string) => { if (v.path) return true; if (!key) return false; const r = await google(MAPS + "/metadata" + street(v, key)); return r.ok && (await r.json()).status === "OK" };
// GET ?pic=<id>, from the Shortcut: the door's picture itself, for half an hour. The id can't be guessed, and Google's key stays here
const picture = async (id: string) => { const none = () => out({}, 404); if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return none();
  try { const o = (await rows("offers?select=user_id,answer&answer->>code=eq.stops&id=eq." + id + "&created_at=gte." + new Date(Date.now() - 18e5).toISOString()))[0], v = o?.answer?.pic; if (!v) return none();
    const key = v.path ? "" : (await rows("offer_setup?select=gkey&user_id=eq." + o.user_id))[0]?.gkey, r = v.path ? await fetch(await sign(v.path)) : key ? await google(MAPS + street(v, key)) : null; if (!r?.ok) { await r?.body?.cancel(); return none() }
    return new Response(r.body, { headers: { "Content-Type": r.headers.get("Content-Type") ?? "image/jpeg", "Cache-Control": "no-store" } }) } catch (e) { console.error("picture", (e as Error).message); return none() } };

// one of Uber's job screens. "10 min 1.7 mi" with no dot between looks like part of an offer card, but with no £ on the screen it can't be one
const job = (t: string): boolean => lib.O.trip(t) || (!/£/.test(t) && lib.O.trip(t.replace(/(\d\s*mins?)\s+(\d)/gi, "$1 · $2")));
// only an Uber offer's text is kept, never what was read off any other screen
const O_keep = (t: string) => lib.O.keep(t);

Deno.serve(async (req: Request) => {
  const t0 = performance.now(), cold = !ready;
  if (req.method === "GET" && new URL(req.url).searchParams.has("warm")) return await warm();
  if (req.method === "GET" && new URL(req.url).searchParams.has("pic")) return await picture(new URL(req.url).searchParams.get("pic") ?? "");
  if (req.method === "GET") return await pictures(new URL(req.url).searchParams.get("i") ?? "");
  if (req.method !== "POST") return out({ error: "POST only" }, 405);
  let b: any = null; try { const s = await req.text(); if (s.length < 20000) b = JSON.parse(s) } catch (_) { /* below */ }
  const key = String(b?.key ?? "").trim(); if (!/^art_[0-9a-f]{48}$/.test(key)) return reply("check", "Shortcut key missing", "Check it yourself. The Shortcut key is missing or wrong");
  try {
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)))].map((x) => x.toString(16).padStart(2, "0")).join("");
    const me = (await rows("offer_setup?select=user_id,waits,rules,gkey,busy,shift,home&key_hash=eq." + hash))[0]; if (!me) return reply("check", "Shortcut key not known", "Check it yourself. The Shortcut key is missing or wrong");
    // Apple Maps has just been opened (an iPhone automation): the newest offer of the last 10 minutes was probably taken. Only noted, never marked taken
    if (b.maps) { const L = await rows("offer_log?select=sig,maps_at&source=eq.scan&pay=not.is.null&order=at.desc&limit=1&user_id=eq." + me.user_id + "&at=gte." + new Date(Date.now() - 6e5).toISOString()), o = L[0];
      if (o && !o.maps_at) { const r = await db("offer_log?user_id=eq." + me.user_id + "&sig=eq." + encodeURIComponent(o.sig), { method: "PATCH", body: JSON.stringify({ maps_at: new Date().toISOString() }) }); if (!r.ok) console.error("maps", r.status) } return out({ ok: true }) }
    const tS = performance.now(), who = "user_id=eq." + me.user_id, cut = String(b.text ?? "").slice(0, 4000), full = String(b.full ?? "").slice(0, 4000);
    // text is the screen without its top fifth, full the whole of it. An offer only ever goes by text: a £ near the top must never be taken for its pay. Uber's job screens and the earnings list have what matters at the top, so they go by full
    const text = full && !(lib.O.seen(cut) && /£/.test(cut)) && (job(full) || (!lib.O.seen(full) && B.earn(full, new Date()))) ? full : cut;
    // Uber's earnings list at the end of a shift: the jobs on it are filled in, in her offer history. Never judged as an offer, and its text isn't kept
    const E = lib.O.seen(text) ? null : B.earn(text, new Date()); const like = B.signs(text); if (E ? !E.jobs.length || E.cut || E.undated : like.money && like.min && like.mi && like.delivery && !lib.O.seen(text)) console.log("earnings shape", !!E, B.shape(text)); /* no names, streets or amounts in it */ if (E) return await earned(me.user_id, E);
    // Uber's Boost+ screen (Luna, 1 Jan 2027): its times are kept as an offers row with code 'boost', and offers that end outside the boost area say so while it's on. Never judged as an offer, and its text isn't kept
    const boostTap = lib.O.seen(text) ? null : B.boostRead(text, new Date()); if (boostTap) { const r = await db("offers", { method: "POST", body: JSON.stringify({ id: crypto.randomUUID(), user_id: me.user_id, ok: null, answer: { ok: null, code: "boost", boost: boostTap, say: B.boostSay(boostTap) }, card: null, took_ms: Math.round(performance.now() - t0) }) }); return reply("check", "Boost saved", r.ok ? B.boostSay(boostTap) : "Check it yourself. I couldn't save the boost") }
    if (!lib.O.seen(text)) console.log("screen shape", job(text), !!full, B.shape(full || text)); // a screen that isn't an offer: how it's laid out, so Uber's drop-off screen can be learned
    // Uber's job screen, not an offer: the door is said out loud, and a picture of it can be fetched with this row's id. The text is kept only until Artemis loads it (it deletes the row), an hour at most
    if (job(text)) { await db("offers?" + who + "&answer->>code=eq.stops&created_at=lt." + new Date(Date.now() - 36e5).toISOString(), { method: "DELETE" }).catch(() => {});
      let d: any = { say: "Can't read the drop-off. Go by Uber", note: "", pic: null }; try { d = await doorOn(me, who, text, b) } catch (e) { console.error("door", (e as Error).message) }
      const id = crypto.randomUUID(), pic = d.pic && await seen(d.pic, me.gkey).catch(() => false) ? FN + "?pic=" + id : "";
      const r = await db("offers", { method: "POST", body: JSON.stringify({ id, user_id: me.user_id, ok: null, answer: { ok: null, code: "stops", ...(pic ? { pic: d.pic } : {}) }, card: text, took_ms: Math.round(performance.now() - t0) }) }); return reply("stops", "Tap to open Artemis", d.say, { note: d.note, pic: r.ok ? pic : "" }) }
    const boostQ = rows("offers?select=answer&answer->>code=eq.boost&order=created_at.desc&limit=1&" + who + "&created_at=gte." + new Date(Date.now() - 2 * 864e5).toISOString()).catch(() => []);
    const out0 = B.areaOf(lib, text);
    const [doors, jobs, photos, done, recent] = await Promise.all([rows("saved_doors?select=*&limit=2000&" + who), rows("jobs?select=restaurant,wait_min,vehicle,created_at,pickup_door_lat,pickup_door_lon&order=created_at.desc&limit=500&" + who), rows("door_photos?select=label,match_address,match_key,lat,lon,photo_path,view&limit=1000&" + who).catch(() => []), rows("offer_log?select=pred_min,pred,real_min&vehicle=eq.bicycle&real_min=not.is.null&pred_min=not.is.null&order=at.desc&limit=40&" + who).catch(() => []), rows("offer_log?select=at,pay,uber_min&source=eq.scan&pay=not.is.null&order=at.desc&limit=30&at=gte." + new Date(Date.now() - B.BUSY_MIN * 6e4).toISOString() + "&" + who).catch(() => []), within(load(), 3500), within(area(out0), 3500), within(flat(out0), 1500)]);
    const boost = ((await boostQ) as any[])[0]?.answer?.boost ?? null, t1 = performance.now(), num = (v: unknown) => v == null || v === "" ? null : Number(String(v).replace(",", ".")), lat = num(b.lat), lon = num(b.lon);
    const ask = (go: boolean) => B.answer(lib, { text, me: lat && lon ? { lat, lon } : null, doors, jobs, waits: me.waits, ms: lib.O.SPEED, rules: me.rules, busy: me.busy, shift: me.shift, home: me.home, k: lib.O.learnK(done), recent, boost, now: new Date(), ready: go });
    let a: any; try { if (ready && areas.has(out0)) B.setArea(lib, out0, areas.get(out0)); B.setFlats(out0, flats.get(out0)); a = ask(ready) } catch (e) { console.error("answer", (e as Error).message); a = ask(false) }
    const t2 = performance.now(), yes = a.ok || a.code === "call", word = a.ok ? "go" : yes ? "call" : a.ok === false ? "skip" : "check", line = [a.warn || "", a.pay ? "£" + a.pay.toFixed(2) : "", a.real ? (a.real.rough ? "roughly " : "") + Math.round(a.real.min) + " real min" : a.ride ? Math.max(1, Math.round(a.ride)) + " min riding" : a.min ? Math.round(a.min) + " min" : "", a.mi ? a.mi + " mi" : "", a.per_10 ? "£" + a.per_10.toFixed(2) + " per 10 min" : a.per_hour ? "£" + a.per_hour.toFixed(2) + "/hour" : "", a.ok ? "" : a.why, a.note || ""].filter(Boolean).join(" · ");
    // a yes or a close one can show both doors: the green page asks for them with this offer's id (pictures below)
    const id = crypto.randomUUID(); let pics = ""; if (yes) try { const P = B.pics(lib, a, photos, ready); a.pics = P; pics = "&i=" + id } catch (e) { console.error("pics", (e as Error).message) }
    // kept for good: what it paid and where, without the address. Its sig goes back with the answer, so the app can mark it taken
    let kept: Promise<unknown> = Promise.resolve(); try { const L = B.logRow(lib, a, out0, new Date(), !me.busy && lat && lon ? { lat, lon } : null); if (a.pay) a.log = L.sig; kept = db("offer_log?on_conflict=user_id,sig", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify({ user_id: me.user_id, ...L }) }).then((r) => { if (!r.ok) console.error("log", r.status) }).catch(() => {}) } catch (e) { console.error("log", (e as Error).message) }
    const keep = yes || O_keep(text), save = db("offers", { method: "POST", body: JSON.stringify({ id, user_id: me.user_id, ok: a.ok, answer: { ...(keep ? a : { ok: a.ok, code: a.code, say: a.say, ...(a.signs ? { signs: a.signs } : {}) }), ms: { cold, ready, key: Math.round(tS - t0), reads: Math.round(t1 - tS), think: Math.round(t2 - t1) } }, card: keep ? text.slice(0, 1000) : null, took_ms: Math.round(t2 - t0) }) }).then((r) => { if (!r.ok) console.error("save", r.status) }).then(() => db("rpc/offers_tidy", { method: "POST", body: JSON.stringify({ who: me.user_id }) }).then((r) => { if (!r.ok) console.error("tidy", r.status) })).catch(() => {}).then(() => kept);
    (globalThis as any).EdgeRuntime?.waitUntil ? (globalThis as any).EdgeRuntime.waitUntil(save) : await save;
    return reply(word, line, a.say, { ms: { cold, ready, load: Math.round(t1 - t0), think: Math.round(t2 - t1) } }, pics);
  } catch (e) { console.error("offer", (e as Error).message); return reply("check", "Artemis had a problem", "Check it yourself. Artemis had a problem") }
});

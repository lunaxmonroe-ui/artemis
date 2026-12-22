// The offer Shortcut asks here: POST {key, text, lat, lon} -> {say, url, ...}. The rules and maps are the app's own files, fixed to one saved version.
// The key is checked against its SHA-256 in offer_setup, so there's no sign-in on the Shortcut. Reads doors and drops, writes only to offers.
import "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/b01c14b4037377772283e25abd27396e2c690de8/next/router.js";
import "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/b01c14b4037377772283e25abd27396e2c690de8/next/address.js";
import "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/b01c14b4037377772283e25abd27396e2c690de8/next/names.js";
import "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/b01c14b4037377772283e25abd27396e2c690de8/next/doors.js";
import "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/b01c14b4037377772283e25abd27396e2c690de8/next/offer.js";
import "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/b01c14b4037377772283e25abd27396e2c690de8/supabase/functions/offer/brain.js";

const W = globalThis as any, B = W.ArtemisBrain, SITE = "https://lunaxmonroe-ui.github.io/artemis/";
const lib = { R: W.ArtemisRouter, A: W.ArtemisAddress, N: W.ArtemisNames, D: W.ArtemisDoors, O: W.ArtemisOffer };
const URL0 = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = (path: string, opt: RequestInit = {}) => fetch(URL0 + "/rest/v1/" + path, { ...opt, headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json", Prefer: "return=minimal" } });
const rows = async (path: string) => { const r = await db(path); if (!r.ok) throw new Error(path.split("?")[0] + " " + r.status); return await r.json() };

// the maps start downloading as soon as the function wakes up: the weekly ones from the site, or the ones saved with this version
const SAVED = "https://raw.githubusercontent.com/lunaxmonroe-ui/artemis/b01c14b4037377772283e25abd27396e2c690de8/";
const pack = async (f: string) => { for (const from of [SITE, SAVED]) { const r = await fetch(from + "pack/offer/" + f).catch(() => null); if (r?.ok) return await r.text(); await r?.body?.cancel() } throw new Error(f + " not found") };
const file = pack("base.json"); file.catch(() => {});
let ready = false, loading: Promise<void> | null = null; const areas = new Map<string, unknown>();
const load = () => loading ??= file.then((s) => { B.load(lib, JSON.parse(s)); ready = true });
const area = async (o: string) => { if (!/^[A-Z0-9]{2,4}$/.test(o) || areas.has(o)) return; try { areas.set(o, JSON.parse(await pack("a_" + o + ".json"))) } catch (_) { /* outside the map */ } };
const within = <T>(p: Promise<T>, ms: number) => Promise.race([p.catch(() => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);

const out = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const reply = (word: string, line: string, say: string, more = {}) => out({ say, url: SITE + "next/flash.html#" + word + "&m=" + encodeURIComponent(line), ...more });

Deno.serve(async (req: Request) => {
  const t0 = performance.now(), cold = !ready;
  if (req.method !== "POST") return out({ error: "POST only" }, 405);
  let b: any = null; try { const s = await req.text(); if (s.length < 20000) b = JSON.parse(s) } catch (_) { /* below */ }
  const key = String(b?.key ?? "").trim(); if (!/^art_[0-9a-f]{48}$/.test(key)) return reply("check", "Shortcut key missing", "Check it yourself. The Shortcut key is missing or wrong");
  try {
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)))].map((x) => x.toString(16).padStart(2, "0")).join("");
    const me = (await rows("offer_setup?select=user_id,speed_ms,waits,rules&key_hash=eq." + hash))[0]; if (!me) return reply("check", "Shortcut key not known", "Check it yourself. The Shortcut key is missing or wrong");
    const who = "user_id=eq." + me.user_id, text = String(b.text ?? "").slice(0, 4000), out0 = B.areaOf(lib, text);
    const [doors, jobs] = await Promise.all([rows("saved_doors?select=*&limit=2000&" + who), rows("jobs?select=restaurant,wait_min,pickup_door_lat,pickup_door_lon&order=created_at.desc&limit=500&" + who), within(load(), 3500), within(area(out0), 3500)]);
    const t1 = performance.now(), num = (v: unknown) => v == null || v === "" ? null : Number(String(v).replace(",", ".")), lat = num(b.lat), lon = num(b.lon);
    const ask = (go: boolean) => B.answer(lib, { text, me: lat && lon ? { lat, lon } : null, doors, jobs, waits: me.waits, ms: me.speed_ms, rules: me.rules, now: new Date(), ready: go });
    let a: any; try { if (ready && areas.has(out0)) B.setArea(lib, out0, areas.get(out0)); a = ask(ready) } catch (e) { console.error("answer", (e as Error).message); a = ask(false) }
    const t2 = performance.now(), word = a.ok ? "go" : a.ok === false ? "skip" : "check", line = [a.pay ? "£" + a.pay.toFixed(2) : "", a.min ? Math.round(a.min) + " min" : "", a.mi ? a.mi + " mi" : "", a.per_hour ? "£" + a.per_hour.toFixed(2) + "/hour" : "", a.ok ? "" : a.why].filter(Boolean).join(" · ");
    const save = db("offers", { method: "POST", body: JSON.stringify({ user_id: me.user_id, ok: a.ok, answer: a, card: text.slice(0, 1000), took_ms: Math.round(t2 - t0) }) }).then((r) => { if (!r.ok) console.error("save", r.status) }).then(() => db("offers?created_at=lt." + new Date(Date.now() - 864e5).toISOString() + "&" + who, { method: "DELETE" })).catch(() => {});
    (globalThis as any).EdgeRuntime?.waitUntil ? (globalThis as any).EdgeRuntime.waitUntil(save) : await save;
    return reply(word, line, a.say, { ms: { cold, ready, load: Math.round(t1 - t0), think: Math.round(t2 - t1) } });
  } catch (e) { console.error("offer", (e as Error).message); return reply("check", "Artemis had a problem", "Check it yourself. Artemis had a problem") }
});

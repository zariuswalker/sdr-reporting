import { getStore } from "@netlify/blobs";
import { createHash, timingSafeEqual, randomUUID } from "node:crypto";

// Starting rosters (Dec 15, 2026). After that, managers edit their reps in the app.
const TEAMS = {
  zarrius: { name: "Zarrius Walker", reps: ["Andrew Swapp","Caleb Anderson","Crozier Kimball","DeVon Romero","Keaton Cook","Landon Topham","Seth Toenjes"] },
  alex: { name: "Alex Little", reps: ["Devin Hayes","Himinai Tausinga","Jack Johansen","Kiyoshi Nava","Marcus Bezerra","Max Wallentine","Saul Morales","Tavi Montoya","Taylor Roth","Teddy Loftness","Tyler Brockbank"] },
  korbin: { name: "Korbin Goulding", reps: ["Christina Molling","Hayden Easterly","Lauren Ellis","Manu Vea","Robert Mabe","Tini Gisa"] },
};
// Each person's passcode is a Netlify environment variable, never stored in this code.
const USERS = { zarrius: "PASS_ZARRIUS", alex: "PASS_ALEX", korbin: "PASS_KORBIN", sydney: "PASS_SYDNEY" };

const hash = s => createHash("sha256").update(s).digest();
const whoIs = code => Object.keys(USERS).find(u => {
  const pass = process.env[USERS[u]];
  return pass && pass.length >= 12 && timingSafeEqual(hash(pass), hash(code));
});
const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const roster = (r, team) => r.reps ?? TEAMS[team].reps;
const blank = () => ({ days: {}, weeks: {}, months: {}, notes: [], flags: [] });

class Bad extends Error {}
const text = v => String(v ?? "").trim().slice(0, 4000);
const need = (v, msg) => { if (!v) throw new Bad(msg); return v; };
const oneOf = (v, list, msg) => need(list.includes(v) && v, msg);
const dateKey = v => need(/^\d{4}-\d{2}-\d{2}$/.test(v) && v, "Pick a valid date.");
const count = v => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return need(Number.isInteger(n) && n >= 0, "Numbers must be whole and zero or more.") && n;
};

const hours = v => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  return need(Number.isFinite(n) && n >= 0, "Talk time must be zero or more hours.") && Math.round(n * 100) / 100;
};

// Turns a request into a change to one team's record, validating everything first.
function change(type, d, team) {
  // Rosters can change, so reps are checked against the saved record.
  const rep = r => oneOf(d.rep, roster(r, team), "Choose a rep on your team.");
  const newName = r => {
    const name = need(text(d.name).slice(0, 80), "Enter the rep's name.");
    need(!roster(r, team).some(x => x.toLowerCase() === name.toLowerCase()), "That rep is already on your team.");
    return name;
  };
  if (type === "repadd") return r => { r.reps = [...roster(r, team), newName(r)].sort(); };
  if (type === "repremove") return r => { const old = rep(r); r.reps = roster(r, team).filter(x => x !== old); };
  if (type === "day") {
    const date = dateKey(d.date), row = { blockers: text(d.blockers) };
    for (const k of ["dials", "convos", "scheduled", "held"]) row[k] = count(d[k]);
    row.talk = hours(d.talk);
    for (const k of ["DM", "NDM", "A", "B", "C"]) row[k] = need(count(d[k]) !== null, "Enter every set count. Use 0 for none.") && count(d[k]);
    need(row.DM + row.NDM === row.A + row.B + row.C, "DM plus NDM must equal A plus B plus C.");
    return r => { r.days[date] = row; };
  }
  if (type === "note") {
    const n = { id: randomUUID(), date: dateKey(d.date), rep: d.rep,
      type: oneOf(d.type, ["Spotlight", "Concern"], "Choose a note type."), text: need(text(d.text), "Describe what happened.") };
    return r => { rep(r); r.notes.push(n); };
  }
  if (type === "flag") {
    const link = text(d.link);
    need(/^https?:\/\/\S+$/i.test(link), "Paste the full call link, starting with https://.");
    const f = { id: randomUUID(), date: dateKey(d.date), rep: d.rep, link,
      reason: need(text(d.reason), "Enter why the call is flagged."), notes: text(d.notes) };
    return r => { rep(r); (r.flags ??= []).push(f); };
  }
  if (type === "summary") {
    const kind = oneOf(d.kind, ["weeks", "months"], "Unknown update.");
    const key = need((kind === "weeks" ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{4}-\d{2}$/).test(d.key) && d.key, "Pick a valid date.");
    const row = { wins: text(d.wins), blockers: text(d.blockers), focus: text(d.focus) };
    return r => { r[kind][key] = row; };
  }
  if (type === "remove") {
    return r => { r.notes = r.notes.filter(x => x.id !== d.id); r.flags = (r.flags ?? []).filter(x => x.id !== d.id); };
  }
  throw new Bad("Unknown request.");
}

export async function handle(req, store) {
  if (req.method !== "POST") return reply({ error: "Not allowed." }, 405);
  const body = await req.json().catch(() => null);
  const user = body && whoIs(String(body.code ?? ""));
  if (!user) return reply({ error: "That passcode didn't work." }, 401);
  const lead = user === "sydney";

  if (body.op === "save") {
    if (lead) return reply({ error: "This view is read-only." }, 403);
    let apply;
    try { apply = change(body.type, body.data ?? {}, user); }
    catch (e) { if (e instanceof Bad) return reply({ error: e.message }, 400); throw e; }
    // Retry if the same manager saved from another tab in between.
    let saved = false;
    for (let i = 0; i < 4 && !saved; i++) {
      const cur = await store.getWithMetadata(user, { type: "json" });
      const rec = cur?.data ?? blank();
      try { apply(rec); }
      catch (e) { if (e instanceof Bad) return reply({ error: e.message }, 400); throw e; }
      saved = (await store.setJSON(user, rec, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true })).modified;
    }
    if (!saved) return reply({ error: "Someone saved at the same moment. Try again." }, 409);
  }

  // Managers only ever receive their own team. Sydney receives all three.
  const teams = {};
  for (const id of lead ? Object.keys(TEAMS) : [user]) {
    const data = (await store.get(id, { type: "json" })) ?? blank();
    teams[id] = { name: TEAMS[id].name, reps: roster(data, id), data };
  }
  return reply({ user, lead, teams });
}

export default req => handle(req, getStore({ name: "sdr-reports", consistency: "strong" }));
export const config = { path: "/api", rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] } };

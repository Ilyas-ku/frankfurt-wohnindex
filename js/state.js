// All settings live in the page address (spec 5.5) so a link reproduces the map.
export const MODES = ["walk", "bike", "pt", "car"];
export const PLACE_MODES = ["bike", "pt", "car", "best"];
export const VIEWS = ["score", "time", "mode"];
const WKEYS = ["sm", "tr", "so", "pa", "no", "si", "ed", "tp"];
const CAT_RE = /^osm_\d\d$/, SCH_RE = /^(sch_[a-z0-9]+|kita)$/;
const SM_RE = /^sm_[a-z]+$/;

export const DEFAULT = Object.freeze({
  // so (SGB II) is off unless someone switches it on (user 2026-12-23)
  mode: "pt", w: { sm: 20, tr: 30, so: 0, pa: 20, no: 15, si: 20, ed: 0 }, sm: ["sm_any"], sch: ["kita", "sch_grund"], cats: {}, places: [],
  budget: null, lang: "de", view: "score", overlay: false,
});

const clone = o => JSON.parse(JSON.stringify(o));
const clampW = v => Math.min(50, Math.max(0, Math.round(v)));
const pairs = s => (s || "").split(",").map(x => x.split(":")).filter(p => p.length === 2 && p[1] !== "" && Number.isFinite(+p[1]));

export function encode(s) {
  const q = new URLSearchParams();
  q.set("m", s.mode);
  q.set("w", Object.entries(s.w).map(([k, v]) => `${k}:${v}`).join(","));
  q.set("sm", s.sm.join(","));
  q.set("e", s.sch.join(","));
  if (Object.keys(s.cats).length) q.set("c", Object.entries(s.cats).map(([k, v]) => `${k}:${v}`).join(","));
  if (s.places.length) q.set("p", s.places.map(p => [p.lat.toFixed(5), p.lon.toFixed(5), p.mode, p.trips, p.time].join(",")).join(";"));
  if (s.budget && s.budget.kind === "rent") q.set("b", `rent:${s.budget.eurMonth}:${s.budget.m2}`);
  q.set("l", s.lang); q.set("v", s.view); q.set("o", s.overlay ? "1" : "0");
  return q.toString();
}

function place(str) {
  const [lat, lon, mode, trips, time] = str.split(",");
  const la = +lat, lo = +lon;
  if (!(la > 49 && la < 51 && lo > 7.5 && lo < 9.8)) return null;
  const t = /^([01]\d|2[0-3])[0-5]\d$/.test(time || "") ? time : "0800";
  const n = Number.isFinite(+trips) && trips !== "" ? Math.min(14, Math.max(1, Math.round(+trips))) : 5;
  return { lat: la, lon: lo, mode: PLACE_MODES.includes(mode) ? mode : "best", trips: n, time: t };
}

function budget(str) {
  const p = (str || "").split(":");
  if (p[0] === "rent" && p.length === 3 && +p[1] > 0 && +p[2] > 0) return { kind: "rent", eurMonth: +p[1], m2: +p[2] };
  return null;
}

export function decode(search) {
  const q = new URLSearchParams(search || "");
  const s = clone(DEFAULT);
  if (MODES.includes(q.get("m"))) s.mode = q.get("m");
  const w = pairs(q.get("w")).filter(([k]) => WKEYS.includes(k));
  if (w.length) for (const [k, v] of w) s.w[k] = clampW(+v);
  const sm = (q.get("sm") || "").split(",").filter(k => SM_RE.test(k));
  if (sm.length) s.sm = sm;
  const sch = (q.get("e") || "").split(",").filter(k => SCH_RE.test(k));
  if (sch.length) s.sch = sch;
  const c = pairs(q.get("c"));
  for (const [k, v] of c) if (CAT_RE.test(k)) s.cats[k] = clampW(+v);
  const old = c.filter(([k, v]) => SCH_RE.test(k) && +v > 0);              // links from before the one school item
  if (old.length && !sch.length) { s.sch = old.map(([k]) => k); s.w.ed = clampW(Math.max(...old.map(([, v]) => +v))); }
  s.places = (q.get("p") || "").split(";").filter(Boolean).map(place).filter(Boolean).slice(0, 2);
  s.budget = budget(q.get("b"));
  if (["de", "en"].includes(q.get("l"))) s.lang = q.get("l");
  if (VIEWS.includes(q.get("v"))) s.view = q.get("v");
  s.overlay = q.get("o") === "1";
  return s;
}

// keep only keys that exist in this build (cells.json categories); links from older builds stay usable
export function sanitize(s, categories) {
  const keys = new Set(categories.map(c => c.key));
  const out = JSON.parse(JSON.stringify(s));
  out.cats = Object.fromEntries(Object.entries(out.cats).filter(([k]) => keys.has(k)));
  out.sm = out.sm.filter(k => keys.has(k));
  if (!out.sm.length) out.sm = ["sm_any"];
  out.sch = out.sch.filter(k => keys.has(k));
  if (!out.sch.length) out.sch = [...DEFAULT.sch];
  return out;
}

// browsers rate-limit replaceState (Safari ~100 per 30 s); never let it break the page
export function writeUrl(hist, s) {
  try { hist.replaceState(null, "", "?" + encode(s)); return true; } catch (e) { return false; }
}

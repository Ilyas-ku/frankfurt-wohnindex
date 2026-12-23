// Index scoring (spec 5.3): piecewise-linear utilities with fixed breakpoints, weighted mean.

export function utility(x, at100, at0) {
  if (Number.isNaN(x)) return NaN;
  const f = (x - at0) / (at100 - at0);
  return 100 * Math.min(1, Math.max(0, f));
}

// nearby thresholds in metres by travel mode (bike: 2-10 min at 15 km/h)
export const THRESHOLDS = { walk: [300, 1500], bike: [500, 2500] };
// supermarkets: nothing from 15 min on foot (user 2026-12-23)
export const SHOP_WALK = [300, 1200];
// children walk, whatever the travel mode of the adults; full points up to / none from (user 2026-12-23):
// Kita 5-10 min, primary school 10-20 min, all other schools 15-30 min at 80 m per minute
const CHILD = { kita: [400, 800], sch_grund: [800, 1600] }, OLDER = [1200, 2400];
export const childThresholds = k => CHILD[k] || (k.startsWith("sch_") ? OLDER : null);
export const nearBy = mode => (mode === "bike" || mode === "car" ? THRESHOLDS.bike : THRESHOLDS.walk);

export const shopThresholds = mode => (nearBy(mode) === THRESHOLDS.bike ? THRESHOLDS.bike : SHOP_WALK);

// a missing distance means "farther than 2540 m" (pipeline cut-off) -> 0 points
export const distUtility = (d, [a, b]) => (Number.isNaN(d) ? 0 : utility(d, a, b));

export const parkUtility = (d, ha) => (distUtility(d, [200, 1000]) + utility(ha, 10, 0)) / 2;

export const airUtility = db => (Number.isNaN(db) ? 100 : utility(db, 55, 65));

export function noiseUtility(venueW, roadDb, airDb) {
  const parts = [utility(venueW, 0, 10), utility(roadDb, 50, 70), airUtility(airDb)].filter(v => !Number.isNaN(v));
  return parts.length ? Math.min(...parts) : NaN;
}

// how much is within reach with the chosen way of getting around
function transport(mode, c, i) {
  if (mode === "walk") return utility(c.ew15_walk[i], 30000, 2000);
  if (mode === "bike") return utility(c.ew15_bike[i], 150000, 10000);
  if (mode === "car") return utility(c.ew15_car[i], 300000, 30000);
  const a = utility(c.deps[i], 60, 0), b = utility(c.ew30_pt[i], 400000, 20000);
  return Number.isNaN(a) ? b : Number.isNaN(b) ? a : (a + b) / 2;
}

// the station area should end up among the least suitable places of the city, however good its shops and trains are
// (user 2026-12-23): the safety weight counts three times its button value
export const SAFETY_FACTOR = 3;

export function components(state) {
  const t = nearBy(state.mode), w = state.w || {}, out = [];
  const chains = state.sm && state.sm.length ? state.sm : ["sm_any"];
  const add = (id, weight, value, coarse = () => false) => { if (weight > 0) out.push({ id, weight, value, coarse }); };
  add("sm", w.sm || 0, (i, c) => Math.max(...chains.map(k => distUtility(c[`d_${k}`] ? c[`d_${k}`][i] : NaN, shopThresholds(state.mode)))));
  add("tr", w.tr || 0, (i, c) => transport(state.mode, c, i));
  add("so", w.so || 0, (i, c) => utility(c.sgb2[i], 20, 150), (i, c) => c.sgb2_src[i] === 2 || c.sgb2_src[i] === 3);
  add("pa", w.pa || 0, (i, c) => parkUtility(c.d_green[i], c.green_ha[i]));
  add("no", w.no || 0, (i, c) => noiseUtility(c.venue_w[i], c.road_db[i], c.air_db[i]));
  const sch = state.sch || [];
  if (sch.length) add("ed", w.ed || 0, (i, c) => sch.reduce((s, k) => s + distUtility(c[`d_${k}`][i], childThresholds(k)), 0) / sch.length);
  for (const [k, wk] of Object.entries(state.cats || {})) add(`c:${k}`, wk, (i, c) => distUtility(c[`d_${k}`][i], t));
  // safety: 0 inside the station area, not assessed elsewhere (NaN drops out, so no place is called "safe")
  if (out.length && w.si > 0) add("si", w.si * SAFETY_FACTOR, (i, c) => (c.si && c.si[i] === 1 ? 0 : NaN));
  if (state.places && state.places.length) add("tp", w.tp || 0, (i, c, x) => (x.tripMeanMin ? utility(x.tripMeanMin[i], 15, 60) : NaN));
  return out;
}

export function score(cols, state, extras = {}) {
  const comps = components(state).filter(k => !k.id.startsWith("c:") || cols[`d_${k.id.slice(2)}`]);
  const n = cols[Object.keys(cols)[0]].length;
  const total = new Float32Array(n), parts = {};
  for (const k of comps) parts[k.id] = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sw = 0, s = 0;
    for (const k of comps) {
      const u = k.value(i, cols, extras);
      parts[k.id][i] = u;
      if (Number.isNaN(u)) continue;
      const w = k.coarse(i, cols) ? k.weight / 2 : k.weight;
      sw += w; s += w * u;
    }
    total[i] = sw > 0 ? s / sw : NaN;
  }
  return { total, parts };
}

// district rents are only a guide, so up to 15 % above the budget counts as "maybe"
export const BUDGET_SLACK = 1.15;
// 1 = within budget, 3 = slightly above (maybe), 0 = over budget, 2 = price unknown (kept, flagged); null = filter off
export function budgetMask(cols, budget) {
  if (!budget) return null;
  let limit, col;
  if (budget.kind === "rent") {
    const e = Number(budget.eurMonth), m = Number(budget.m2);
    if (!(e > 0) || !(m > 0) || budget.eurMonth === "" || budget.m2 === "") return null;
    limit = e / m; col = cols.rent;
  } else return null;
  const out = new Uint8Array(col.length);
  for (let i = 0; i < col.length; i++) out[i] = Number.isNaN(col[i]) ? 2 : col[i] <= limit ? 1 : col[i] <= limit * BUDGET_SLACK ? 3 : 0;
  return out;
}

// for the top list: "maybe" does not count as within budget
export const strictMask = mask => (mask ? mask.map(m => (m === 3 ? 0 : m)) : null);

// typical rent per district: the rent zone most of its cells lie in; null = no rent known
export function unitRents(unit, rentZone, zones, nUnits) {
  const cnt = Array.from({ length: nUnits }, () => new Map());
  for (let i = 0; i < unit.length; i++) if (!Number.isNaN(rentZone[i])) cnt[unit[i]].set(rentZone[i], (cnt[unit[i]].get(rentZone[i]) || 0) + 1);
  return cnt.map(m => {
    const z = m.size ? zones[[...m].reduce((a, b) => (b[1] > a[1] ? b : a))[0]] : null;
    return z && z.typ ? z : null;
  });
}

export const budgetLimit = b => (b && b.kind === "rent" && +b.eurMonth > 0 && +b.m2 > 0 ? b.eurMonth / b.m2 : null);

// The list next to the map. With a budget only districts whose typical rent fits: a few cheap cells in an
// expensive district are no reason to recommend it (user 2026-12-23).
export function topDistricts(total, cols, units, rents, budget, k = 5) {
  const limit = budgetLimit(budget), mask = strictMask(budgetMask(cols, budget));
  const fits = limit === null ? null : j => rents[j] !== null && rents[j].typ <= limit;
  return topUnits(total, cols.unit, mask, units, k, 20, fits).map(u => ({ ...u, rent: rents[u.index] }));
}

// units ranked by mean score over cells that pass the budget filter (mask 0 = over budget)
export function topUnits(total, unit, mask, units, k = 10, minCells = 20, fits = null) {
  const sum = new Float64Array(units.length), cnt = new Uint32Array(units.length);
  for (let i = 0; i < total.length; i++) {
    if (Number.isNaN(total[i]) || (mask && mask[i] === 0)) continue;
    sum[unit[i]] += total[i]; cnt[unit[i]]++;
  }
  return units.map((u, j) => ({ ...u, index: j, mean: cnt[j] ? sum[j] / cnt[j] : NaN, cells: cnt[j] }))
    .filter(u => u.cells >= minCells && (!fits || fits(u.index))).sort((a, b) => b.mean - a.mean).slice(0, k);
}

// mean score per district (unit); NaN cells and cells over budget do not count
export function unitMeans(total, unit, nUnits, mask) {
  const sum = new Float64Array(nUnits), cnt = new Uint32Array(nUnits);
  for (let i = 0; i < total.length; i++) {
    if (Number.isNaN(total[i]) || (mask && mask[i] === 0)) continue;
    sum[unit[i]] += total[i]; cnt[unit[i]]++;
  }
  return Float32Array.from(sum, (s, j) => (cnt[j] ? s / cnt[j] : NaN));
}

// what a district is good and bad at: best two components with mean >= 60, worst one below 40
export function unitReasons(parts, unit, mask, j) {
  const means = [];
  for (const [id, arr] of Object.entries(parts)) {
    let s = 0, c = 0, all = 0;
    for (let i = 0; i < arr.length; i++) {
      if (unit[i] !== j || (mask && mask[i] === 0)) continue;
      all++;
      if (!Number.isNaN(arr[i])) { s += arr[i]; c++; }
    }
    if (c && c * 2 > all) means.push([id, s / c]);
  }
  const plus = means.filter(([, m]) => m >= 60).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => id);
  const low = means.filter(([, m]) => m < 40).sort((a, b) => a[1] - b[1]);
  return { plus, minus: low.length ? [low[0][0]] : [] };
}

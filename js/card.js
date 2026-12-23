// Cell card in plain words: what speaks for and against a place, with the real numbers behind it.
export const walkMin = d => Math.max(1, Math.round(d / 80));            // 80 m per minute on foot
export const loudness = db => (db < 55 ? 0 : db < 65 ? 1 : db < 75 ? 2 : 3);   // Lden

// strengths: utility >= 60 (best three); weaknesses: below 40 (worst three)
export function verdictLists(parts, i) {
  const u = Object.entries(parts).map(([id, a]) => [id, a[i]]).filter(([, v]) => !Number.isNaN(v));
  return {
    pro: u.filter(([, v]) => v >= 60).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => id),
    con: u.filter(([, v]) => v < 40).sort((a, b) => a[1] - b[1]).slice(0, 3).map(([id]) => id),
  };
}

function dist(d, lang) {
  if (Number.isNaN(d)) return null;
  if (d < 1000) return `${Math.round(d / 10) * 10} m`;
  return `${(d / 1000).toLocaleString(lang === "en" ? "en-GB" : "de-DE", { maximumFractionDigits: 1 })} km`;
}

export function plainLine(id, i, cols, state, t, label, extras = {}) {
  const L = state.lang, n = (v, d = 0) => v.toLocaleString(L === "en" ? "en-GB" : "de-DE", { maximumFractionDigits: d });
  if (id === "sm") {
    const chains = state.sm && state.sm.length ? state.sm : ["sm_any"];
    const d = Math.min(...chains.map(k => (cols[`d_${k}`] && !Number.isNaN(cols[`d_${k}`][i]) ? cols[`d_${k}`][i] : Infinity)));
    return d === Infinity ? t("pl_sm_far") : t("pl_sm").replace("{d}", dist(d, L)).replace("{m}", walkMin(d));
  }
  if (id === "tr" && state.mode && state.mode !== "pt") return t(`pl_tr_${state.mode}`).replace("{n}", n(Math.round(cols[`ew15_${state.mode}`][i] / 100) * 100));
  if (id === "ed") return state.sch.map(k => {
    const d = cols[`d_${k}`][i];
    return `${label(`c:${k}`)}: ${Number.isNaN(d) ? t("pl_ed_far") : t("pl_ed").replace("{m}", walkMin(d))}`;
  }).join("; ");
  if (id === "tr") return Number.isNaN(cols.deps[i]) ? t("pl_tr_none") : t("pl_tr").replace("{n}", n(cols.deps[i]));
  if (id === "so") return Number.isNaN(cols.sgb2[i]) ? t("noData") : t("pl_so").replace("{n}", n(cols.sgb2[i]));
  if (id === "pa") {
    const d = dist(cols.d_green[i], L);
    return (d ? t("pl_pa").replace("{d}", d) : t("pl_pa_far")) +
      (Number.isNaN(cols.green_ha[i]) ? "" : t("pl_pa_ha").replace("{ha}", n(cols.green_ha[i], 1)));
  }
  if (id === "si") return t("pl_si");
  if (id === "no") {
    const road = cols.road_db[i], air = cols.air_db[i];
    let s = Number.isNaN(road) ? t("noData") : t("pl_no").replace("{db}", n(road)).replace("{w}", t(`loud_${loudness(road)}`));
    if (!Number.isNaN(air)) s += t("pl_no_air").replace("{db}", n(air));
    return cols.venue_w && cols.venue_w[i] > 6 ? t("pl_no_ven") + s : s;      // same limit as a weakness (utility < 40)
  }
  if (id === "tp") return extras.tripMin == null ? t("c_tp") : t("pl_tp").replace("{m}", n(extras.tripMin));
  if (id.startsWith("c:")) {
    const d = dist(cols[`d_${id.slice(2)}`] ? cols[`d_${id.slice(2)}`][i] : NaN, L);
    return `${label(id)}: ${d ? t("pl_cat").replace("{d}", d) : t("pl_cat_far")}`;
  }
  return label(id);
}

// "A, B, C" -> "A, B u. a."
export function shortZone(name, t) {
  const p = name.split(", ");
  return p.length > 2 ? `${p[0]}, ${p[1]} ${t("andOthers")}` : name;
}

// top list: typical rent of a district per m2 and, with a budget, for the chosen size
export function typicalRent(zone, budget, t, lang) {
  if (!zone) return "";
  const n = (v, d) => v.toLocaleString(lang === "en" ? "en-GB" : "de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
  let s = t("topRent").replace("{r}", n(zone.typ, 2));
  if (budget && +budget.m2 > 0) s += ` · ${t("topRentFor").replace("{m}", n(+budget.m2, 0)).replace("{e}", n(Math.round(zone.typ * budget.m2 / 10) * 10, 0))}`;
  return zone.src === 1 ? `${s} (${t("estimated")})` : s;
}

// new-contract rent for a cell; zone = entry of cells.json rent_zones (src 0 = IHK value, 1 = share of a comparable place)
export function rentLine(value, zone, t, lang) {
  if (Number.isNaN(value) || !zone || zone.typ === null) return null;
  const n = v => v.toLocaleString(lang === "en" ? "en-GB" : "de-DE", { maximumFractionDigits: 1 });
  return {
    text: t("rentLine").replace("{r}", n(value)).replace("{lo}", n(zone.lo)).replace("{hi}", n(zone.hi)),
    note: zone.src === 1 ? t("rentEst").replace("{p}", String(zone.pct)).replace("{ref}", shortZone(zone.ref, t)) : "",
  };
}

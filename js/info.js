// The short texts behind the "i" buttons. Minutes are computed from the thresholds the score uses.
import { THRESHOLDS, childThresholds, nearBy } from "./scoring.js";

const WALK = 80, BIKE = 250;            // metres per minute: about 5 and 15 km/h

function minutes([a, b], speed, way, t) {
  return t("i_minutes").replace("{a}", Math.round(a / speed)).replace("{b}", Math.round(b / speed)).replaceAll("{way}", t(way));
}

export function infoText(id, state, t) {
  const near = nearBy(state.mode), byBike = near === THRESHOLDS.bike;
  const usual = minutes(near, byBike ? BIKE : WALK, byBike ? "i_bike" : "i_walk", t);
  if (id === "sm") return `${t("i_sm")} ${usual}`;
  if (id === "tr") return t(state.mode === "bike" || state.mode === "car" ? `i_tr_${state.mode}` : "i_tr_pt");
  if (id.startsWith("c:")) {
    const k = id.slice(2), child = childThresholds(k);
    if (!child) return `${t("i_cat")} ${usual}`;
    return `${t(k === "kita" ? "i_kita" : "i_school")} ${minutes(child, WALK, "i_walk", t)} ${t(k === "kita" ? "i_kita2" : "i_school2")}`;
  }
  return t(`i_${id}`);
}

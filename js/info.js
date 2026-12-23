// The short texts behind the "i" buttons. Minutes are computed from the thresholds the score uses.
import { THRESHOLDS, shopThresholds, childThresholds, nearBy } from "./scoring.js";

const WALK = 80, BIKE = 250;            // metres per minute: about 5 and 15 km/h

function minutes([a, b], speed, way, t) {
  return t("i_minutes").replace("{a}", Math.round(a / speed)).replace("{b}", Math.round(b / speed)).replaceAll("{way}", t(way));
}

export function infoText(id, state, t) {
  const byBike = nearBy(state.mode) === THRESHOLDS.bike;
  const reach = th => minutes(th, byBike ? BIKE : WALK, byBike ? "i_bike" : "i_walk", t);
  if (id === "sm") return `${t("i_sm")} ${reach(shopThresholds(state.mode))}`;
  if (id === "tr") return t(`i_tr_${state.mode}`);
  if (id === "ed") {
    const range = k => childThresholds(k).map(m => Math.round(m / WALK)).join("–");
    return t("i_ed").replace("{k}", range("kita")).replace("{g}", range("sch_grund")).replace("{o}", range("sch_sek1"));
  }
  if (id.startsWith("c:")) return `${t("i_cat")} ${reach(nearBy(state.mode))}`;
  return t(`i_${id}`);
}

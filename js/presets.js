// Starting points (spec 5.5); the plan fixes their exact content.
import { DEFAULT } from "./state.js";

const base = () => JSON.parse(JSON.stringify(DEFAULT));

export const PRESETS = {
  default: base(),
  family: { ...base(), mode: "pt", w: { sm: 10, tr: 10, so: 15, pa: 20, no: 15, si: 35, ed: 50 } },   // user 2026-12-22: kindergartens matter, playgrounds do not
  carfree: { ...base(), mode: "pt", w: { sm: 25, tr: 35, so: 10, pa: 15, no: 15, si: 35, ed: 10 } },
  commuter: { ...base(), mode: "car", w: { sm: 15, tr: 20, so: 10, pa: 10, no: 10, si: 35, ed: 10, tp: 35 } },
};

// a preset sets mode, weights, chains and categories; the trips weight survives when the preset has none
export function applyPreset(state, name) {
  const p = JSON.parse(JSON.stringify(PRESETS[name]));
  const w = { ...p.w };
  if (w.tp === undefined && state.w && state.w.tp !== undefined) w.tp = state.w.tp;
  return { ...JSON.parse(JSON.stringify(state)), mode: p.mode, w, sm: p.sm, sch: p.sch, cats: p.cats };
}

// importance buttons: egal / etwas / wichtig / sehr wichtig
export const LEVELS = [0, 10, 20, 35];
export function levelOf(w) {
  let best = 0;
  for (let k = 1; k < LEVELS.length; k++) if (Math.abs(w - LEVELS[k]) <= Math.abs(w - LEVELS[best])) best = k;
  return best;
}

// which quick start the current weights belong to (travel mode and trips weight may differ), else null
export function presetOf(state) {
  const key = s => { const { tp, ...w } = s.w; return JSON.stringify([w, s.cats, s.sm, s.sch].map(x => Object.entries(x).sort())); };
  return Object.keys(PRESETS).find(n => key(PRESETS[n]) === key(state)) || null;
}

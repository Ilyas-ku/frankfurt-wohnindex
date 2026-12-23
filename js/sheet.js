// Phone layout: the panel is a bottom sheet with three positions (peek / half / full).
export const SHEETS = ["peek", "half", "full"];
export function sheetTop(pos, vh) {
  return pos === "full" ? Math.round(vh * 0.06) : pos === "half" ? Math.round(vh * 0.45) : vh - 150;
}
// where the map centres on a phone: in the free strip between the legend and the half-open panel
export const focusY = vh => Math.round(sheetTop("half", vh) * 0.74);
export function snapSheet(top, vh) {
  return SHEETS.reduce((a, b) => (Math.abs(sheetTop(b, vh) - top) < Math.abs(sheetTop(a, vh) - top) ? b : a));
}
export const nextSheet = pos => SHEETS[(SHEETS.indexOf(pos) + 1) % SHEETS.length];

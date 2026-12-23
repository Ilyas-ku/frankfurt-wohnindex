// Settings panel. render() rebuilds it; every input edits a fresh copy of the live state
// (getState) and hands it to onChange(next, rerender).
import { catLabel } from "./i18n.js";
import { PRESETS, applyPreset, presetOf, LEVELS, levelOf } from "./presets.js";
import { infoText, infoLink } from "./info.js";
import { MODES, DEFAULT } from "./state.js";
import { legendHtml } from "./overlay.js";

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const W5 = ["sm", "tr", "so", "pa", "no", "si", "ed"];
const SCHOOL = ["kita", "sch_grund", "sch_sek1", "sch_gym", "sch_igs", "sch_alt"];
const CHAINS = ["sm_rewe", "sm_aldi", "sm_lidl", "sm_netto", "sm_edeka", "sm_penny", "sm_norma", "sm_bio", "sm_large"];
const TIMES = Array.from({ length: 17 }, (_, i) => { const m = 360 + 15 * i; return String(Math.floor(m / 60)).padStart(2, "0") + String(m % 60).padStart(2, "0"); });

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "on") for (const [ev, f] of Object.entries(v)) e.addEventListener(ev, f);
    else if (k === "text") e.textContent = v;
    else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids) if (k) e.append(k);
  return e;
}

// "i" button plus its hidden text; open ones stay open when the panel is rebuilt
const openInfo = new Set();
function info(id, label, state, t) {
  const pid = `info-${id.replace(":", "-")}`;
  const text = el("p", { class: "info", id: pid, hidden: !openInfo.has(id), text: infoText(id, state, t) }), link = infoLink(id, t);
  if (link) text.append(" ", el("a", { href: link.href, target: "_blank", rel: "noopener", text: link.text }));
  const btn = el("button", { class: "i", type: "button", text: "i", "aria-label": `${t("i_open")}: ${label}`, "aria-controls": pid,
    "aria-expanded": String(openInfo.has(id)), on: { click: () => {
      openInfo.has(id) ? openInfo.delete(id) : openInfo.add(id);
      text.hidden = !openInfo.has(id);
      btn.setAttribute("aria-expanded", String(openInfo.has(id)));
    } } });
  return { btn, text };
}

// four importance buttons instead of a 0-50 slider; level 0 on an optional category removes it
function importance(id, label, state, w, set, t, hint = null, more = null) {
  const cur = levelOf(w ?? 0), i = info(id, label, state, t);
  return el("div", { class: "imp" }, el("div", { class: "imp-l" }, el("span", { text: label }), hint ? el("span", { class: "muted small", text: " · " + hint }) : null, i.btn), i.text,
    el("div", { class: "seg lvl", role: "group", "aria-label": label }, ...LEVELS.map((v, k) => el("button", {
      text: t(`lvl_${k}`), "aria-pressed": String(cur === k), on: { click: () => set(v) } }))), more);
}

// "choose exactly" part of a row, folded; the closed line already names the choice
const openSub = new Set();
function choice(id, title, keys, chosen, lang, onToggle, note, all = null) {
  const names = chosen.filter(k => keys.includes(k)).map(k => catLabel({ key: k }, lang));
  return el("details", { class: "sub", open: openSub.has(id), on: { toggle: e => { e.target.open ? openSub.add(id) : openSub.delete(id); } } },
    el("summary", { text: `${title}: ${names.length ? names.join(", ") : all}` }),
    el("div", { class: "chips" }, ...keys.map(k => el("label", {}, el("input", { type: "checkbox", checked: chosen.includes(k),
      on: { change: e => onToggle(k, e.target.checked) } }), " " + catLabel({ key: k }, lang)))),
    note ? el("p", { class: "note", text: note }) : null);
}

let fineOpen = false;

// opts.places: {status: {computing, outside: Set, names: [], picking, searchMsg}, pick(), search(q), removed(k)}
export function render(root, getState, meta, t, onChange, opts) {
  const state = getState(), lang = state.lang;
  const edit = (fn, re = true) => { const s = clone(getState()); fn(s); onChange(s, re); };
  root.replaceChildren();
  const head = (title, id) => { const i = id && info(id, title, state, t); return [el("h2", {}, el("span", { text: title }), i && i.btn), i && i.text]; };
  const sec = (title, ...kids) => { const x = el("section", {}, ...(Array.isArray(title) ? title : head(title)), ...kids); root.append(x); return x; };

  if (opts && opts.places) root.append(placesSection(state, t, opts.places, edit));

  sec(t("q_mode"), el("div", { class: "seg", role: "group" }, ...MODES.map(m => el("button", {
    text: t(`m_${m}`), "aria-pressed": String(state.mode === m), on: { click: () => edit(s => { s.mode = m; }) } }))),
    state.mode === "car" ? el("p", { class: "note", text: t("carNote") }) : null);

  sec(t("q_important"),
    el("div", { class: "seg presets" },
      ...Object.keys(PRESETS).map(name => el("button", { class: "small-btn",
        text: t(`p_${name}`), "aria-pressed": String(presetOf(state) === name), on: { click: () => edit(s => { Object.assign(s, applyPreset(s, name)); }) } }))),
    state.w.si > 0 ? el("p", { class: "note mark", text: t("si_note") }) : null,
    fineBox(state, meta, t, edit, head));

  const b = state.budget || { kind: "off" };
  const num = (key, label, val) => el("label", {}, el("input", { type: "number", min: 0, step: key === "m2" ? 5 : 50, value: val ?? "",
    "aria-label": label, on: { input: e => edit(s => { if (s.budget) s.budget[key] = e.target.value === "" ? "" : +e.target.value; }, false) } }), " " + label);
  const kinds = el("div", { class: "seg", role: "group" }, ...["off", "rent"].map(k => el("button", {
    text: t(`b_${k}`), "aria-pressed": String(b.kind === k), on: { click: () => edit(s => {
      s.budget = k === "off" ? null : { kind: "rent", eurMonth: 1000, m2: 70 };
    }) } })));
  const fields = b.kind === "rent" ? el("div", {}, el("div", { class: "budget" }, num("eurMonth", t("eurMonth"), b.eurMonth), num("m2", t("m2"), b.m2)),
    el("p", { class: "note", text: t("rentNote") }))
    : null;
  sec(head(t("budget"), "budget"), kinds, fields);

  const ov = el("label", {}, el("input", { type: "checkbox", checked: state.overlay, on: { change: e => edit(s => { s.overlay = e.target.checked; }) } }),
    " " + t("overlay"));
  sec(t("overlay"), ov, el("p", { class: "note", text: t("overlayNote") }),
    state.overlay ? el("p", { class: "small", text: t("overlayPlans") }) : null,
    state.overlay ? (() => { const d = el("div", { class: "note" }); d.innerHTML = legendHtml(t); d.append(el("p", { text: t("overlayDisclaimer") })); return d; })() : null);

}

// every criterion in detail, folded behind one button: the quick starts are enough for a first look
function fineBox(state, meta, t, edit, head) {
  const lang = state.lang;
  const fine = el("details", { class: "fine", open: fineOpen, on: { toggle: e => { fineOpen = e.target.open; } } }, el("summary", { text: t("fine") }));
  const fsec = (title, ...kids) => fine.append(el("section", {}, ...title, ...kids));
  const toggle = (key, none, empty) => (k, on) => edit(s => {
    const set = new Set(s[key].filter(x => x !== none));
    on ? set.add(k) : set.delete(k);
    s[key] = set.size ? [...set] : empty;
  });
  const more = {
    sm: () => choice("sm", t("pickChains"), CHAINS, state.sm, lang, toggle("sm", "sm_any", ["sm_any"]), t("chainsHint"), t("chainsAll")),
    ed: () => choice("ed", t("pickTypes"), SCHOOL, state.sch, lang, toggle("sch", null, [...DEFAULT.sch])),
  };
  const hint = { tr: t(`c_tr_hint_${state.mode}`) };
  fine.append(...W5.map(k => importance(k, t(`c_${k}`), state, state.w[k], v => edit(s => { s.w[k] = v; }), t, hint[k] || null, more[k] ? more[k]() : null)));
  if (state.places.length) fine.append(importance("tp", t("c_tp"), state, state.w.tp, v => edit(s => { s.w.tp = v; }), t));
  const catSet = k => v => edit(s => { if (v === 0) delete s.cats[k]; else s.cats[k] = v; });
  const osm = meta.categories.filter(c => c.group === "osm");
  const pick = el("select", { "aria-label": t("addCat"), on: { change: e => {
    if (e.target.value) edit(s => { s.cats[e.target.value] = LEVELS[2]; });
  } } }, el("option", { value: "", text: t("addCatPick") }),
  ...osm.filter(c => !(c.key in state.cats)).map(c => el("option", { value: c.key, text: catLabel(c, lang) }))
    .sort((a, b) => a.textContent.localeCompare(b.textContent, lang)));
  fsec(head(t("addCat")), ...osm.filter(c => c.key in state.cats).map(c => importance(`c:${c.key}`, catLabel(c, lang), state, state.cats[c.key], catSet(c.key), t)), pick);
  return fine;
}

function placesSection(state, t, P, edit) {
  const st = P.status;
  const box = el("section", {}, el("h2", { text: t("q_places") }), el("p", { class: "note", text: t("placesHint") }));
  state.places.forEach((p, k) => {
    const sel = (opts, val, on, label) => el("select", { "aria-label": label, on: { change: e => on(e.target.value) } },
      ...opts.map(([v, txt]) => el("option", { value: v, text: txt, selected: v === val })));
    const name = st.names[k] || `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`;
    const head = el("div", { class: "place-head" }, el("b", { text: `${t("placeN")} ${k + 1}:` }), el("span", { text: name, title: name }),
      el("button", { text: "×", title: t("remove"), "aria-label": t("remove"), on: { click: () => { P.removed(k); edit(s => { s.places.splice(k, 1); if (!s.places.length) s.view = "score"; }, true); } } }));
    const modes = sel(["best", "bike", "pt", "car"].map(m => [m, t(m === "best" ? "m_best" : `m_${m}`)]), p.mode,
      v => edit(s => { s.places[k].mode = v; }, true), t("mode"));
    const trips = el("input", { type: "number", min: 1, max: 14, value: p.trips, "aria-label": t("trips"),
      on: { change: e => edit(s => { s.places[k].trips = Math.min(14, Math.max(1, Math.round(+e.target.value || 1))); }, true) } });
    const time = sel(TIMES.map(v => [v, `${v.slice(0, 2)}:${v.slice(2)}`]), p.time, v => edit(s => { s.places[k].time = v; }, true), t("arrive"));
    box.append(el("div", { class: "place" }, head, el("div", { class: "budget" }, modes, el("label", {}, t("arrive") + " ", time)),
      el("div", { class: "budget" }, el("label", {}, trips, " " + t("trips"))),
      p.mode === "car" || p.mode === "best" ? el("p", { class: "note", text: t("carNote") }) : null,
      st.outside.has(k) ? el("p", { class: "flag", text: t("outside") }) : null));
  });
  if (state.places.length < 2) {
    const q = el("input", { type: "search", placeholder: t("searchAddr"), "aria-label": t("searchAddr") });
    const go = () => { if (q.value.trim()) P.search(q.value.trim()); };
    q.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
    box.append(el("div", { class: "budget" }, el("button", { text: t("addPlace"), "aria-pressed": String(!!st.picking), on: { click: P.pick } })),
      el("div", { class: "budget" }, q, el("button", { text: t("search"), on: { click: go } })));
    if (st.picking) box.append(el("p", { class: "note", text: t("pickHint") }));
    if (st.searchMsg) box.append(el("p", { class: "flag", text: st.searchMsg }));
  } else box.append(el("p", { class: "note", text: t("maxPlaces") }));
  if (st.computing) box.append(el("p", { class: "note", text: t("computing") }));
  if (state.places.length) box.append(el("h2", { text: t("view") }), el("div", { class: "seg", role: "group" },
    ...["score", "time", "mode"].map(v => el("button", { text: t(`v_${v}`), "aria-pressed": String(state.view === v),
      on: { click: () => edit(s => { s.view = v; }, true) } }))));
  return box;
}

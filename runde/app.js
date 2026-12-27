"use strict";
{
// ---------- Hilfen ----------
const $ = id => document.getElementById(id), esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const pad = n => String(n).padStart(2, "0"), num = n => n.toLocaleString("de-DE", {maximumFractionDigits: 1}), sum = a => a.reduce((x, y) => x + y, 0);
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, toDate = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d || 1); };
const today = () => iso(new Date()), add = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); }, diff = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
const monday = s => add(s, -((toDate(s).getDay() + 6) % 7)), lastDay = (s, plus = 0) => { const d = toDate(s); return iso(new Date(d.getFullYear(), d.getMonth() + 1 + plus, 0)); };
const fmt = (s, o = {day: "numeric", month: "long"}) => toDate(s).toLocaleDateString("de-DE", o), fmtY = s => fmt(s, {day: "numeric", month: "long", year: "numeric"}), fmtM = m => fmt(m, {month: "long", year: "numeric"});
const addM = (m, n) => { const d = toDate(m); return iso(new Date(d.getFullYear(), d.getMonth() + n, 1)).slice(0, 7); };
const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"], clone = o => JSON.parse(JSON.stringify(o));

// ---------- Zustand und Speicher: S[Sammlung][Dokument] ----------
const COLS = ["goals", "rounds", "days", "weeks", "months", "trips", "texts", "people", "settings"];
let S = Object.fromEntries(COLS.map(c => [c, {}])), db = null, assets = null, downloads = null, loaded = false;
const TABS = ["heute", "ziele", "journal"];
let ui = {v: "heute", sub: "woche", day: today(), kind: "H", max: 99, show: 40};
const dirty = new Set(), busy = new Set(), timers = {};
const norm = o => JSON.stringify(o, (k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v);
const doc = (c, id) => S[c][id] ??= {}, main = () => doc("settings", "main"), foot = t => $("foot").textContent = t;
async function flush(k) {
  if (busy.has(k) || !dirty.has(k) || !db) return;
  busy.add(k); dirty.delete(k);
  const [c, id] = k.split("/");
  try { S[c][id] ? await db.doc(k).set(clone(S[c][id])) : await db.doc(k).delete(); foot("Gespeichert"); }
  catch (e) { foot("Letzte Änderung nicht gespeichert. Lade unter Journal, Archiv eine Sicherung herunter."); }
  busy.delete(k); if (dirty.has(k)) flush(k);
}
function save(c, id) { packed = null; const k = c + "/" + id; dirty.add(k); clearTimeout(timers[k]); timers[k] = setTimeout(flush, 500, k); }
const flushAll = () => [...dirty].forEach(flush);
function drop(c, id) { delete S[c][id]; save(c, id); }
// Pfad: "weeks/2027-01-04/grat.0"
const parse = p => { const [c, id, f] = p.split("/"); return [c, id, f.split(".")]; };
const get = p => { const [c, id, f] = parse(p); return f.reduce((o, k) => o?.[k], c === "goals" ? G(id) : S[c][id]); };
function put(p, v) { const [c, id, f] = parse(p); let o = doc(c, id); f.slice(0, -1).forEach(k => o = o[k] ??= {}); o[f.at(-1)] = v; save(c, id); }

// ---------- Ziele ----------
const BASE = Object.fromEntries(GOALS.map(g => [g.id, g]));
const G = id => ({...BASE[id], ...S.goals[id], id}), goals = () => [...new Set([...Object.keys(BASE), ...Object.keys(S.goals)])].map(G).filter(g => g.t && !g.off);
const focusable = g => "HPX".includes(g.k);
const effort = g => g.k === "J" ? "läuft mit" : g.k === "H" || (g.k === "P" && g.h) ? (+g.h ? `ca. ${num(+g.h)} h pro Woche` : "kaum Zeit") : +g.o ? `ca. ${num(+g.o)} h` : "kaum Zeit";
const REP = {"1M": "einmal im Monat", "2M": "zweimal im Monat", "1Q": "einmal im Quartal"};
const per = (s, p) => p === "M" ? s.slice(0, 7) : s.slice(0, 4) + Math.ceil(+s.slice(5, 7) / 3);
const isDone = g => { const d = g.done || []; return g.rep ? d.filter(x => per(x.d, g.rep[1]) === per(today(), g.rep[1])).length >= +g.rep[0] : d.length > 0; };
const load = ids => { const gs = ids.map(G); return sum(gs.map(g => g.k === "H" || g.h ? +g.h || 0 : (+g.o || 0) / 13)) - sum(gs.filter(g => ids.includes(g.inc)).map(g => +G(g.inc).h || 0)); };
const meta = g => `${esc(AREAS[g.a] || "Ohne Bereich")}, ${effort(g)}${g.rep ? ", " + REP[g.rep] : ""}${g.due && !isDone(g) ? ` <span class="tag ${diff(today(), g.due) < 32 ? "due" : ""}">bis ${fmt(g.due)}</span>` : ""}${g.maybe ? ' <span class="tag">vielleicht</span>' : ""}`;

// ---------- Runden ----------
const active = () => { const id = Object.keys(S.rounds).filter(k => k !== "draft" && !S.rounds[k].closed).sort((a, b) => S.rounds[b].start.localeCompare(S.rounds[a].start))[0]; return id ? {...S.rounds[id], id} : null; };
function endFor(start, len) {
  if (len === "M") { const e = lastDay(start); return diff(start, e) < 21 ? lastDay(start, 1) : e; }
  const rest = 2 - toDate(start).getMonth() % 3, e = lastDay(start, rest); return diff(start, e) < 42 ? lastDay(start, rest + 3) : e;
}
function habit(r, id) {
  const n = +r.plans[id].n || 1, weeks = [];
  for (let w = monday(r.start); w <= r.end; w = add(w, 7)) {
    const a = w > r.start ? w : r.start, b = add(w, 6) < r.end ? add(w, 6) : r.end, len = diff(a, b) + 1;
    let done = 0; for (let i = 0; i < len; i++) if (S.days[add(a, i)]?.h?.[id]) done++;
    weeks.push({w, target: Math.round(n * len / 7), done, past: b < today()});
  }
  const reserve = Math.max(1, Math.round(sum(weeks.map(w => w.target)) * .2)), used = sum(weeks.filter(w => w.past).map(w => Math.max(0, w.target - w.done)));
  return {weeks, reserve, used, of: w => weeks.find(x => x.w === w) || {target: 0, done: 0}};
}
const steps = p => Object.values(p.steps || {}).filter(s => s.t), stepText = p => `${steps(p).filter(s => s.d).length} von ${steps(p).length} Schritten`;
const FIRST = "2027-01-01", nextStart = () => today() > FIRST ? today() : FIRST;
const firstUse = () => { const d = [...Object.keys(S.rounds).filter(k => k !== "draft").map(k => S.rounds[k].start), ...Object.keys(S.days)].sort()[0] || today(); return d > FIRST ? d : FIRST; }; // Probeeinträge davor zählen nicht
const dueWeek = () => { const d = (toDate(today()).getDay() + 6) % 7, w = monday(today()); return d >= 4 ? w : add(w, -7); };
const dueMonth = () => +today().slice(8) > 7 ? today().slice(0, 7) : addM(today().slice(0, 7), -1);
const openWeek = () => { const w = dueWeek(); return S.weeks[w]?.done || add(w, 6) < firstUse() ? monday(today()) : w; };

// ---------- Bausteine ----------
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l5 5 9-11"/></svg>';
const B = (act, x, label, cls = "", extra = "") => `<button data-act="${act}" data-x="${esc(x)}" class="${cls}" ${extra}>${label}</button>`;
const P = (act, x, label, on, extra = "") => B(act, x, label, "", `aria-pressed="${!!on}" ${extra}`);
const CK = (act, x, on, name) => B(act, x, CHECK, "ck", `aria-pressed="${!!on}" aria-label="${esc(name)}"`);
const I = (path, label, ph = "", type = "text", extra = "") => `<label>${label}<input id="${esc(path)}" data-b="${esc(path)}" type="${type}" value="${esc(get(path))}" placeholder="${esc(ph)}" ${extra}></label>`;
const TA = (path, label, ph = "") => `<label>${label}<textarea id="${esc(path)}" data-b="${esc(path)}" placeholder="${esc(ph)}">${esc(get(path))}</textarea></label>`;
const SEL = (path, label, opts) => `<label>${label}<select id="${esc(path)}" data-b="${esc(path)}" data-r="1">${opts.map(([v, t]) => `<option value="${v}"${String(get(path) ?? "") === String(v) ? " selected" : ""}>${t}</option>`).join("")}</select></label>`;
const why = id => B("tip", id, "Warum?", "txt"), band = (html, cls = "") => `<div class="band ${cls}"><div class="in">${html}</div></div>`;
const head = (h, tip = "") => `<div class="row sp"><h2>${h}</h2>${tip && why(tip)}</div>`, li = (l, m, r) => `<div class="li${l ? "" : " n"}">${l}<div>${m}</div><div class="row">${r}</div></div>`;
const pager = (act, label, next) => `<div class="row">${B(act, -1, "Zurück", "txt")}<b>${label}</b>${next ? B(act, 1, "Weiter", "txt") : ""}</div>`;
function track(r) {
  const n = r ? Math.ceil((diff(monday(r.start), r.end) + 1) / 7) : 13, d = "M260 264H370A114 114 0 0 0 370 36H150A114 114 0 0 0 150 264H260";
  const t = r ? diff(r.start, today()) + 1 : 0, len = r ? diff(r.start, r.end) + 1 : 1;
  const big = !r ? "Bereit" : t < 1 ? `In ${1 - t} ${t === 0 ? "Tag" : "Tagen"}` : t > len ? "Ziel" : `Tag ${t}`, small = !r ? "Wähle deine Runde" : t < 1 ? "geht es los" : t > len ? "Zeit für den Rückblick" : `von ${len}`;
  return `<svg class="track" viewBox="0 0 520 300" role="img" aria-label="${big} ${small}"><path d="${d}" fill="none" stroke="#0c3a8c" stroke-width="58"/><rect x="66" y="66" width="388" height="168" rx="84" style="fill:var(--grass)"/>${Array.from({length: n}, (_, i) => `<path d="${d}" fill="none" pathLength="${n}" stroke="${r && S.weeks[add(monday(r.start), i * 7)]?.done ? "#ffd21f" : "#fff"}" stroke-opacity="${r && S.weeks[add(monday(r.start), i * 7)]?.done ? 1 : .3}" stroke-width="26" stroke-dasharray=".9 ${n}" stroke-dashoffset="${-i - .05}"/>`).join("")}<text x="260" y="156" font-size="58" font-weight="700">${big}</text><text x="260" y="190" font-size="24">${small}</text><circle id="run" data-f="${Math.min(1, Math.max(0, (t - .5) / len))}" data-d="${d}" r="15" fill="#fff" stroke="#10192e" stroke-width="5"/></svg>`;
}
const people = () => Object.entries(S.people).map(([id, p]) => ({id, ...p})).filter(p => p.name).sort((a, b) => (a.last || "").localeCompare(b.last || ""));
const personMeta = p => p.last ? (diff(p.last, today()) < 1 ? "heute gemeldet" : `zuletzt vor ${diff(p.last, today())} ${diff(p.last, today()) === 1 ? "Tag" : "Tagen"}`) : "noch nicht gemeldet";
const bday = p => { if (!p.b) return 999; const t = today(), y = +t.slice(0, 4), c = [y, y + 1].map(y => iso(new Date(y, +p.b.slice(5, 7) - 1, +p.b.slice(8)))).find(d => d >= t); return diff(t, c); };

// ---------- Was passt jetzt? ----------
// Jeder Vorschlag hat eine Dringlichkeit p von 0 bis 100. Ab 70 steht er in der Zusammenfassung.
const TIMES = [[5, "5 Minuten"], [30, "30 Minuten"], [120, "2 Stunden"], [300, "Halber Tag"]];
const hour = () => new Date().getHours(), weekend = () => [0, 6].includes(new Date().getDay());
const freeTime = () => ui.min || (hour() >= 21 || hour() < 6 ? 5 : weekend() && hour() < 18 ? 120 : 30);
const dur = m => m < 60 ? `ca. ${m} Min.` : `ca. ${num(m / 60)} Std.`, q = t => `„${t}“`, days = n => n === 1 ? "1 Tag" : `${n} Tagen`;
const isLocal = () => !!window.claude?.local, filled = d => S.days[d]?.mood || S.days[d]?.line || S.days[d]?.text || S.days[d]?.photo;
const evening = () => hour() >= 18 || hour() < 4, eveDay = () => hour() < 4 ? add(today(), -1) : today();
function ideas(r) {
  const t = today(), out = [], w = dueWeek(), m = dueMonth(), dow = (toDate(t).getDay() + 6) % 7, pp = people(), joy = main().joy || {};
  // k Schlüssel, p Dringlichkeit, m Minuten, t Titel, why Begründung, say Kurzfassung, l Haken, r Knopf
  const push = o => out.push(o);
  if (!r) push({k: "wahl", p: 100, m: 5, t: S.rounds.draft ? "Auswahl für die Runde fortsetzen" : "Ein oder zwei Ziele wählen", why: "Danach weiß diese Seite, was für dich dran ist", say: "dir fehlt noch ein Fokus für die nächste Zeit", r: B("wizard", "", "Wählen", "go")});
  if (r && diff(t, r.end) < 7) push({k: "ende", p: 95, m: 15, t: t > r.end ? "Runde abschließen" : "Runde zu Ende bringen", why: `Letzter Tag: ${fmt(r.end)}. Kurz zurückblicken, dann neu wählen`, say: t > r.end ? "deine Runde ist vorbei" : `deine Runde endet am ${fmt(r.end)}`, r: B("close", "", "Öffnen", "go")});
  if (r && t >= r.start && t <= r.end) r.picks.forEach(id => {
    const p = r.plans[id], path = `${r.id}/${id}`;
    if (p.k === "H") {
      const now = habit(r, id).of(monday(t)), rest = now.target - now.done, end = add(monday(t), 6) < r.end ? add(monday(t), 6) : r.end, left = diff(t, end) + 1;
      if (rest > 0 && !S.days[t]?.h?.[id]) push({k: id, p: 50 + 40 * Math.min(1, rest / left), m: Math.max(5, Math.round((+G(id).h || 0) * 12 / (+p.n || 1)) * 5), flex: 1, alt: p.alt, t: esc(p.t), why: `${now.done} von ${now.target} in dieser Woche, ${left > 1 ? `noch ${left} Tage Zeit` : "heute ist der letzte Tag"}${p.cue ? `. ${esc(p.cue)}` : ""}`, say: rest >= left ? `${q(esc(p.t))} braucht heute eine Einheit` : `bei ${q(esc(p.t))} ${rest === 1 ? "fehlt" : "fehlen"} noch ${rest} in ${days(left)}`, l: CK("tick", `${t}/${id}`, false, p.t + " heute gemacht")});
    } else {
      const open = Object.entries(p.steps || {}).filter(([, s]) => s.t), next = open.find(([, s]) => !s.d); if (!next) return;
      const lag = (diff(r.start, t) + 1) / (diff(r.start, r.end) + 1) - open.filter(([, s]) => s.d).length / open.length, idle = diff([r.start, ...open.map(([, s]) => s.d || "")].sort().at(-1), t);
      push({k: id, p: Math.min(94, 50 + 40 * Math.max(0, lag) + (idle >= 7 ? Math.min(25, idle) : 0)), m: 20, t: esc(next[1].t), why: `Nächster Schritt für ${q(esc(p.t))}${idle >= 7 ? `, seit ${days(idle)} ruht es` : ""}. 20 Minuten anfangen reicht`, say: idle >= 7 ? `${q(esc(p.t))} ruht seit ${days(idle)}` : `${q(esc(p.t))} liegt hinter dem Zeitplan`, l: CK("step", `${path}/${next[0]}`, false, next[1].t + " erledigt")});
    }
  });
  if ((dow >= 4 || dow <= 1) && add(w, 6) >= firstUse() && !S.weeks[w]?.done) push({k: "woche" + w, p: dow === 6 || dow <= 1 ? 80 : 58, m: 20, t: "Wochencheck", why: `${fmt(w)} bis ${fmt(add(w, 6))}: Was lief, wofür bist du dankbar, was kommt als Nächstes?`, say: "der Wochencheck steht an", r: B("week", w, "Öffnen", "go")});
  if ((+t.slice(8) >= 27 || +t.slice(8) <= 7) && lastDay(m) >= firstUse() && !S.months[m]?.done) push({k: "monat" + m, p: +t.slice(8) <= 7 ? 72 : 60, m: 45, t: "Monatsrückblick", why: `${fmtM(m)}: ${enough(m) ? "Erst ansehen, dann kurz nachdenken" : "Highlights, Tiefenfrage, passt der Fokus noch?"}`, say: "der Monatsrückblick steht an", r: enough(m) ? B("reel", m, "Abspielen", "go") : B("month", m, "Öffnen", "go")});
  const y = add(t, -1); if (S.days[y]?.next && !S.days[y].nextd) push({k: "next", p: 78, m: 10, t: esc(S.days[y].next), why: "Gestern Abend für heute notiert", say: `${q(esc(S.days[y].next))} hast du dir vorgenommen`, l: CK("next", y, false, S.days[y].next + " erledigt")});
  pp.forEach(p => { const b = bday(p); if (b < 8 && p.last !== t) push({k: "geb" + p.id, p: b ? 52 : 92, m: 10, t: b ? `Geburtstag von ${esc(p.name)} vorbereiten` : `${esc(p.name)} zum Geburtstag anrufen`, why: b ? `Am ${fmt(add(t, b))}` : "Anrufen statt schreiben", say: `${esc(p.name)} hat heute Geburtstag`, r: b ? "" : B("contact", p.id, "Gemeldet")}); });
  const p0 = pp.find(p => bday(p) > 7), gap = p0?.last ? diff(p0.last, t) : 60;
  if (p0 && gap >= 7) push({k: "mensch" + p0.id, p: 30 + 25 * Math.min(1, gap / 60), m: 5, t: `Bei ${esc(p0.name)} melden`, why: `${personMeta(p0)}. Eine kurze Nachricht genügt`, r: B("contact", p0.id, "Gemeldet")});
  if (!pp.length) push({k: "namen", p: 31, m: 5, t: "Wichtige Menschen eintragen", why: "Fünf Namen genügen. Dann erinnert dich diese Seite daran, dich zu melden", r: B("sub", "menschen", "Eintragen")});
  if (!(joy.t && joy.d >= t)) push({k: "freude", p: 33, m: 5, t: "Etwas planen, auf das du dich freust", why: "Ein Termin in den nächsten sechs Wochen", r: B("joy", "", "Eintragen")});
  if (isLocal() && firstUse() < add(t, -14) && diff(main().backup || "2026-01-01", t) > 30) push({k: "sicherung", p: 62, m: 1, t: "Sicherung speichern", why: main().backup ? `Letzte Sicherung: ${fmt(main().backup)}` : "Deine Einträge liegen nur auf diesem Gerät", r: B("export", "", "Sichern")});
  goals().filter(g => (g.k === "M" || (g.k === "X" && g.star)) && !isDone(g) && !g.maybe && !r?.picks.includes(g.id)).forEach((g, i) => {
    const m = Math.round((+g.o || .15) * 60 / 5) * 5, d = g.due ? diff(t, g.due) : 99;
    push({k: g.id, p: d < 0 ? 88 : d < 32 ? 50 + 38 * (1 - d / 32) : (weekend() ? 45 : 36) + (g.star ? 10 : 0) + 4 * Math.min(1, m / freeTime()) + (i * 7 + +t.slice(8)) % 5, m, t: esc(g.t), why: `${esc(g.c)}${d < 32 ? `. ${d < 0 ? "War fällig am" : "Fällig am"} ${fmt(g.due)}` : ""}`, say: g.due && `${q(esc(g.t))} ist ${d < 0 ? "überfällig" : `bis ${fmt(g.due)} fällig`}`, l: CK("done", g.id, false, g.t + " erledigt")});
  });
  const skip = main().skip?.d === t ? main().skip.k : {};
  return out.filter(o => !skip[o.k]).sort((a, b) => b.p - a.p);
}
// Füllt die freie Zeit nach Dringlichkeit, höchstens drei bis fünf Vorschläge
function fit(list, min) {
  const out = []; let rest = min;
  for (const o of list) { const short = o.flex && o.m > rest && rest >= 20; if (out.length < (min < 100 ? 3 : min < 200 ? 4 : 5) && (o.m <= rest || short)) { out.push({...o, short}); rest -= short ? 20 : o.m; } }
  return out;
}
const join = a => a.length > 1 ? a.slice(0, -1).join(", ") + " und " + a.at(-1) : a[0] || "", cap = s => s.replace(/^\p{Ll}/u, c => c.toUpperCase());
function doneToday(r) {
  const t = today(), l = [];
  r?.picks.forEach(id => { const p = r.plans[id]; if (S.days[t]?.h?.[id]) l.push(p.t); steps(p).forEach(s => s.d === t && l.push(s.t)); });
  goals().forEach(g => "MX".includes(g.k) && (g.done || []).some(x => x.d === t) && l.push(g.t));
  people().forEach(p => p.last === t && l.push(`bei ${p.name} gemeldet`)); if (Object.values(S.weeks).some(w => w.done === t)) l.push("Wochencheck"); if (Object.values(S.months).some(w => w.done === t)) l.push("Monatsrückblick"); if (filled(t)) l.push("Tageseintrag"); Object.values(S.days).forEach(x => x.nextd === t && l.push(x.next));
  return l.map(esc);
}

// ---------- Ansichten ----------
function goalCard(r, id) {
  const p = r.plans[id], g = G(id), path = `${r.id}/${id}`; let body = "";
  if (p.k === "H") {
    const h = habit(r, id), w = monday(ui.day), now = h.of(w), left = h.reserve - h.used;
    body = `<div class="wk">${DAYS.map((n, i) => { const d = add(w, i), ok = d >= r.start && d <= r.end && d <= today(); return P("tick", `${d}/${id}`, `${n}<small style="color:inherit">${+d.slice(8)}.</small>`, S.days[d]?.h?.[id], ok ? "" : "disabled"); }).join("")}</div>
    <p><b>${now.done} von ${now.target}</b> ${w === monday(today()) ? "in dieser Woche" : "in jener Woche"}. ${left >= 0 ? `Reserve: ${left} von ${h.reserve} übrig.` : `<span class="warn">Reserve aufgebraucht.</span> Plane lieber weniger, das du sicher schaffst.`}</p>`;
  } else {
    const open = Object.entries(p.steps || {}).filter(([, s]) => s.t), next = open.find(([, s]) => !s.d)?.[0];
    body = `<p style="margin-top:8px">${stepText(p)}</p>` + open.map(([i, s]) => li(CK("step", `${path}/${i}`, s.d, s.t), `<span class="${i === next ? "now" : ""}">${esc(s.t)}</span>${i === next ? "<small>Als Nächstes</small>" : ""}`, "")).join("") + (open.length && !next ? "<p style='margin-top:12px'><b>Alle Schritte erledigt.</b> Du kannst die Runde abschließen und neu wählen.</p>" : "");
  }
  return `<div><h3>${esc(p.t)}</h3><small>${esc(p.c)}</small>${body}${p.obs && p.alt ? `<div class="ifthen">Wenn ${esc(p.obs)}, dann ${esc(p.alt)}.</div>` : ""}<div class="row">${B("plan", id, "Plan ändern")}${id === "sport1" ? why("lauf") : ""}</div></div>`;
}
// Die vier Dinge am Abend: Stimmung, Foto, Motto, eine Sache für morgen
const img = (id, alt, cls = "photo") => `<img class="${cls}" src="${esc(src(id))}" alt="${esc(alt)}" loading="lazy">`;
function four(d) {
  const x = S.days[d] || {};
  return `<div class="mood" role="group" aria-label="Stimmung">${MOODS.map((m, i) => P("mood", `${d}/${i + 1}`, m, x.mood === i + 1)).join("")}</div><div class="eve">
    ${x.photo ? `<div class="shot">${img(x.photo, "Foto vom " + fmt(d), "")}${assets ? B("shotdel", d, "Entfernen") : ""}</div>` : assets ? `<label class="shot"><input type="file" accept="image/*" data-shot="${d}"><span>Foto des Tages</span></label>` : ""}
    <div class="gap" style="margin:0">${I(`days/${d}/line`, "Motto des Tages", "Dein erster Gedanke")}${add(d, 1) >= today() || x.next ? I(`days/${d}/next`, "Eine Sache für morgen", "Klein und konkret") : ""}</div></div>`;
}
// Erinnerung an denselben Tag vor einem Jahr, einem Monat oder einer Woche
function flash(d) {
  const l = [["Vor einem Jahr", `${d.slice(0, 4) - 1}${d.slice(4)}`], ["Vor einem Monat", addM(d.slice(0, 7), -1) + d.slice(7)], ["Vor einer Woche", add(d, -7)]].find(([, x]) => S.days[x]?.line || S.days[x]?.photo), x = l && S.days[l[1]];
  return l ? `<div class="flash">${x.photo ? img(x.photo, l[0], "thumb") : ""}<p style="margin:0"><b>${l[0]}</b><br>${esc(x.line || fmt(l[1]))}</p></div>` : "";
}
function abend(d) {
  const x = S.days[d] || {};
  return band(x.fin ? `<div class="row sp"><h2>Tag festgehalten</h2>${B("fin", d, "Ändern", "txt")}</div>${x.next ? `<p style="margin-top:8px">Morgen zuerst: ${esc(x.next)}</p>` : ""}${flash(d)}`
    : `<div class="row sp"><h1>Wie war dein Tag?</h1>${why("foto")}</div><p style="margin-top:8px">${fmt(d, {weekday: "long", day: "numeric", month: "long"})}. Vier kurze Dinge, alle freiwillig.</p>${four(d)}<div style="margin-top:16px">${B("fin", d, "Fertig für heute", "go")}</div>`, "blue eveband");
}
const V = {
  heute() {
    const r = active(), t = today(), d = ui.day, all = ideas(r), hot = all.filter(o => o.p >= 70 && o.say), now = fit(all, freeTime()), late = hot.filter(o => !now.some(n => n.k === o.k)), ok = doneToday(r), pp = people(), joy = main().joy || {}, last = entries().filter(e => e.d < t).slice(0, 3);
    const ed = eveDay(), eve = evening() && !(r && ed < r.start), open = eve && !S.days[ed]?.fin;
    const title = !r ? "Wähle, was als Nächstes zählt" : t < r.start ? `Am ${fmt(r.start)} geht es los` : hot.length ? `${["Eine Sache ist", "Zwei Sachen sind", "Drei Sachen sind", "Vier Sachen sind"][hot.length - 1] || `${hot.length} Sachen sind`} heute wichtig` : "Heute ist nichts dringend";
    return (eve ? abend(ed) : "") + band(`<div class="hero"><div><h1>${title}</h1><p>${fmt(t, {weekday: "long", day: "numeric", month: "long"})}. ${hot.length ? `${cap(join(hot.slice(0, 4).map(o => o.say)))}. Alles andere kann warten.` : "Wenn du Zeit hast, passt das hier."}</p>
      <div class="row" role="group" aria-label="Wie viel Zeit hast du?"><b>Ich habe</b>${TIMES.map(([m, l]) => P("min", m, l, freeTime() === m)).join("")}</div>
      <div class="todo">${now.map(o => li(o.l || "", `<b>${o.t}</b><small>${o.why}</small>${o.short ? `<small>Volle Länge ${dur(o.m)}${o.alt ? `, sonst dein Plan B: ${q(esc(o.alt))}` : ""}</small>` : ""}<small>${o.short ? "" : dur(o.m)} ${B("skip", o.k, "Nicht heute", "txt mini")}</small>`, o.r || "")).join("") || '<p style="margin:12px 0">Dafür ist gerade nichts offen. Mach frei oder wähle mehr Zeit.</p>'}</div>
      ${late.length ? `<p>Auch wichtig, passt aber nicht mehr hinein: ${join(late.map(o => `${o.t} (${dur(o.m)})`))}.</p>` : ""}${ok.length ? `<p class="hint">Heute geschafft: ${join(ok)}</p>` : ""}</div><div>${track(r)}<small style="text-align:center">Ein Abschnitt ist eine Woche. Gelb heißt: Wochencheck gemacht.</small></div></div>`, "blue")
    + (ui.open ? `<div id="fold">${band(`<div class="row sp"><h1>${ui.open === "woche" ? "Wochencheck" : "Monatsrückblick"}</h1>${B("fold", "", "Schließen")}</div>`)}${J[ui.open]()}</div>` : "")
    + band(`<div class="two" style="margin-top:0"><section id="tag">${head("Tagebuch", "klein")}<div class="row">${B("day", -1, "Tag zurück", "txt")}<b>${d === t ? "Heute" : fmt(d, {weekday: "long", day: "numeric", month: "long"})}</b>${d < t ? B("day", 1, "Tag vor", "txt") : ""}</div>${open && d === ed ? `<p style="margin:10px 0 0">Stimmung, Foto und Motto trägst du oben ein.</p>` : four(d)}
        ${S.days[d]?.text || ui.long === d ? `<div style="margin-top:14px">${TA(`days/${d}/text`, "Mehr dazu", "Schreib frei")}</div>` : B("long", d, "Mehr schreiben", "txt")}
        <div style="margin-top:10px">${[["woche", "Wochencheck", openWeek(), S.weeks], ["monat", "Monatsrückblick", dueMonth(), S.months]].map(([k, l, x, c]) => ui.open === k ? "" : li("", `<b>${l}</b><small>${k === "woche" ? `${fmt(x)} bis ${fmt(add(x, 6))}` : fmtM(x)}${c[x]?.done ? ", gemacht" : ""}</small>`, B(k === "woche" ? "week" : "month", x, "Öffnen"))).join("")}${li("", "<b>Tiefer schreiben</b><small>Übungen mit Zeitlimit</small>", B("sub", "schreiben", "Auswählen"))}</div></section>
      <section>${r ? head(r.picks.length > 1 ? "Deine zwei Ziele" : "Dein Ziel", r.picks.some(id => r.plans[id].k === "H") ? "reserve" : "") + r.picks.map(id => goalCard(r, id)).join("") : `<h2>Deine Ziele</h2><p style="margin:10px 0">Noch keine Runde. ${goals().length} Ziele warten im Vorrat.</p>${B("wizard", "", "Ziele wählen", "go")}`}</section></div>`)
    + band(`<div class="two" style="margin-top:0"><section><h2>Zuletzt</h2>${last.map(e => `<div class="li n"><div><b>${e.t}</b><small>${fmt(e.d)}</small><span class="pre">${esc(e.p.length > 220 ? e.p.slice(0, 220) + " …" : e.p)}</span></div>${e.img ? img(e.img, "", "thumb") : ""}</div>`).join("") || '<p style="margin-top:10px">Hier stehen deine letzten Einträge.</p>'}${last.length ? B("sub", "archiv", "Alle Einträge", "txt") : ""}</section>
      <section><h2>Menschen und Vorfreude</h2>${pp.slice(0, 3).map(p => li("", `<b>${esc(p.name)}</b><small>${personMeta(p)}</small>`, B("contact", p.id, "Gemeldet"))).join("")}${joy.t && joy.d >= t ? li("", `<b>${esc(joy.t)}</b><small>${diff(t, joy.d) ? `in ${days(diff(t, joy.d))}` : "heute"}</small>`, why("freude")) : ""}<div class="row" style="margin-top:8px">${B("sub", "menschen", "Menschen bearbeiten", "txt")}${B("joy", "", "Vorfreude eintragen", "txt")}</div></section></div>`, "tint");
  },
  ziele() {
    const qq = (ui.q || "").toLowerCase(), all = goals(), open = all.filter(g => !"MX".includes(g.k) || !isDone(g)), r = active(), quick = "MX".includes(ui.kind) && !qq;
    const done = all.flatMap(g => "MXP".includes(g.k) ? (g.done || []).map((x, i) => ({g, x, i})) : []).sort((a, b) => b.x.d.localeCompare(a.x.d));
    const list = (ui.kind === "off" && !qq ? Object.keys(S.goals).map(G).filter(g => g.off && g.t) : open.filter(g => qq || g.k === ui.kind)).filter(g => (!ui.area || g.a === ui.area) && (!qq || `${g.t} ${g.c}`.toLowerCase().includes(qq)) && (!quick || (+g.o || 0) <= ui.max)).sort((a, b) => (b.star || 0) - (a.star || 0) || (a.maybe || 0) - (b.maybe || 0) || (quick && ((a.due || "9").localeCompare(b.due || "9") || (+a.o || 0) - (+b.o || 0))));
    return band(`<h1>Dein Vorrat: ${open.length} Ziele</h1><p style="margin:10px 0 14px">Kein Plan, nur Auswahl. Merk vor, was dich anspricht, und leg weg, was dich nicht mehr interessiert.</p><div class="row">${B("new", "", "Neues Ziel", "go")}${r ? B("close", "", "Runde vorzeitig abschließen") : B("wizard", "", "Runde wählen")}</div>
      <div class="two" style="gap:10px;margin-top:14px"><input type="search" id="q" value="${esc(ui.q)}" placeholder="Alle Ziele durchsuchen" aria-label="Ziele durchsuchen"><select id="area" aria-label="Bereich"><option value="">Alle Bereiche</option>${Object.entries(AREAS).map(([a, n]) => `<option value="${a}"${ui.area === a ? " selected" : ""}>${n}</option>`).join("")}</select></div>
      <div class="row" style="margin:12px 0">${Object.entries(KINDS).map(([k, [n]]) => P("kind", k, `${n} (${open.filter(g => g.k === k).length})`, !qq && ui.kind === k)).join("")}${P("kind", "done", `Erledigt (${done.length})`, !qq && ui.kind === "done")}${P("kind", "off", "Weggelegt", !qq && ui.kind === "off")}</div>
      ${quick ? `<div class="row" style="margin-bottom:8px"><b>Höchstens</b>${[[1, "1 Stunde"], [3, "3 Stunden"], [6, "Halber Tag"], [99, "Egal"]].map(([n, l]) => P("max", n, l, ui.max === n)).join("")}</div>` : KINDS[ui.kind] && !qq ? `<p class="hint">${KINDS[ui.kind][1]}</p>` : ""}
      <div id="glist">${ui.kind === "done" && !qq ? done.slice(0, 80).map(({g, x, i}) => li("", `<b>${esc(g.t)}</b><small>${fmtY(x.d)}</small>${I(`goals/${g.id}/done.${i}.note`, `<span class="hint" style="font-weight:400">Ergebnis oder Entscheidung</span>`, "Optional")}`, B("undone", `${g.id}/${i}`, "Zurück", "txt"))).join("") || "<p>Hier sammelt sich, was du geschafft hast.</p>"
      : list.map(g => li("MX".includes(g.k) && !g.off ? CK("done", g.id, false, g.t + " erledigt") : "", `<b>${esc(g.t)}</b><small>${esc(g.c)}</small><small>${meta(g)}${g.rep && g.done?.length ? `, bisher ${g.done.length}-mal` : ""}${r?.picks.includes(g.id) ? ' <span class="tag due">im Fokus</span>' : ""}${g.k === "P" && isDone(g) ? ' <span class="tag">erreicht</span>' : ""}</small>`, g.off ? B("off", g.id, "Zurückholen") : g.k === "J" ? B("open", g.go, "Öffnen") : P("star", g.id, g.star ? "Vorgemerkt" : "Vormerken", g.star) + B("edit", g.id, "Ändern", "txt"))).join("") || "<p>Nichts gefunden.</p>"}</div>`);
  },
  edit() {
    const g = G(ui.g), p = "goals/" + ui.g;
    return band(`<h1>${g.own ? "Eigenes Ziel" : "Ziel ändern"}</h1><div class="gap">${I(p + "/t", "Ziel", "Was willst du tun?")}${I(p + "/c", `Woran erkennst du, dass es geschafft ist?`, "Eine Zahl oder ein klares Ergebnis")}<div>${why("hin")}</div>
      ${SEL(p + "/k", "Art", Object.entries(KINDS).filter(([k]) => k !== "J").map(([k, [n, d]]) => [k, `${n}: ${d}`]))}${SEL(p + "/a", "Bereich", Object.entries(AREAS))}
      ${g.k === "H" ? SEL(p + "/n", "Wie oft pro Woche?", [1, 2, 3, 4, 5, 6, 7].map(n => [n, `${n}-mal`])) : ""}${"HP".includes(g.k) ? I(p + "/h", "Stunden pro Woche", "", "number", 'min="0" step="0.5"') : I(p + "/o", "Stunden insgesamt", "", "number", 'min="0" step="0.5"')}
      ${"MX".includes(g.k) ? SEL(p + "/rep", "Wiederholung", [["", "Einmalig"], ...Object.entries(REP)]) + I(p + "/due", "Frist (optional)", "", "date") : ""}<div class="row">${B("editok", "", "Fertig", "go")}${B("off", ui.g, "Weglegen")}</div></div>`);
  },
  plan() { const r = active(), g = G(ui.g); return r ? band(`<h1>${esc(r.plans[ui.g].t)}</h1>${planForm("rounds/" + r.id, ui.g, r)}<div class="row" style="margin-top:20px">${B("tab", "heute", "Fertig", "go")}</div>`) : V.heute(); },
  wizard, close, journal, ex, neu
};

// Planformular: im Wizard und beim späteren Ändern
function planForm(base, id, r) {
  const path = `${base}/plans.${id}`, p = r.plans[id], total = p.k === "H" ? habit({...r, end: r.end || endFor(r.start, r.len)}, id) : null;
  const chips = (f, arr) => `<div class="row" style="margin-top:7px">${arr.map(x => P("fill", `${path}.${f}=${x}`, x, p[f] === x)).join("")}</div>`;
  return `<div class="gap"><div>${I(path + ".c", "Woran merkst du am Ende der Runde, dass es geklappt hat?")}<p class="hint" style="margin-top:6px">Passe das an diese Runde an. Ein Teilziel reicht.</p></div>
    ${p.k === "H" ? `<div>${SEL(path + ".n", "Wie oft pro Woche?", [1, 2, 3, 4, 5, 6, 7].map(n => [n, `${n}-mal`]))}<p class="hint" style="margin-top:6px">${sum(total.weeks.map(w => w.target))} Mal in der Runde, davon ${total.reserve} als Reserve für schlechte Tage. ${why("reserve")}</p>${r.len === "M" ? '<p class="hint">Ein Monat ist für eine Gewohnheit ein Test, kein Aufbau.</p>' : ""}</div>` : ""}
    <div>${TA(path + ".why", "Warum willst du das, auch wenn es niemand sieht?")}${why("warum")}</div>
    ${I(path + ".cue", "Wann und wo machst du es?", "Dienstag und Donnerstag, direkt nach der Arbeit")}
    <div>${I(path + ".obs", "Was kommt dir am ehesten dazwischen? Wenn …", "ich abends müde bin")}${chips("obs", OBSTACLES)}</div>
    <div>${I(path + ".alt", "Dann …", "mache ich nur die kurze Version")}${chips("alt", ANSWERS[p.k] || ANSWERS.P)}<div style="margin-top:6px">${why("woop")}</div></div>
    ${p.k !== "H" ? `<div><h3>Schritte</h3><p class="hint">Der erste Schritt sollte in 20 Minuten gehen. Leere Zeilen fallen weg.</p><div class="gap" style="gap:8px;margin-top:8px">${Object.keys(p.steps || {}).map((k, i) => I(`${path}.steps.${k}.t`, `<span class="hint" style="font-weight:400">Schritt ${i + 1}</span>`)).join("")}</div><div style="margin-top:8px">${B("addstep", path, "Schritt hinzufügen")}</div></div>` : ""}</div>`;
}

function wizard() {
  const d = S.rounds.draft || {step: 0, len: "Q", start: nextStart(), areas: {}, picks: [], plans: {}}, s = d.step, n = 3 + (d.picks.length || 1) + 1, end = endFor(d.start, d.len);
  const nav = (label = "Weiter", extra = "") => `<div class="stick"><div class="row sp">${s ? B("wback", "", "Zurück") : B("later", "", "Erst umsehen", "txt")}<span class="hint">Schritt ${s + 1} von ${n}</span>${B("wnext", "", label, "go")}</div>${extra}</div>`;
  if (s === 0) return band(`<h1>Was ist als Nächstes dran?</h1><p style="margin-top:10px;font-size:18px">Dein Metaziel für 2027: regelmäßig hinschauen und bewusst wählen. Du planst nur die nächste Runde, mit ein oder zwei Zielen. Die anderen warten im Vorrat.</p>`, "blue") + band(`<h2>Wie lang soll die Runde sein?</h2><div class="big" style="margin-top:14px">${[["Q", "Quartal", "Reicht, um etwas aufzubauen. Empfohlen."], ["M", "Monat", "Gut für einen Test oder ein kleines Projekt."]].map(([k, a, b]) => P("len", k, `${a}<small>bis ${fmtY(endFor(d.start, k))}</small><small>${b}</small>`, d.len === k)).join("")}</div><div style="margin:12px 0">${why("runde")}</div><label style="max-width:260px">Start<input type="date" id="wstart" value="${d.start}" min="${nextStart()}"></label>${nav()}`);
  if (s === 1) { const c = a => goals().filter(g => g.a === a && focusable(g) && !(isDone(g) && !g.rep)).length; return band(`<h1>Welche Bereiche ziehen dich gerade?</h1><p style="margin:10px 0 16px">Tippe an, wo du Lust oder Druck spürst. Ohne Auswahl siehst du alle Ziele.</p><div class="row">${Object.entries(AREAS).filter(([a]) => c(a)).map(([a, l]) => P("warea", a, `${l} (${c(a)})`, d.areas[a])).join("")}</div>${nav()}`); }
  if (s === 2) {
    const on = Object.keys(d.areas).filter(a => d.areas[a]), list = goals().filter(g => focusable(g) && !(isDone(g) && !g.rep) && (!on.length || on.includes(g.a) || g.star || d.picks.includes(g.id))).sort((a, b) => (b.star || 0) - (a.star || 0) || (a.maybe || 0) - (b.maybe || 0)), h = load(d.picks);
    return band(`<div class="row sp"><h1>Wähle ein oder zwei Ziele</h1>${why("zwei")}</div><p style="margin:10px 0">Einmalige Sachen wie die Steuererklärung stehen nicht hier. Sie warten unter „Erledigen“ auf eine freie Stunde.</p>${["H", "P", "X"].map(k => { const l = list.filter(g => g.k === k); return l.length ? `<h2 style="margin-top:22px">${KINDS[k][0]}</h2><p class="hint">${KINDS[k][1]}</p>${l.map(g => li("", `<b>${esc(g.t)}</b><small>${esc(g.c)}</small><small>${meta(g)}${g.star ? ' <span class="tag due">vorgemerkt</span>' : ""}</small>`, P("wpick", g.id, d.picks.includes(g.id) ? "Gewählt" : "Wählen", d.picks.includes(g.id)))).join("")}` : ""; }).join("")}<p style="margin-top:16px">${B("wnew", "", "Eigenes Ziel hinzufügen")}</p>${nav("Weiter", `<p style="margin:8px 0 0"><b>${d.picks.length ? d.picks.map(id => esc(G(id).t)).join(" und ") : "Noch nichts gewählt"}</b>${d.picks.length ? `, zusammen ca. ${num(h)} h pro Woche` : ""}</p>`)}`);
  }
  if (s < 3 + d.picks.length) { const id = d.picks[s - 3]; return band(`<h1>${esc(d.plans[id].t)}</h1><p style="margin-top:8px">Plane so, dass es auch in einer schlechten Woche klappt.</p>${planForm("rounds/draft", id, d)}${nav()}`); }
  return band(`<h1>Deine Runde</h1><p style="margin-top:8px;font-size:18px">${fmtY(d.start)} bis ${fmtY(end)}, ${diff(d.start, end) + 1} Tage</p>`, "blue") + band(`<div class="two" style="margin-top:0">${d.picks.map(id => { const p = d.plans[id]; return `<div><h3>${esc(p.t)}</h3><p>${esc(p.c)}</p>${p.why ? `<p><b>Warum:</b> ${esc(p.why)}</p>` : ""}${p.cue ? `<p><b>Wann und wo:</b> ${esc(p.cue)}</p>` : ""}<p><b>Wenn</b> ${esc(p.obs)}, <b>dann</b> ${esc(p.alt)}.</p>${p.k === "H" ? `<p>${p.n}-mal pro Woche</p>` : `<ol style="padding-left:20px;margin:0">${steps(p).map(x => `<li>${esc(x.t)}</li>`).join("")}</ol>`}</div>`; }).join("")}</div>${nav("Runde starten")}`);
}

function close() {
  const r = active(); if (!r) return V.heute();
  const b = `rounds/${r.id}`, OUT = [["ja", "Erreicht"], ["weiter", "Weiterverfolgen"], ["pool", "Zurück in den Vorrat"]];
  return band(`<h1>Rückblick auf deine Runde</h1><p style="margin-top:10px">Ein Ziel zurückzulegen ist eine Entscheidung, kein Scheitern.</p><div class="gap">${r.picks.map(id => { const p = r.plans[id], h = p.k === "H" ? habit(r, id) : null; return `<div><h2>${esc(p.t)}</h2><p>${h ? `${sum(h.weeks.map(w => w.done))}-mal gemacht, geplant bis heute ${sum(h.weeks.filter(w => w.w <= today()).map(w => w.target))}-mal` : stepText(p)}</p><div class="row" style="margin-bottom:10px">${OUT.map(([k, l]) => P("res", `${id}/${k}`, l, r.res?.[id] === k)).join("")}</div>${TA(`${b}/learn.${id}`, "Was hast du über dich gelernt?")}</div>`; }).join("")}${TA(b + "/worte", "Wertecheck: Wofür ging deine Zeit wirklich drauf, und passt das zu dir?")}<div class="row">${B("finish", "", "Abschließen und neu wählen", "go")}${B("tab", "heute", "Später", "txt")}</div></div>`);
}

const SUBS = {woche: "Woche", monat: "Monat", schreiben: "Tiefer schreiben", reisen: "Reisen", menschen: "Menschen", archiv: "Archiv"};
// Alle Einträge, neueste zuerst: d Datum, t Art, p Text, x Zusatz
function entries() {
  const E = [], push = (d, t, parts, x = "", img) => { const p = parts.filter(Boolean).join("\n"); if (p || x || img) E.push({d, t, p, x, img}); };
  Object.entries(S.days).forEach(([d, x]) => push(d, "Tag", [x.mood && x.line ? `${x.line} (${MOODS[x.mood - 1]})` : x.line, x.text], "", x.photo));
  Object.entries(S.weeks).forEach(([d, x]) => push(add(d, 6), "Wochencheck", [Object.values(x.grat || {}).filter(Boolean).length && "Dankbar für: " + Object.values(x.grat).filter(Boolean).join("; "), x.note]));
  Object.entries(S.months).forEach(([m, x]) => push(lastDay(m), "Monat " + fmtM(m), [...Object.values(x.hi || {}), x.deep && `${QUESTIONS[+m.slice(5) - 1]}\n${x.deep}`, x.fail, x.fit], "", cover(m)));
  Object.entries(S.trips).forEach(([, x]) => push(x.from || today(), "Reise", [x.place, x.scene]));
  Object.entries(S.texts).forEach(([id, x]) => push(x.d, EX[x.ex]?.t || "Text", [x.text, x.end], B("opentext", id, "Öffnen", "txt")));
  Object.entries(S.rounds).forEach(([id, r]) => id !== "draft" && r.closed && push(r.closed, "Runde", [...r.picks.map(g => `${r.plans[g].t}: ${{ja: "erreicht", weiter: "weiterverfolgt", pool: "zurück in den Vorrat"}[r.res?.[g]] || "offen"}${r.learn?.[g] ? ". " + r.learn[g] : ""}`), r.worte]));
  return E.sort((a, b) => b.d.localeCompare(a.d));
}
const src = id => assets?.src ? assets.src(id) : "/_blob/" + id;
const pick = `<input type="file" id="imp" accept=".zip,.json,application/zip,application/json" aria-label="Datei auswählen">`;
// Erster Start auf dem Handy: installieren, dann Zieldatei einlesen
function neu() {
  const phone = matchMedia("(pointer:coarse)").matches && !matchMedia("(display-mode:standalone)").matches && !navigator.standalone;
  return band(`<h1>Runde 2027 einrichten</h1><p style="font-size:18px;margin-top:10px">Deine Einträge bleiben auf diesem Gerät. Es gibt kein Konto und keinen Server.</p>`, "blue") + (phone ? band(`<h2>Zuerst auf den Startbildschirm legen</h2><p style="margin-top:10px"><b>iPhone:</b> In Safari auf Teilen tippen, dann „Zum Home-Bildschirm“.</p><p><b>Android:</b> In Chrome das Menü öffnen, dann „Zum Startbildschirm hinzufügen“ oder „App installieren“.</p><p>Öffne die App danach über das neue Symbol und lies erst dort deine Datei ein. Das iPhone speichert Browser und App getrennt.</p>`, "tint") : "")
    + band(`<h2>Deine Ziele einlesen</h2><p style="margin:10px 0 14px">Wähle die Datei mit deinen Zielen oder eine Sicherung aus.</p>${pick}<p style="margin-top:20px">${B("wizard", "", "Ohne Datei beginnen", "txt")}</p>`);
}
function journal() { return band(`<h1>Journal</h1><div class="row" style="margin-top:14px">${Object.entries(SUBS).map(([k, l]) => P("sub", k, l, ui.sub === k)).join("")}</div>`) + J[ui.sub](); }
const J = {
  woche() {
    const w = ui.wk || openWeek(), b = "weeks/" + w, r = Object.entries(S.rounds).map(([id, r]) => ({id, ...r})).find(r => r.id !== "draft" && r.start <= add(w, 6) && r.end >= w && (!r.closed || r.closed >= w)), th = THANKS[Math.abs(diff("2026-12-21", w) / 7) % THANKS.length], pp = people();
    return band(`${pager("wk", `${fmt(w)} bis ${fmt(add(w, 6))}`, w < monday(today()))}${enough("W" + w) ? `<p>${B("reel", "W" + w, "Woche abspielen")}</p>` : ""}${head("Was ging voran?", "messen")}<div class="gap" style="margin-top:8px">${r ? r.picks.map(id => { const p = r.plans[id], h = p.k === "H" ? habit(r, id).of(w) : null; return `<div><p><b>${esc(p.t)}:</b> ${h ? `${h.done} von ${h.target}` : stepText(p)}</p>${I(`${b}/next.${id}`, "Nächster Schritt", "Was genau, und wann?")}</div>`; }).join("") : "<p>In dieser Woche lief keine Runde.</p>"}${TA(b + "/note", "Was hat geholfen, was hat gestört?")}</div>`)
    + band(`${head("Drei Dinge, für die du dankbar bist", "dank")}<div class="gap">${th.map((q, i) => I(`${b}/grat.${i}`, q)).join("")}</div>`, "tint")
    + band(`<div class="two" style="margin-top:0"><div>${head("Ein Mensch", "menschen")}${pp.slice(0, 3).map(p => li("", `<b>${esc(p.name)}</b><small>${personMeta(p)}</small>`, B("contact", p.id, "Gemeldet"))).join("") || `<p style="margin:10px 0">Trag zuerst ein paar Namen ein.</p>${B("sub", "menschen", "Menschen eintragen")}`}</div><div>${head("Vorfreude", "freude")}<div class="gap">${I("settings/main/joy.t", "Worauf freust du dich?", "Konzert, Wanderung, Besuch")}${I("settings/main/joy.d", "Wann?", "", "date")}</div></div></div><div class="row" style="margin-top:24px">${S.weeks[w]?.done ? P("weekdone", w, "Wochencheck gemacht", true) : B("weekdone", w, "Wochencheck abschließen", "go")}${r ? B("report", w, "Kurzbericht kopieren") : ""}</div><textarea id="rep" hidden aria-label="Kurzbericht" style="margin-top:10px"></textarea><p class="hint" style="margin-top:8px">Der Kurzbericht enthält nur Zahlen und nächste Schritte, nichts aus deinem Journal.</p>`);
  },
  monat() {
    const m = ui.mo || dueMonth(), b = "months/" + m, n = +lastDay(m).slice(8), ds = Array.from({length: n}, (_, i) => `${m}-${pad(i + 1)}`), lines = ds.filter(d => S.days[d]?.line), shots = ds.filter(d => S.days[d]?.photo), ph = cover(m), own = S.months[m]?.photo;
    return band(`${pager("mo", fmtM(m), m < today().slice(0, 7))}<div class="row sp"><h2>So war der Monat</h2>${enough(m) ? B("reel", m, "Abspielen", "go") : ""}</div><div class="strip">${ds.map(d => `<span class="m${S.days[d]?.mood || 0}" title="${fmt(d)}${S.days[d]?.mood ? ": " + MOODS[S.days[d].mood - 1] : ""}">${+d.slice(8)}</span>`).join("")}</div><p class="hint">Je stärker sich ein Feld abhebt, desto besser war die Stimmung.</p>${lines.map(d => `<p><b>${fmt(d)}:</b> ${esc(S.days[d].line)}</p>`).join("") || '<p class="hint">Noch keine Tagessätze in diesem Monat.</p>'}`)
    + band(`${head("Highlights", "leben")}<div class="gap">${[0, 1, 2].map(i => I(`${b}/hi.${i}`, `Moment ${i + 1}`, "Eine Szene, kein Stichwort")).join("")}${assets || ph ? `<div><h3>Foto des Monats</h3>${shots.length ? grid(m, shots) : ph ? img(ph, "Foto des Monats") : ""}${!assets ? "" : own ? B("photodel", m, "Eigenes Bild entfernen") : `<label style="margin-top:10px">${shots.length ? "Oder ein anderes Bild" : "Bild auswählen"}<input type="file" id="photo" accept="image/*"></label>`}</div>` : ""}<div>${B("sub", "reisen", "Reise festhalten")}</div></div>`, "tint")
    + band(`${head("Tiefenfrage")}<div class="gap">${TA(b + "/deep", esc(QUESTIONS[+m.slice(5) - 1]))}${TA(b + "/fail", "Was ist schiefgegangen, und was machst du daraus?")}${TA(b + "/fit", "Passt dein Fokus noch? Was änderst du?")}</div><div style="margin-top:22px">${S.months[m]?.done ? P("monthdone", m, "Rückblick gemacht", true) : B("monthdone", m, "Rückblick abschließen", "go")}</div>`);
  },
  schreiben() {
    return band(`${head("Übungen mit Zeitlimit", "abstand")}<p style="margin-top:8px">Freiwillig und nur bei Bedarf. Keine davon ersetzt eine Therapie.</p>${Object.entries(EX).map(([id, e]) => { const n = Object.values(S.texts).filter(t => t.ex === id).length; return li("", `<b>${e.t}</b><small>${e.min} Minuten${e.n ? `, ${Math.min(n, e.n)} von ${e.n} Sitzungen` : n ? `, bisher ${n}-mal` : ""}</small><small>Evidenz: ${e.ev}</small>`, B("ex", id, n ? "Weiter" : "Beginnen")); }).join("")}`);
  },
  reisen() {
    const l = Object.entries(S.trips).sort((a, b) => (b[1].from || "9").localeCompare(a[1].from || "9"));
    return band(`<div class="row sp"><h2>Reisen</h2>${B("addtrip", "", "Reise hinzufügen", "go")}</div>${l.map(([id]) => `<div class="gap" style="border-bottom:1px solid var(--line);padding-bottom:20px">${I(`trips/${id}/place`, "Wohin?")}<div class="big">${I(`trips/${id}/from`, "Von", "", "date")}${I(`trips/${id}/to`, "Bis", "", "date")}</div>${TA(`trips/${id}/scene`, "Eine Szene, die bleiben soll")}<div>${del("trips/" + id)}</div></div>`).join("") || "<p style='margin-top:12px'>Eine Seite und eine Lieblingsszene pro Reise genügen. Geplante Reisen passen auch hierher.</p>"}`);
  },
  menschen() {
    return band(`${head("Menschen, die dir wichtig sind", "menschen")}<p style="margin-top:8px">Fünf Namen reichen. Oben steht, wer am längsten nichts von dir gehört hat.</p>${B("addperson", "", "Person hinzufügen", "go")}${[...Object.keys(S.people).filter(id => !S.people[id].name), ...people().map(p => p.id)].map(id => `<div class="gap" style="border-bottom:1px solid var(--line);padding-bottom:18px"><div class="big">${I(`people/${id}/name`, "Name")}${I(`people/${id}/b`, "Geburtstag (optional)", "", "date")}</div><div class="row"><small style="flex:1 1 130px">${personMeta(S.people[id])}</small>${B("contact", id, "Gemeldet")}${del("people/" + id)}</div></div>`).join("")}`);
  },
  archiv() {
    const E = entries(), aq = (ui.aq || "").toLowerCase();
    const l = E.filter(e => !aq || `${e.t} ${e.p}`.toLowerCase().includes(aq)), weeks = Math.max(1, Math.ceil((diff(monday(firstUse()), today()) + 1) / 7));
    return band(`<h2>Dein Metaziel: hinschauen</h2><p style="margin-top:8px">Bewusst gewählte Runden: <b>${Object.keys(S.rounds).filter(k => k !== "draft").length}</b><br>Wochenchecks: <b>${Object.values(S.weeks).filter(w => w.done).length}</b> von ${weeks} möglichen<br>Monatsrückblicke: <b>${Object.values(S.months).filter(w => w.done).length}</b></p>`, "tint")
    + band(`<h2>Deine Rückblicke</h2><p style="margin:8px 0 12px">Der Monat erscheint von selbst, sobald er zu Ende ist, das Jahr im Januar.</p><div class="row">${reels().map(k => B("reel", k, esc(isM(k) ? fmtM(k) : "Jahr " + k))).join("") || '<span class="hint">Ab drei Tagen mit Eintrag kannst du deinen Monat abspielen.</span>'}</div>`)
    + band(`<h2>Sicherung</h2>${isLocal() ? `<p style="margin-top:8px">Deine Einträge liegen nur auf diesem Gerät. Geht es verloren oder löschst du die App, sind sie ohne Sicherung weg.</p>
      <p><b>Wann:</b> einmal im Monat, direkt nach dem Monatsrückblick. Vergisst du es, steht es nach 30 Tagen unter Heute.</p><p><b>Wie:</b> „Jetzt sichern“ tippen und die Datei in die Cloud legen. iPhone: „In Dateien sichern“, dann iCloud Drive. Android: Die Datei liegt unter Downloads, lade sie von dort in Google Drive.</p><p><b>Neues Handy:</b> App installieren und die neueste Datei unten einlesen. Behalte die letzten drei Dateien.</p>`
      : `<p style="margin-top:8px">Deine Einträge liegen in deinem Claude-Konto und sind nicht Ende-zu-Ende-verschlüsselt. Nur du kannst diese App öffnen, solange du sie nicht teilst. Claude liest sie nur, wenn du darum bittest. Wird die App gelöscht, sind auch die Einträge weg.</p>`}
      <p>${main().backup ? `Letzte Sicherung: <b>${fmtY(main().backup)}</b>.` : "<b>Noch keine Sicherung.</b>"} Die ZIP-Datei enthält alle Einträge und ${photos().length === 1 ? "1 Foto" : `${photos().length} Fotos`}${assets?.size ? `, etwa ${num(assets.size() / 1e6 + .1)} MB` : ""}. Die Bilder öffnest du auch ohne die App.</p>
      <div class="row">${downloads ? B("export", "", "Jetzt sichern", "go") + (isLocal() ? B("ics", "", "Erinnerungen in den Kalender") : "") : ""}</div>${isLocal() ? '<p class="hint" style="margin-top:8px">Die Kalenderdatei enthält zwei Termine: täglich 21 Uhr für den Abend, am letzten Tag des Monats für Rückblick und Sicherung.</p>' : ""}
      <div class="gap"><label style="max-width:420px">Sicherung einlesen${pick}</label><p class="hint" style="margin:0">Einträge aus der Datei ersetzen vorhandene Einträge mit gleichem Datum. Alles andere bleibt.</p><claude-comment></claude-comment></div>`, "tint")
    + band(`<input type="search" id="aq" value="${esc(ui.aq)}" placeholder="In allen Einträgen suchen" aria-label="Einträge durchsuchen"><div id="alist">${l.slice(0, ui.show).map(e => `<div style="padding:14px 0;border-bottom:1px solid var(--line)"><b>${e.t}</b><small>${fmtY(e.d)}</small><p class="pre" style="margin:6px 0 0">${esc(e.p)}</p>${e.img ? img(e.img, e.t, "photo small") : ""}${e.x}</div>`).join("") || "<p style='margin-top:14px'>Noch keine Einträge.</p>"}</div>${l.length > ui.show ? B("more", "", "Mehr zeigen") : ""}`);
  }
};
const del = k => ui.del === k ? B("del", k, "Wirklich löschen?", "warn") : B("del", k, "Löschen", "txt");
function ex() {
  const x = S.texts[ui.tx]; if (!x) { ui.v = "journal"; return journal(); }
  const e = EX[x.ex], b = "texts/" + ui.tx;
  return band(`<h1>${e.t}</h1><small>${e.n ? `Sitzung ${x.k + 1}${x.k < e.n ? ` von ${e.n}` : ""}, ` : ""}${fmtY(x.d)}</small><p style="font-size:19px;margin:14px 0">${e.p[Math.min(x.k, e.p.length - 1)]}</p><div class="row sp"><span class="clock" id="clock" role="timer">${pad(e.min)}:00</span>${B("clock", e.min, ui.tEnd ? "Zeit stoppen" : "Zeit starten", "go")}</div>`, "blue") + band(`<div class="gap" style="margin-top:0"><label>Dein Text<textarea id="${b}/text" data-b="${b}/text" style="min-height:300px">${esc(x.text)}</textarea></label>${I(b + "/end", "Zum Abschluss: Was nimmst du mit?")}<div class="row">${B("exok", "", "Fertig", "go")}${del(b)}</div></div>`);
}

// ---------- Rückblicke ----------
// Schlüssel k: "W2027-01-04" Woche, "2027-01" Monat, "2027" Jahr
const isW = k => k[0] === "W", isM = k => k.length === 7, span = k => isW(k) ? [k.slice(1), add(k.slice(1), 6)] : isM(k) ? [k + "-01", lastDay(k)] : [k + "-01-01", k + "-12-31"];
const daysIn = k => { const [a, b] = span(k); return Object.keys(S.days).filter(d => d >= a && d <= b && filled(d)).sort(); };
const enough = k => daysIn(k).length >= (isW(k) ? 2 : isM(k) ? 3 : 30);
const reels = () => [...new Set(Object.keys(S.days).flatMap(d => [d.slice(0, 7), d.slice(0, 4)]))].filter(enough).sort((a, b) => b.localeCompare(a));
const score = d => (S.days[d].mood || 3) * 10 + Math.min(9, (S.days[d].line || "").length / 10), best = (l, n) => [...l].sort((a, b) => score(b) - score(a)).slice(0, n).sort();
const cover = m => S.days[S.months[m]?.best]?.photo || S.months[m]?.photo, photos = () => [...Object.entries(S.days), ...Object.entries(S.months)].filter(([, x]) => x.photo);
const chosen = k => isM(k) ? S.months[k]?.best : main().years?.[k]?.best;
const grid = (k, l) => `<div class="grid">${l.map(d => P("best", `${k}/${d}`, img(S.days[d].photo, `${fmt(d)}${S.days[d].line ? ": " + S.days[d].line : ""}`, ""), chosen(k) === d)).join("")}</div>`;
const dayText = d => `<p>${S.days[d].line ? `<b>${esc(S.days[d].line)}</b><br>` : ""}${fmt(d, {weekday: "long", day: "numeric", month: "long"})}</p>`;
// Welcher Rückblick ist fällig? Am letzten Abend des Monats nach „Fertig“, sonst bis zum 10. Tag danach. Das Jahr bis Ende Januar.
function dueReel() {
  const t = today(), seen = main().reels || {}, last = t === lastDay(t) && S.days[t]?.fin, m = t.slice(0, 7), y = t.slice(0, 4);
  if (evening() && hour() < 4 && !S.days[eveDay()]?.fin) return;
  return [last ? m : +t.slice(8) <= 10 && addM(m, -1), last && m.endsWith("12") ? y : m.endsWith("01") && String(y - 1)].find(k => k && k >= FIRST.slice(0, k.length) && !seen[k] && enough(k));
}
function slides(k) {
  const [a, b] = span(k), ds = daysIn(k), year = k.length === 4, inR = d => d >= a && d <= b, D = d => S.days[d], out = [], name = isW(k) ? "Deine Woche" : isM(k) ? `Dein ${fmtM(k)}` : `Dein Jahr ${k}`;
  const add1 = (html, stay, cls = "") => out.push({html, stay, cls}), list = l => `<ul>${l.map(x => `<li>${x}</li>`).join("")}</ul>`;
  const withPic = ds.filter(d => D(d).photo), months = Array.from({length: 12}, (_, i) => `${k}-${pad(i + 1)}`);
  const shots = year ? months.map(m => D(S.months[m]?.best)?.photo ? S.months[m].best : best(withPic.filter(d => d.startsWith(m)), 1)[0]).filter(Boolean) : best(withPic, 6);
  const until = today() < b ? today() : b, from = firstUse() > a && firstUse() <= b ? firstUse() : a, front = shots.length && best(shots, 1)[0];
  add1(() => `${front ? img(D(front).photo, "", "full") : ""}<div class="cap"><h1>${name}</h1><p>${ds.length} von ${diff(from, until) + 1} Tagen festgehalten</p><div class="row">${B("rnext", "", "Abspielen", "go")}${isW(k) ? "" : B("rclose", "", "Später")}</div></div>`, 1, front ? "pic" : "");
  const n = MOODS.map((_, i) => ds.filter(d => D(d).mood === i + 1).length), top1 = n.lastIndexOf(Math.max(...n)), cell = d => `<span class="m${S.days[d]?.mood || 0}">${year ? "" : +d.slice(8)}</span>`, all = Array.from({length: diff(a, b) + 1}, (_, i) => add(a, i));
  if (sum(n) > 1) add1(() => `<h2>Am häufigsten: ${MOODS[top1]}</h2><p>${n[top1]} von ${sum(n)} Tagen. Je heller das Feld, desto besser der Tag.</p>${year ? `<div class="year">${months.map(m => `<div><b>${fmt(m, {month: "short"})}</b>${all.filter(d => d.startsWith(m)).map(cell).join("")}</div>`).join("")}</div>` : `<div class="strip">${all.map(cell).join("")}</div>`}`);
  shots.forEach(d => add1(() => `${img(D(d).photo, "Foto vom " + fmt(d), "full")}<div class="cap">${dayText(d)}</div>`, 0, "pic"));
  const words = best(ds.filter(d => D(d).line && !shots.includes(d)), 4); if (words.length) add1(() => `<h2>${year ? "Mottos aus deinem Jahr" : "Was dir durch den Kopf ging"}</h2>${words.map(dayText).join("")}`);
  const scenes = (year ? months : isM(k) ? [k] : []).flatMap(m => Object.values(S.months[m]?.hi || {}).filter(Boolean).slice(0, year ? 1 : 3)); if (scenes.length) add1(() => `<h2>Deine Szenen</h2>${list(scenes.map(esc))}`);
  const trips = Object.values(S.trips).filter(x => x.place && x.from && x.from <= b && (x.to || x.from) >= a).sort((x, y) => x.from.localeCompare(y.from)); if (trips.length) add1(() => `<h2>${trips.length === 1 ? "Unterwegs" : `${trips.length} Reisen`}</h2>${trips.slice(0, 7).map(x => `<p><b>${esc(x.place)}</b><br>${fmt(x.from)}${x.to && x.to !== x.from ? ` bis ${fmt(x.to)}` : ""}${x.scene && trips.length < 4 ? `<br>${esc(x.scene.length > 160 ? x.scene.slice(0, 160) + " …" : x.scene)}` : ""}</p>`).join("")}${trips.length > 7 ? `<p>und ${trips.length - 7} weitere</p>` : ""}`);
  const habits = {}, did = []; Object.entries(S.rounds).forEach(([id, r]) => id !== "draft" && r.picks.forEach(g => { if (r.plans[g].k === "H") { const c = ds.length && Object.keys(S.days).filter(d => inR(d) && d >= r.start && d <= r.end && S.days[d].h?.[g]).length; if (c) habits[r.plans[g].t] = (habits[r.plans[g].t] || 0) + c; } else steps(r.plans[g]).forEach(s => s.d && inR(s.d) && did.push(s.t)); }));
  goals().forEach(g => (g.done || []).forEach(x => inR(x.d) && did.push(g.t))); if (Object.keys(habits).length || did.length) add1(() => `<h2>Das hast du geschafft</h2>${list([...Object.entries(habits).map(([t, c]) => `${esc(t)}: <b>${c}-mal</b>`), ...did.slice(0, 6).map(esc), ...(did.length > 6 ? [`und ${did.length - 6} weitere`] : [])])}`);
  const thanks = Object.entries(S.weeks).filter(([w]) => inR(add(w, 3))).sort().flatMap(([, x]) => Object.values(x.grat || {}).filter(Boolean)), every = Math.ceil(thanks.length / 6); if (thanks.length) add1(() => `<h2>Dafür warst du dankbar</h2>${list(thanks.filter((_, i) => i % every === 0).map(esc))}`);
  const pool = year ? shots : withPic, unit = year ? "Jahres" : "Monats";
  if (!isW(k)) {
    if (pool.length > 1) add1(() => `<h2>Welches ist dein Foto des ${unit}?</h2>${grid(k, pool)}`, 1);
    else if (ds.length > 1) add1(() => `<h2>Welcher war dein Tag des ${unit}?</h2><div class="gap">${best(ds.filter(d => D(d).line || D(d).mood), 5).map(d => P("best", `${k}/${d}`, `${esc(D(d).line || MOODS[D(d).mood - 1])}<small style="color:inherit">${fmt(d)}</small>`, chosen(k) === d)).join("")}</div>`, 1);
    add1(() => `<h2>${year ? "Und jetzt?" : `Das war dein ${fmt(k, {month: "long"})}`}</h2>${year ? `<div class="gap">${I(`settings/main/years.${k}.line`, `Ein Motto für ${k}`, "Rückblickend, in einem Satz")}</div>` : "<p>Nimm dir noch kurz Zeit: Was war wichtig, was änderst du?</p>"}<div class="gap">${year ? "" : B("rform", k, "Rückblick schreiben", "go")}${downloads ? B("export", "", "Sicherung speichern", year ? "go" : "") : ""}${B("rclose", "", "Fertig")}</div>`, 1);
  } else add1(() => `<h2>Das war deine Woche</h2><div class="gap">${B("rclose", "", "Weiter zum Wochencheck", "go")}</div>`, 1);
  return out;
}
let R = null;
function play(k) { R = {k, i: 0, s: slides(k), stop: matchMedia("(prefers-reduced-motion:reduce)").matches}; drawReel(); if (!$("reel").open) $("reel").showModal(); $("reelc").querySelector(".go")?.focus(); return false; }
function drawReel() {
  const {i, s, stop} = R, x = s[i], act = document.activeElement?.dataset?.act;
  $("reel").className = `${x.cls} ${stop || x.stay ? "" : "run"}`;
  $("reelc").innerHTML = `<div class="bars" aria-hidden="true">${s.map((_, j) => `<i class="${j < i ? "on" : j === i ? "now" : ""}"></i>`).join("")}</div><div class="row sp rtop"><span>${i + 1} von ${s.length}</span>${B("rclose", "", "Schließen", "txt")}</div><div class="rb" aria-live="polite">${x.html()}</div>${i ? `<div class="row sp">${B("rprev", "", "Zurück")}${x.stay ? "" : B("rpause", "", stop ? "Weiterlaufen" : "Anhalten", "txt")}${i < s.length - 1 ? B("rnext", "", "Weiter") : ""}</div>` : ""}`;
  $("reelc").querySelector(`[data-act="${act}"]`)?.focus({preventScroll: true});
  return false;
}
const step = n => { const i = R.i + n; if (i >= 0 && i < R.s.length) { R.i = i; drawReel(); } return false; };

// ---------- Sicherung ----------
// ZIP mit daten.json und fotos/. Bleibt bis zur nächsten Änderung fertig gepackt, falls das Handy einen zweiten Tipp verlangt.
let packed = null;
async function pack() {
  const all = Object.fromEntries([...new Set([...Object.keys(BASE), ...Object.keys(S.goals)])].map(k => { const {id, ...g} = G(k); return [id, g]; })), files = {}, out = []; let lost = 0;
  for (const [d, x] of photos()) try { const f = await fetch(src(x.photo)); if (!f.ok) throw 0; files[x.photo] = `fotos/${isM(d) ? "monat-" : ""}${d}.jpg`; out.push([files[x.photo], await f.blob()]); } catch { lost++; }
  if (lost) toast(`${lost === 1 ? "Ein Foto fehlt" : `${lost} Fotos fehlen`} in der Sicherung`);
  return zip([["daten.json", JSON.stringify({...S, goals: all, files}, null, 1)], ...out]);
}
async function restore(file) {
  const z = await file.slice(0, 2).text() === "PK" ? await unzip(file) : null, d = JSON.parse(await (z ? z["daten.json"] : file).text());
  if (!COLS.some(c => Object.keys(d[c] || {}).length)) throw 0;
  for (const x of [...Object.values(d.days || {}), ...Object.values(d.months || {})]) if (x.photo && assets) {
    const b = z ? z[d.files?.[x.photo]] : d.photos?.[x.photo] && await (await fetch(d.photos[x.photo])).blob(); if (!b) continue;
    const pic = b.slice(0, b.size, "image/jpeg"); x.photo = (await (isLocal() ? assets.upload(pic, x.photo) : assets.upload(pic))).id;
  }
  return COLS.flatMap(c => Object.entries(d[c] || {}).map(([id, v]) => { S[c][id] = v; save(c, id); })).length;
}
function calendar() {
  const from = (active()?.start > today() ? active().start : nextStart()).replaceAll("-", ""), ev = (id, start, rule, text) => ["BEGIN:VEVENT", `UID:${id}@runde`, "DTSTAMP:20270101T000000Z", `DTSTART:${start}`, "DURATION:PT5M", `RRULE:${rule}`, `SUMMARY:${text}`, `URL:${location.href.split("#")[0]}`, "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${text}`, "TRIGGER:PT0S", "END:VALARM", "END:VEVENT"];
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Runde//DE", ...ev("abend", from + "T210000", "FREQ=DAILY", "Runde: Wie war dein Tag?"), ...ev("monat", lastDay(nextStart()).replaceAll("-", "") + "T211500", "FREQ=MONTHLY;BYMONTHDAY=-1", "Runde: Monatsrückblick ansehen und sichern"), "END:VCALENDAR", ""].join("\r\n");
}
async function shrink(file) {
  const i = await createImageBitmap(file, {imageOrientation: "from-image"}), f = Math.min(1, 1280 / Math.max(i.width, i.height)), c = Object.assign(document.createElement("canvas"), {width: Math.round(i.width * f), height: Math.round(i.height * f)});
  c.getContext("2d").drawImage(i, 0, 0, c.width, c.height); return new Promise(r => c.toBlob(r, "image/jpeg", .8));
}

// ---------- Aktionen ----------
const draft = () => S.rounds.draft ??= {step: 0, len: "Q", start: nextStart(), areas: {}, picks: [], plans: {}}, sd = () => save("rounds", "draft");
const makePlan = g => ({t: g.t, k: g.k, c: g.c || "", why: "", cue: "", obs: "", alt: "", n: +g.n || 3, steps: g.k === "H" ? {} : Object.fromEntries((g.s || (g.k === "X" ? TRIP_STEPS : ["", "", ""])).map((t, i) => [i, {t}]))});
const uid = p => p + Date.now().toString(36);
const A = {
  tip: showTip, tab: x => view(x), wizard: () => view("wizard"), later: () => { ui.later = 1; view("heute"); }, close: () => view("close"),
  day: x => ui.day = add(ui.day, +x), max: x => ui.max = +x, min: x => ui.min = +x, long: x => { ui.long = x; ui.to = `days/${x}/text`; }, goto: x => ui.to = x, fold: () => { ui.open = null; },
  joy: () => { ui.open = "woche"; ui.v = "heute"; ui.to = "settings/main/joy.t"; },
  skip: x => { const m = main(); m.skip = {d: today(), k: {...(m.skip?.d === today() ? m.skip.k : {}), [x]: 1}}; save("settings", "main"); toast("Für heute ausgeblendet", () => { m.skip.k = {...m.skip.k, [x]: 0}; save("settings", "main"); }); }, kind: x => { ui.kind = x; ui.q = ""; }, more: () => ui.show += 40,
  mood: x => { const [k, n] = x.split("/"), d = doc("days", k); d.mood = d.mood === +n ? null : +n; save("days", k); },
  fin: x => { const d = doc("days", x); d.fin = d.fin ? null : 1; save("days", x); top(); }, next: x => { const d = doc("days", x); d.nextd = today(); save("days", x); toast(`Erledigt: ${d.next}`, () => { d.nextd = null; save("days", x); }); },
  shotdel: async x => { const d = doc("days", x), id = d.photo; d.photo = null; save("days", x); await assets.delete(id).catch(() => {}); },
  tick: x => { const [d, id] = x.split("/"), o = doc("days", d); o.h ??= {}; o.h[id] ? delete o.h[id] : o.h[id] = 1; save("days", d); },
  step: x => { const [r, id, i] = x.split("/"), s = S.rounds[r].plans[id].steps[i]; s.d = s.d ? null : today(); save("rounds", r); },
  plan: x => { ui.g = x; view("plan"); },
  done: x => { const g = G(x), d = doc("goals", x); d.done = [...(g.done || []), {d: today()}]; save("goals", x); toast(`Erledigt: ${g.t}`, () => A.undone(`${x}/${d.done.length - 1}`)); },
  undone: x => { const [id, i] = x.split("/"); doc("goals", id).done = G(id).done.filter((_, k) => k !== +i); save("goals", id); },
  star: x => { doc("goals", x).star = G(x).star ? 0 : 1; save("goals", x); },
  off: x => { const g = G(x); doc("goals", x).off = g.off ? 0 : 1; save("goals", x); if (ui.v === "edit") view("ziele"); if (!g.off) toast(`Weggelegt: ${g.t}`, () => { doc("goals", x).off = 0; save("goals", x); }); },
  edit: x => { ui.g = x; ui.back = ui.v; view("edit"); }, new: () => newGoal("ziele"), wnew: () => newGoal("wizard"),
  editok: () => { const g = G(ui.g); if (!g.t) drop("goals", ui.g); view(ui.back === "wizard" ? "wizard" : ui.back || "ziele"); },
  open: x => { if (EX[x]) A.ex(x); else if (x === "runde") view(active() ? "close" : "wizard"); else A.sub(x); },
  sub: x => { ui.sub = x; view("journal"); }, week: x => { ui.wk = x; ui.open = "woche"; ui.to = "fold"; }, month: x => { ui.v = "heute"; ui.mo = x; ui.open = "monat"; ui.to = "fold"; },
  wk: x => ui.wk = add(ui.wk || openWeek(), 7 * x), mo: x => ui.mo = addM(ui.mo || dueMonth(), +x),
  contact: x => { doc("people", x).last = today(); save("people", x); toast("Notiert"); },
  weekdone: x => { const w = doc("weeks", x); w.done = w.done ? null : today(); save("weeks", x); if (w.done && ui.v === "heute") { ui.open = null; top(); } if (w.done) toast("Wochencheck gemacht. Der Abschnitt auf deiner Bahn ist gelb."); },
  monthdone: x => { const w = doc("months", x); w.done = w.done ? null : today(); save("months", x); if (w.done && ui.v === "heute") { ui.open = null; top(); } if (w.done) toast("Rückblick gemacht"); },
  async report(w) {
    const r = Object.values(S.rounds).find(r => r.plans && r.end && r.start <= add(w, 6) && r.end >= w), id = Object.keys(S.rounds).find(k => S.rounds[k] === r);
    const t = [`Meine Woche, ${fmt(w)} bis ${fmt(add(w, 6))}:`, ...r.picks.map(g => { const p = r.plans[g], h = p.k === "H" ? habit({...r, id}, g).of(w) : null, n = S.weeks[w]?.next?.[g]; return `${p.t}: ${h ? `${h.done} von ${h.target}` : stepText(p)}${n ? `. Als Nächstes: ${n}` : ""}`; })].join("\n");
    try { await navigator.clipboard.writeText(t); toast("Kurzbericht kopiert"); } catch { $("rep").hidden = false; $("rep").value = t; $("rep").select(); toast("Text ist markiert, bitte selbst kopieren"); } return false;
  },
  photodel: async m => { const id = S.months[m].photo; S.months[m].photo = null; save("months", m); try { await assets.delete(id); } catch { /* Verweis ist schon entfernt */ } },
  addtrip: () => { const id = uid("t"); doc("trips", id).place = ""; save("trips", id); }, addperson: () => { const id = uid("p"); doc("people", id).name = ""; save("people", id); },
  del: k => { if (ui.del !== k) { ui.del = k; return; } const [c, id] = k.split("/"); ui.del = null; drop(c, id); if (c === "texts") A.sub("schreiben"); },
  ex: x => { const n = Object.values(S.texts).filter(t => t.ex === x).length, open = Object.keys(S.texts).find(k => S.texts[k].ex === x && !S.texts[k].text); if (open) ui.tx = open; else { ui.tx = uid("x"); S.texts[ui.tx] = {ex: x, k: n, d: today(), text: "", end: ""}; } ui.tEnd = null; view("ex"); },
  opentext: x => { ui.tx = x; ui.tEnd = null; view("ex"); }, exok: () => { ui.tEnd = null; if (!S.texts[ui.tx].text) drop("texts", ui.tx); A.sub("schreiben"); },
  clock: x => ui.tEnd = ui.tEnd ? null : Date.now() + x * 6e4,
  export: async () => {
    if (!packed) { toast("Sicherung wird gepackt"); packed = await pack(); }
    try { await downloads.save({filename: `runde-2027-sicherung-${today()}.zip`, data: packed}); main().backup = today(); save("settings", "main"); toast("Gesichert. Leg die Datei in die Cloud."); }
    catch (e) { toast(e.code === "declined" ? "Nicht gesichert" : e.code === "NotAllowedError" ? "Fertig gepackt. Tippe noch einmal auf Sichern." : "Sicherung hat nicht geklappt"); }
    if ($("reel").open) return false;
  },
  ics: async () => { try { await downloads.save({filename: "runde-erinnerungen.ics", data: calendar()}); } catch (e) { if (e.code !== "declined") toast("Die Kalenderdatei ließ sich nicht speichern"); } },
  reel: play, rnext: () => step(1), rprev: () => step(-1), rclose: () => { $("reel").close(); return false; }, rpause: () => { R.stop = !R.stop; return drawReel(); },
  rform: k => { $("reel").close(); A.month(k); },
  best: x => { const [k, d] = x.split("/"), v = chosen(k) === d ? null : d; if (isM(k)) { doc("months", k).best = v; save("months", k); } else { const m = main(); m.years = {...m.years, [k]: {...m.years?.[k], best: v}}; save("settings", "main"); } if ($("reel").open) return drawReel(); },
  fill: x => { const i = x.indexOf("="); put(x.slice(0, i), x.slice(i + 1)); }, addstep: p => { const s = get(p + ".steps") || {}; put(`${p}.steps.${Math.max(-1, ...Object.keys(s).map(Number)) + 1}`, {t: ""}); },
  len: x => { draft().len = x; sd(); }, warea: x => { const d = draft(); d.areas[x] = !d.areas[x]; sd(); },
  wpick: x => { const d = draft(), i = d.picks.indexOf(x); if (i >= 0) d.picks.splice(i, 1); else if (d.picks.length === 2) return toast("Zwei sind das Maximum. Nimm erst eines heraus."); else d.picks.push(x); sd(); },
  wback: () => { draft().step--; sd(); top(); },
  wnext: () => {
    const d = draft(), id = d.picks[d.step - 3];
    if (d.step === 2) { if (!d.picks.length) return toast("Wähle mindestens ein Ziel"); d.plans = Object.fromEntries(d.picks.map(p => [p, d.plans[p] || makePlan(G(p))])); }
    if (id && !(d.plans[id].obs && d.plans[id].alt)) { toast("Fülle noch Wenn und Dann aus. Ein Tipp auf einen Vorschlag genügt."); return; }
    if (d.step === 3 + d.picks.length) { const {step, areas, ...r} = d, rid = uid("r"); S.rounds[rid] = {...clone(r), end: endFor(d.start, d.len)}; save("rounds", rid); d.picks.forEach(p => { if (G(p).star) { doc("goals", p).star = 0; save("goals", p); } }); drop("rounds", "draft"); toast("Deine Runde läuft"); return view("heute"); }
    d.step++; sd(); top();
  },
  res: x => { const [id, k] = x.split("/"), r = S.rounds[active().id]; r.res ??= {}; r.res[id] = k; save("rounds", active().id); },
  finish: () => {
    const {id} = active(), r = S.rounds[id]; if (r.picks.some(p => !r.res?.[p])) return toast("Entscheide bei jedem Ziel, wie es weitergeht");
    r.closed = today(); save("rounds", id);
    r.picks.filter(p => r.res[p] === "ja" && r.plans[p].k !== "H").forEach(p => { doc("goals", p).done = [...(G(p).done || []), {d: today(), note: r.learn?.[p] || ""}]; save("goals", p); });
    const keep = r.picks.filter(p => r.res[p] === "weiter"), rest = p => ({...clone(p), steps: Object.fromEntries(steps(p).filter(s => !s.d).map((s, i) => [i, {t: s.t}]))});
    S.rounds.draft = {step: 0, len: r.len, start: nextStart(), areas: {}, picks: keep, plans: Object.fromEntries(keep.map(p => [p, rest(r.plans[p])]))}; sd(); view("wizard");
  }
};
function newGoal(back) { const id = uid("own"); S.goals[id] = {own: 1, a: ui.area || "sport", k: back === "wizard" ? "P" : "M", t: "", c: "", n: 3, h: 2, o: 1, star: back === "wizard" ? 1 : 0}; ui.g = id; ui.back = back; view("edit"); }
const top = () => ui.scroll = 0;
function view(v) { ui.v = v; ui.open = null; top(); const h = "#" + v; if (TABS.includes(v) && location.hash !== h) history.replaceState(null, "", h); }

// ---------- Hinweise ----------
function showTip(id) { const [t, p, s, u] = TIPS[id]; $("tipt").textContent = t; $("tipp").textContent = p; $("tipa").textContent = s; $("tipa").href = u; $("tip").dataset.id = id; if (!$("tip").open) $("tip").showModal(); return false; }
function autoTip() {
  const m = S.settings.main || {}, seen = m.seen || {}, d = S.rounds.draft, wiz = ui.v === "wizard", r = active();
  const plan = wiz && d?.step > 2 && d.plans[d.picks[d.step - 3]];
  const want = wiz ? (d?.step === 2 ? ["zwei"] : plan ? (d.step === 3 ? ["woop"] : ["warum"]) : [])
    : ui.v === "heute" && evening() ? ["foto", "morgen", "klein"] : ui.v === "heute" && r ? [r.picks.some(id => r.plans[id].k === "H" && habit(r, id).used) ? "reserve" : "", r.picks.includes("sport1") ? "lauf" : "", "klein"]
    : ui.v === "journal" ? {woche: ["dank", "messen", "freude"], monat: ["leben"], schreiben: ["abstand"], menschen: ["menschen"]}[ui.sub] || [] : ui.v === "edit" ? ["hin"] : [];
  const id = want.find(x => x && !seen[x]); if (id && (wiz || m.tipDay !== today()) && !$("tip").open) showTip(id);
}
let toastT; function toast(t, undo) { ($("reel").open ? $("reel") : document.body).append($("toast")); $("toast").innerHTML = `<span>${esc(t)}</span>${undo ? "<button>Rückgängig</button>" : ""}`; $("toast").hidden = false; if (undo) $("toast").querySelector("button").onclick = () => { undo(); $("toast").hidden = true; render(); }; clearTimeout(toastT); toastT = setTimeout(() => $("toast").hidden = true, undo ? 7000 : 4500); }

// ---------- Zeichnen ----------
let shown = "";
function render() {
  if (!loaded) return;
  const a = document.activeElement, key = a?.dataset?.act ? `[data-act="${a.dataset.act}"][data-x="${CSS.escape(a.dataset.x)}"]` : a?.id ? "#" + CSS.escape(a.id) : null;
  $("app").innerHTML = V[ui.v](); $("app").className = ui.v === "wizard" ? "wiz" : ""; $("tabs").hidden = ["wizard", "neu"].includes(ui.v); document.body.style.paddingBottom = $("tabs").hidden ? "0" : "";
  document.querySelectorAll("#tabs a").forEach(l => l.hash === "#" + ({plan: "heute", close: "heute", ex: "journal", edit: "ziele"}[ui.v] || ui.v) ? l.setAttribute("aria-current", "page") : l.removeAttribute("aria-current"));
  const run = $("run"); if (run) { const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", run.dataset.d); const q = p.getPointAtLength(run.dataset.f * p.getTotalLength()); run.setAttribute("cx", q.x); run.setAttribute("cy", q.y); }
  if (key) $("app").querySelector(key)?.focus({preventScroll: true});
  if (ui.to) { const e = $(ui.to); e?.scrollIntoView({block: e.id === "fold" || e.id === "tag" ? "start" : "center"}); if (e?.dataset.b) e.focus({preventScroll: true}); ui.to = ui.scroll = null; }
  if (ui.scroll === 0) { scrollTo(0, 0); ui.scroll = null; }
  shown = today(); const k = ui.v === "heute" && !ui.open && main().reelDay !== today() && !$("tip").open && !$("reel").open && dueReel(); if (k) play(k); else if (!$("reel").open) autoTip();
}
const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && document.activeElement.type !== "file";
let late = false; const refresh = () => { if (typing()) late = true; else render(); };

// ---------- Ereignisse ----------
document.addEventListener("click", async e => { const b = e.target.closest("#app [data-act], #reel [data-act]"); if (!b) return; const {act, x} = b.dataset; if (act !== "del") ui.del = null; if (await A[act](x) !== false) render(); flushAll(); });
document.addEventListener("input", e => { const t = e.target; if (t.dataset.b && !t.dataset.r) put(t.dataset.b, t.value); else if (t.id === "q" || t.id === "aq") { ui[t.id] = t.value; const id = t.id === "q" ? "glist" : "alist", box = document.createElement("div"); box.innerHTML = V[ui.v](); $(id).innerHTML = box.querySelector("#" + id).innerHTML; } });
document.addEventListener("change", async e => {
  const t = e.target;
  if (t.dataset.r) { put(t.dataset.b, t.value); render(); }
  else if (t.id === "area") { ui.area = t.value; render(); }
  else if (t.id === "wstart") { draft().start = t.value >= nextStart() ? t.value : nextStart(); sd(); render(); }
  else if (t.id === "imp" && t.files[0]) {
    try { toast("Datei wird eingelesen"); toast(`${await restore(t.files[0])} Einträge übernommen`); view(active() ? "heute" : "wizard"); } catch { toast("Diese Datei enthält keine Daten aus dieser App"); } render();
  }
  else if ((t.id === "photo" || t.dataset.shot) && t.files[0]) {
    const [c, id] = t.dataset.shot ? ["days", t.dataset.shot] : ["months", ui.mo || dueMonth()]; toast("Foto wird gespeichert");
    try { const up = await assets.upload(await shrink(t.files[0])), d = doc(c, id); d.photo = up.id; if (c === "months") d.best = null; save(c, id); toast("Foto gespeichert"); }
    catch { toast("Das Foto ließ sich nicht speichern. Versuch es mit einem JPEG."); } render();
  }
});
document.addEventListener("focusout", () => setTimeout(() => { if (late && !typing()) { late = false; render(); } }, 150));
$("tipx").onclick = () => $("tip").close(); $("tip").onclick = e => { if (e.target === $("tip")) $("tip").close(); };
$("tip").addEventListener("close", () => { const m = main(); m.seen = {...m.seen, [$("tip").dataset.id]: 1}; m.tipDay = today(); save("settings", "main"); flushAll(); });
// Gesehen ist ein Rückblick erst, wenn die Auswahl erreicht wurde. Sonst kommt er am nächsten Tag wieder.
$("reel").addEventListener("close", () => { document.body.append($("toast")); if (!isW(R.k)) { const m = main(); if (R.i >= R.s.length - 2) m.reels = {...m.reels, [R.k]: 1}; m.reelDay = today(); save("settings", "main"); flushAll(); } render(); });
$("reel").addEventListener("animationend", e => e.animationName === "fill" && step(1));
$("reel").addEventListener("keydown", e => { if (e.target.tagName !== "INPUT" && /^Arrow(Left|Right)$/.test(e.key) && R.i) step(e.key === "ArrowRight" ? 1 : -1); });
$("reel").addEventListener("click", e => { if (R.i && !R.s[R.i].stay && e.target.closest(".rb") && !e.target.closest("button")) step(e.clientX < innerWidth / 3 ? -1 : 1); });
const route = () => { const h = location.hash.slice(1); if (loaded && TABS.includes(h)) { ui.v = h; ui.open = null; top(); render(); } };
addEventListener("hashchange", route);
document.addEventListener("visibilitychange", () => { if (document.hidden) flushAll(); else if (loaded) refresh(); });
setInterval(() => {
  if (ui.tEnd && $("clock")) { const s = Math.max(0, Math.round((ui.tEnd - Date.now()) / 1000)); $("clock").textContent = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; if (!s) { ui.tEnd = null; toast("Die Zeit ist um. Schreib noch einen Satz zum Abschluss."); } }
  if (loaded && shown !== today()) { if (ui.day === shown) ui.day = today(); refresh(); }
}, 1000);

// ---------- Start ----------
function start() { loaded = true; // Auswahl und Runden aus der Probezeit beginnen am 1. Januar
  Object.entries(S.rounds).forEach(([id, r]) => { if (id === "draft" ? r.start < nextStart() : !r.closed && r.start < FIRST && today() <= FIRST) { r.start = nextStart(); save("rounds", id); } });
  if (!["edit", "plan", "ex", "close"].includes(ui.v)) { const h = location.hash.slice(1); if (TABS.includes(h)) ui.v = h; if (!active() && !ui.later && !h) ui.v = "wizard"; } if (!V[ui.v]) ui.v = "heute"; if (isLocal() && !goals().length && !active()) ui.v = "neu"; render(); }
async function connect() {
  const local = () => { db = null; foot("Speichern ist hier nicht verfügbar. Deine Eingaben gehen beim Schließen verloren."); if (!loaded) start(); };
  if (!window.claude?.use) return local();
  const slow = setTimeout(() => { if ($("load")) $("load").textContent = "Der Speicher antwortet noch nicht. Bitte lass die Seite kurz offen."; }, 10000);
  [assets, downloads] = [null, null]; window.claude.use("assets").then(x => { assets = x; if (loaded) refresh(); }); window.claude.use("downloads").then(x => { downloads = x; if (loaded) refresh(); });
  db = await window.claude.use("db"); if (!db) { clearTimeout(slow); return local(); }
  const ready = new Set(), fail = () => { clearTimeout(slow); local(); };
  COLS.forEach(c => db.collection(c).onSnapshot(s => {
    const next = Object.fromEntries(s.docs.map(d => [d.id, clone(d.data())]));
    for (const k of [...dirty, ...busy]) { const [kc, id] = k.split("/"); if (kc === c) { if (S[c][id]) next[id] = S[c][id]; else delete next[id]; } }
    const changed = norm(next) !== norm(S[c]); if (changed) S[c] = next;
    if (!s.metadata.fromCache) ready.add(c);
    if (!loaded && ready.size === COLS.length) { clearTimeout(slow); foot("Deine Einträge werden automatisch gespeichert"); start(); [...dirty].forEach(flush); } else if (loaded && changed) refresh();
  }, fail));
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ui, open: [...dirty, ...busy].map(k => { const [c, id] = k.split("/"); return [k, S[c][id] ?? null]; })}));
const boot = d => { if (d?.ui) ui = {...ui, ...d.ui, scroll: null}; (d?.open || []).forEach(([k, v]) => { const [c, id] = k.split("/"); if (v) S[c][id] = v; dirty.add(k); }); connect(); };
hot?.ready ? hot.ready(boot) : boot(hot?.data);
}

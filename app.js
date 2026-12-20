'use strict';
/* Mein Journal – lokale PWA. Alle Daten bleiben in IndexedDB auf diesem Gerät. */

const CATS = [['ort','📍','Ort'],['essen','🍜','Essen'],['musik','🎧','Musik'],['buch','📖','Buch / Film'],
  ['hobby','🎨','Hobby'],['person','🧑‍🤝‍🧑','Person'],['wissen','💡','Wissen'],['sonst','✨','Sonstiges']];
const FEEL = [[1,'😌','sehr locker'],[2,'🙂','locker'],[3,'😅','ordentlich'],[4,'💪','hart'],[5,'🔥','am Limit']];
const catOf = k => CATS.find(c => c[0] === k) || CATS[7];

/* ---------- Helfer ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayDiff = (a, b) => Math.round((b - a) / 864e5);
const fmtLong = d => d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtShort = d => d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const mondayOf = d => addDays(d, -((d.getDay() + 6) % 7));
const todayStr = () => ymd(new Date());

/* ---------- Datenbank (IndexedDB) ---------- */
const DB = (() => {
  let db;
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open('journal', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('entries', { keyPath: 'date' }); r.result.createObjectStore('photos', { keyPath: 'id' }); };
    r.onsuccess = () => { db = r.result; res(); };
    r.onerror = () => rej(r.error);
  });
  const run = (store, mode, fn) => new Promise((res, rej) => {
    const t = db.transaction(store, mode); const rq = fn(t.objectStore(store));
    t.oncomplete = () => res(rq && rq.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
  return {
    open,
    get: (s, k) => run(s, 'readonly', o => o.get(k)),
    all: s => run(s, 'readonly', o => o.getAll()),
    put: (s, v) => run(s, 'readwrite', o => o.put(v)),
    del: (s, k) => run(s, 'readwrite', o => o.delete(k)),
    clear: s => run(s, 'readwrite', o => o.clear()),
  };
})();

const entries = new Map();
const hasContent = e => !!(e.sport || e.discoveries.length || e.highlight.text.trim() || e.highlight.photo);

/* ---------- Fotos ---------- */
const urlCache = new Map();
async function photoURL(id) {
  if (!id) return '';
  if (urlCache.has(id)) return urlCache.get(id);
  const p = await DB.get('photos', id);
  if (!p) return '';
  const u = URL.createObjectURL(p.blob); urlCache.set(id, u); return u;
}
function hydrate(el) { el.querySelectorAll('img[data-photo]').forEach(async im => { const u = await photoURL(im.dataset.photo); if (u) im.src = u; }); }
async function storePhoto(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
  const id = crypto.randomUUID();
  await DB.put('photos', { id, blob });
  return id;
}
async function dropPhoto(id) { if (!id) return; await DB.del('photos', id); urlCache.delete(id); }

/* ---------- Zustand ---------- */
const root = $('#view');
let view = 'today', curDate = todayStr(), cur = null, saveTimer = null;
let heatYear = new Date().getFullYear(), heatMode = 'sport';
let revMode = 'month', revCursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let query = '';

const blank = d => ({ date: d, sport: null, discoveries: [], highlight: { text: '', photo: null } });
const loadCur = () => { cur = structuredClone(entries.get(curDate) || blank(curDate)); };
const setStatus = t => { const s = $('#status'); if (s) s.textContent = t; };
function scheduleSave() { setStatus('…'); clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500); }
async function saveNow() {
  saveTimer = null;
  const copy = structuredClone(cur);
  if (!hasContent(copy)) { entries.delete(copy.date); await DB.del('entries', copy.date); }
  else { entries.set(copy.date, copy); await DB.put('entries', copy); }
  setStatus('Gespeichert ✓');
}
async function flush() { if (saveTimer) { clearTimeout(saveTimer); await saveNow(); } }

/* ---------- Navigation ---------- */
async function go(v) {
  await flush();
  view = v;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  if (v === 'today') loadCur();
  await ({ today: renderToday, history: renderHistory, stats: renderStats, map: renderMap, more: renderMore })[v]();
  window.scrollTo(0, 0);
}
async function shift(n) {
  await flush();
  curDate = ymd(addDays(parse(curDate), n)); loadCur(); renderToday(); window.scrollTo(0, 0);
}

/* ---------- Heute ---------- */
function memoryCard() {
  if (curDate !== todayStr()) return '';
  const past = [...entries.values()].filter(e => e.date < curDate && e.highlight.text.trim());
  if (!past.length) return '';
  const md = curDate.slice(5);
  const same = past.filter(e => e.date.slice(5) === md).sort((a, b) => b.date.localeCompare(a.date));
  let e, label;
  if (same.length) { e = same[0]; const y = +curDate.slice(0, 4) - +e.date.slice(0, 4); label = `Vor ${y} Jahr${y > 1 ? 'en' : ''}`; }
  else { const h = [...curDate].reduce((a, c) => a + c.charCodeAt(0), 0); e = past[h % past.length]; label = 'Erinnerung'; }
  return `<section class="card mem"><span class="sub">${label} · ${esc(fmtShort(parse(e.date)))}</span>
    <p class="hl">${esc(e.highlight.text)}</p>${e.highlight.photo ? `<img class="ph" data-photo="${e.highlight.photo}" alt="">` : ''}</section>`;
}
function photoBlock(id, act) {
  return id
    ? `<img class="ph" data-photo="${id}" alt=""><button class="link" data-act="rm${act}">Foto entfernen</button>`
    : `<label class="btn">📷 Foto<input type="file" accept="image/*" hidden data-act="${act}"></label>`;
}
function discHTML(d, i) {
  const hasGeo = d.lat != null;
  return `<div class="disc" data-i="${i}">
    <div class="row"><select data-f="cat">${CATS.map(c => `<option value="${c[0]}"${c[0] === d.cat ? ' selected' : ''}>${c[1]} ${c[2]}</option>`).join('')}</select>
      <button class="x" data-act="rmDisc" aria-label="Entdeckung löschen">✕</button></div>
    <textarea data-f="text" rows="2" placeholder="Was war neu für dich?">${esc(d.text)}</textarea>
    <div class="row"><input type="text" data-f="place" placeholder="Ort (optional)" value="${esc(d.place)}">
      <button class="small-btn" data-act="geo" title="Aktuellen Standort speichern">🎯</button></div>
    ${hasGeo ? `<div class="sub">📍 ${d.lat.toFixed(4)}, ${d.lng.toFixed(4)} <button class="link" data-act="clearGeo">entfernen</button></div>` : ''}
    <div>${photoBlock(d.photo, 'dPhoto')}</div></div>`;
}
function renderToday() {
  const isToday = curDate === todayStr();
  const s = cur.sport;
  root.innerHTML = `
    <div class="datebar">
      <button data-act="prev" aria-label="Vorheriger Tag">‹</button>
      <div data-act="pick"><h1>${esc(fmtLong(parse(curDate)))}</h1><span class="sub">${isToday ? 'Heute · ' : ''}Datum antippen zum Wechseln</span></div>
      <button data-act="next" aria-label="Nächster Tag" ${isToday ? 'disabled' : ''}>›</button>
    </div>
    <input type="date" id="pick" max="${todayStr()}" value="${curDate}">
    <div class="sub status" id="status"></div>
    ${memoryCard()}
    <section class="card"><h2>🏃 Sport</h2>
      <div class="seg"><button data-act="sportYes" class="${s?.done ? 'on' : ''}">Sport gemacht</button>
      <button data-act="sportNo" class="${s && !s.done ? 'on' : ''}">Ruhetag</button></div>
      ${s?.done ? `<div class="sub" style="margin-top:10px">Wie anstrengend / wie fühlte es sich an?</div>
      <div class="feel">${FEEL.map(f => `<button data-act="feel" data-v="${f[0]}" class="${s.feel === f[0] ? 'on' : ''}"><b>${f[1]}</b>${f[2]}</button>`).join('')}</div>` : ''}
    </section>
    <section class="card"><h2>🧭 Neues erkundet</h2>
      ${cur.discoveries.map(discHTML).join('')}
      <button class="ghost" data-act="addDisc">+ Entdeckung hinzufügen</button>
    </section>
    <section class="card"><h2>⭐ Highlight des Tages</h2>
      <textarea data-f="hl" rows="2" maxlength="240" placeholder="Ein Satz über den besten Moment heute …">${esc(cur.highlight.text)}</textarea>
      <div style="margin-top:8px">${photoBlock(cur.highlight.photo, 'hPhoto')}</div>
    </section>`;
  hydrate(root);
}

/* ---------- Verlauf ---------- */
async function renderHistory() {
  root.innerHTML = `<h1>Verlauf</h1><input type="text" class="search" id="q" placeholder="Suchen …" value="${esc(query)}"><div id="list"></div>`;
  drawList();
}
function drawList() {
  const q = query.trim().toLowerCase();
  const list = [...entries.values()].filter(hasContent).sort((a, b) => b.date.localeCompare(a.date)).filter(e => {
    if (!q) return true;
    return [e.highlight.text, ...e.discoveries.flatMap(d => [d.text, d.place, catOf(d.cat)[2]])].join(' ').toLowerCase().includes(q);
  });
  const el = $('#list');
  if (!list.length) { el.innerHTML = `<p class="empty">${q ? 'Nichts gefunden.' : 'Noch keine Einträge. Starte unter „Heute“.'}</p>`; return; }
  el.innerHTML = list.map(e => `<article class="card entry">
    <h2><span>${esc(fmtShort(parse(e.date)))}</span><button class="link" data-act="edit" data-date="${e.date}">bearbeiten</button></h2>
    ${e.sport ? `<span class="chip">${e.sport.done ? '🏃 Sport ' + (FEEL.find(f => f[0] === e.sport.feel)?.[1] || '') : '🛋️ Ruhetag'}</span>` : ''}
    ${e.highlight.text ? `<p class="hl">${esc(e.highlight.text)}</p>` : ''}
    ${e.highlight.photo ? `<img class="ph" data-photo="${e.highlight.photo}" alt="">` : ''}
    ${e.discoveries.map(d => `<div style="margin-top:8px"><span class="chip">${catOf(d.cat)[1]} ${catOf(d.cat)[2]}${d.place ? ' · ' + esc(d.place) : ''}</span>
      <div>${esc(d.text)}</div>${d.photo ? `<img class="ph" data-photo="${d.photo}" alt="">` : ''}</div>`).join('')}
  </article>`).join('');
  hydrate(el);
}

/* ---------- Auswertung ---------- */
function streaks() {
  const set = new Set([...entries.values()].filter(e => e.sport?.done).map(e => e.date));
  let c = 0, d = new Date(); if (!set.has(ymd(d))) d = addDays(d, -1);
  while (set.has(ymd(d))) { c++; d = addDays(d, -1); }
  let best = 0, run = 0, prev = null;
  for (const s of [...set].sort()) { const dt = parse(s); run = prev && dayDiff(prev, dt) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = dt; }
  return { cur: c, best, total: set.size };
}
function heatmap(year, mode) {
  const start = new Date(year, 0, 1), first = addDays(start, -((start.getDay() + 6) % 7));
  const weeks = Math.ceil((dayDiff(first, new Date(year, 11, 31)) + 1) / 7);
  let cells = '';
  for (let w = 0; w < weeks; w++) for (let k = 0; k < 7; k++) {
    const day = addDays(first, w * 7 + k), key = ymd(day);
    if (day.getFullYear() !== year) { cells += '<i class="hc out"></i>'; continue; }
    const e = entries.get(key); let l = 0;
    if (e) l = mode === 'sport' ? (e.sport?.done ? (e.sport.feel || 3) : 0)
      : Math.min(5, (e.sport ? 1 : 0) + e.discoveries.length + (e.highlight.text || e.highlight.photo ? 1 : 0));
    cells += `<i class="hc l${l}" title="${key}"></i>`;
  }
  return `<div class="heatwrap"><div class="heat">${cells}</div></div>`;
}
function review() {
  const from = revMode === 'month' ? revCursor : new Date(revCursor.getFullYear(), 0, 1);
  const to = revMode === 'month' ? new Date(from.getFullYear(), from.getMonth() + 1, 1) : new Date(from.getFullYear() + 1, 0, 1);
  const f = ymd(from), t = ymd(to), now = new Date();
  const list = [...entries.values()].filter(e => e.date >= f && e.date < t).sort((a, b) => b.date.localeCompare(a.date));
  const elapsed = Math.max(1, Math.min(dayDiff(from, to), dayDiff(from, now) + 1));
  const sport = list.filter(e => e.sport?.done), feels = sport.map(e => e.sport.feel).filter(Boolean);
  const discs = list.flatMap(e => e.discoveries.map(d => ({ ...d, date: e.date })));
  const hls = list.filter(e => e.highlight.text.trim() || e.highlight.photo);
  const cats = CATS.map(c => [c, discs.filter(d => d.cat === c[0]).length]).filter(x => x[1]);
  const label = revMode === 'month' ? from.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }) : String(from.getFullYear());
  return `<section class="card"><div class="hd"><h2 style="margin:0">Rückblick</h2>
      <div class="seg"><button data-act="revMode" data-v="month" class="${revMode === 'month' ? 'on' : ''}">Monat</button><button data-act="revMode" data-v="year" class="${revMode === 'year' ? 'on' : ''}">Jahr</button></div></div>
    <div class="hd"><b>${esc(label)}</b><div class="nav2"><button data-act="revShift" data-v="-1">‹</button><button data-act="revShift" data-v="1">›</button></div></div>
    <div class="big"><div><b>${sport.length}</b><span>Sporttage (${Math.round(sport.length / elapsed * 100)} %)</span></div>
      <div><b>${discs.length}</b><span>Entdeckungen</span></div><div><b>${hls.length}</b><span>Highlights</span></div></div>
    ${feels.length ? `<p class="sub" style="text-align:center">Ø Anstrengung ${(feels.reduce((a, b) => a + b, 0) / feels.length).toFixed(1)} / 5</p>` : ''}
    ${cats.length ? `<div class="tags" style="display:flex;flex-wrap:wrap;gap:6px;justify-content:center">${cats.map(([c, n]) => `<span class="chip">${c[1]} ${c[2]} · ${n}</span>`).join('')}</div>` : ''}
    ${hls.length ? `<details ${revMode === 'month' ? 'open' : ''}><summary>Alle Highlights (${hls.length})</summary>${hls.map(e => `<p><span class="sub">${esc(fmtShort(parse(e.date)))}</span><br>${esc(e.highlight.text)}</p>${e.highlight.photo ? `<img class="ph" data-photo="${e.highlight.photo}" alt="">` : ''}`).join('')}</details>` : '<p class="empty">Keine Einträge in diesem Zeitraum.</p>'}
    ${discs.length ? `<details><summary>Alle Entdeckungen (${discs.length})</summary>${discs.map(d => `<p><span class="chip">${catOf(d.cat)[1]} ${catOf(d.cat)[2]}</span> <span class="sub">${esc(fmtShort(parse(d.date)))}</span><br>${esc(d.text)}${d.place ? ` <span class="sub">· ${esc(d.place)}</span>` : ''}</p>`).join('')}</details>` : ''}
  </section>`;
}
async function renderStats() {
  const st = streaks(), now = new Date(), mon = mondayOf(now);
  const days = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const dots = days.map((n, i) => {
    const d = addDays(mon, i), e = entries.get(ymd(d));
    return `<div class="${ymd(d) === todayStr() ? 'today' : ''}"><i class="${e?.sport?.done ? 'done' : e?.sport ? 'rest' : ''}"></i>${n}</div>`;
  }).join('');
  const weeks = [];
  for (let w = 7; w >= 0; w--) {
    const s = addDays(mon, -7 * w); let n = 0;
    for (let k = 0; k < 7; k++) if (entries.get(ymd(addDays(s, k)))?.sport?.done) n++;
    weeks.push([s, n]);
  }
  const yrs = [...new Set([heatYear, now.getFullYear(), ...[...entries.keys()].map(k => +k.slice(0, 4))])].sort();
  root.innerHTML = `<h1>Auswertung</h1>
    <section class="card"><h2>🏃 Sport</h2>
      <div class="big"><div><b>${st.cur}</b><span>Tage am Stück</span></div><div><b>${st.best}</b><span>Bester Streak</span></div><div><b>${st.total}</b><span>Sporttage gesamt</span></div></div>
      <h3>Diese Woche</h3><div class="dots">${dots}</div>
      <h3>Letzte 8 Wochen</h3><div class="bars">${weeks.map(([s, n]) => `<div title="ab ${ymd(s)}"><em>${n}</em><i style="height:${n / 7 * 100}%"></i>${s.getDate()}.${s.getMonth() + 1}.</div>`).join('')}</div>
    </section>
    <section class="card"><div class="hd"><h2 style="margin:0">Jahresübersicht</h2>
      <div class="seg"><button data-act="heatMode" data-v="sport" class="${heatMode === 'sport' ? 'on' : ''}">Sport</button><button data-act="heatMode" data-v="all" class="${heatMode === 'all' ? 'on' : ''}">Alles</button></div></div>
      <div class="hd"><b>${heatYear}</b><div class="nav2"><button data-act="heatShift" data-v="-1" ${heatYear <= yrs[0] ? 'disabled' : ''}>‹</button><button data-act="heatShift" data-v="1" ${heatYear >= now.getFullYear() ? 'disabled' : ''}>›</button></div></div>
      ${heatmap(heatYear, heatMode)}
      <p class="sub">${heatMode === 'sport' ? 'Farbe = Anstrengung (hell → dunkel → rot).' : 'Farbe = Anzahl der Einträge (Sport, Highlight, Entdeckungen).'}</p>
    </section>
    ${review()}`;
  hydrate(root);
  if (heatYear === now.getFullYear()) { const w = $('.heatwrap'); w.scrollLeft = w.scrollWidth; }
}

/* ---------- Karte ---------- */
let leafletP;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return leafletP ||= new Promise((res, rej) => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(l);
    const s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; s.onload = res; s.onerror = () => { leafletP = null; rej(); };
    document.head.appendChild(s);
  });
}
async function renderMap() {
  const all = [...entries.values()].sort((a, b) => b.date.localeCompare(a.date)).flatMap(e => e.discoveries.map(d => ({ ...d, date: e.date })));
  const pts = all.filter(d => d.lat != null), named = all.filter(d => d.lat == null && d.place);
  root.innerHTML = `<h1>Karte</h1><p class="sub">${pts.length} Entdeckungen mit Standort. Standort speicherst du im Formular mit 🎯.</p>
    ${pts.length ? '<div id="map"></div>' : '<p class="empty">Noch keine Orte mit Standort.</p>'}
    ${named.length ? `<section class="card"><h2>Orte ohne Koordinaten</h2>${named.map(d => `<p>${catOf(d.cat)[1]} <b>${esc(d.place)}</b> <span class="sub">${esc(fmtShort(parse(d.date)))}</span><br>${esc(d.text)}</p>`).join('')}</section>` : ''}`;
  if (!pts.length) return;
  try { await loadLeaflet(); } catch { $('#map').innerHTML = '<p class="empty">Kartenkacheln konnten nicht geladen werden (offline?).</p>'; return; }
  const map = L.map('map');
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  const ms = pts.map(d => L.circleMarker([d.lat, d.lng], { radius: 9, color: '#b5543a', fillColor: '#b5543a', fillOpacity: .7 })
    .bindPopup(`<b>${esc(catOf(d.cat)[1])} ${esc(d.place || catOf(d.cat)[2])}</b><br>${esc(d.text)}<br><small>${esc(fmtShort(parse(d.date)))}</small>`).addTo(map));
  map.fitBounds(L.featureGroup(ms).getBounds().pad(.3), { maxZoom: 14 });
}

/* ---------- Mehr ---------- */
async function renderMore() {
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
  const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
  root.innerHTML = `<h1>Mehr</h1>
    <section class="card"><h2>🔒 Datenschutz</h2>
      <p>Alle Einträge und Fotos liegen ausschließlich in diesem Browser (IndexedDB). Es gibt kein Konto und keinen Server.</p>
      <p class="warn">Einzige Netzwerkzugriffe: Beim Öffnen der Karte werden Kartenkacheln von OpenStreetMap geladen (sichtbarer Kartenausschnitt wird übertragen).</p>
      <p class="sub">Dauerhafter Speicher: ${persisted ? 'ja ✓' : 'nicht garantiert'} ${est ? `· belegt ${(est.usage / 1048576).toFixed(1)} MB` : ''}</p>
      ${persisted ? '' : '<button class="btn" data-act="persist">Dauerhaften Speicher anfragen</button>'}</section>
    <section class="card"><h2>💾 Sicherung</h2>
      <p>Browserdaten können gelöscht werden (z. B. beim Zurücksetzen von Safari). Sichere regelmäßig eine Datei.</p>
      <div class="row"><button class="btn" data-act="export">Exportieren (JSON)</button>
      <label class="btn">Importieren<input type="file" accept="application/json" hidden data-act="import"></label></div></section>
    <section class="card"><h2>🗑️ Alles löschen</h2><button class="btn danger" data-act="wipe">Alle Daten löschen</button></section>`;
}
const blobToDataURL = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
async function exportAll() {
  const photos = await Promise.all((await DB.all('photos')).map(async p => ({ id: p.id, data: await blobToDataURL(p.blob) })));
  const data = { version: 1, exported: new Date().toISOString(), entries: [...entries.values()], photos };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `journal-${todayStr()}.json`; a.click();
}
async function importAll(file) {
  const data = JSON.parse(await file.text());
  if (!Array.isArray(data.entries)) throw new Error('Ungültige Datei');
  if (!confirm(`${data.entries.length} Einträge importieren? Gleiche Tage werden überschrieben.`)) return;
  for (const p of data.photos || []) await DB.put('photos', { id: p.id, blob: await (await fetch(p.data)).blob() });
  for (const e of data.entries) { await DB.put('entries', e); entries.set(e.date, e); }
  alert('Import abgeschlossen.'); renderMore();
}

/* ---------- Ereignisse ---------- */
document.addEventListener('click', async ev => {
  const nav = ev.target.closest('#tabs button'); if (nav) return go(nav.dataset.view);
  const t = ev.target.closest('[data-act]'); if (!t || t.tagName === 'INPUT') return;
  const act = t.dataset.act, v = t.dataset.v, i = +(t.closest('.disc')?.dataset.i ?? -1);
  const redraw = () => { const y = scrollY; renderToday(); scrollTo(0, y); scheduleSave(); };
  switch (act) {
    case 'prev': return shift(-1);
    case 'next': return shift(1);
    case 'pick': { const p = $('#pick'); return p.showPicker ? p.showPicker() : p.click(); }
    case 'sportYes': cur.sport = cur.sport?.done ? null : { done: true, feel: cur.sport?.feel ?? null }; return redraw();
    case 'sportNo': cur.sport = cur.sport && !cur.sport.done ? null : { done: false, feel: null }; return redraw();
    case 'feel': cur.sport.feel = cur.sport.feel === +v ? null : +v; return redraw();
    case 'addDisc': cur.discoveries.push({ cat: 'sonst', text: '', place: '', lat: null, lng: null, photo: null }); redraw(); return;
    case 'rmDisc': { const d = cur.discoveries[i]; if ((d.text || d.photo) && !confirm('Entdeckung löschen?')) return; await dropPhoto(d.photo); cur.discoveries.splice(i, 1); return redraw(); }
    case 'geo': {
      if (!navigator.geolocation) return alert('Standort wird nicht unterstützt.');
      return navigator.geolocation.getCurrentPosition(p => { cur.discoveries[i].lat = p.coords.latitude; cur.discoveries[i].lng = p.coords.longitude; redraw(); }, () => alert('Standort nicht verfügbar. Bitte Zugriff erlauben.'), { timeout: 10000 });
    }
    case 'clearGeo': cur.discoveries[i].lat = cur.discoveries[i].lng = null; return redraw();
    case 'rmdPhoto': await dropPhoto(cur.discoveries[i].photo); cur.discoveries[i].photo = null; return redraw();
    case 'rmhPhoto': await dropPhoto(cur.highlight.photo); cur.highlight.photo = null; return redraw();
    case 'edit': await flush(); curDate = t.dataset.date; return go('today');
    case 'heatMode': heatMode = v; return renderStats();
    case 'heatShift': heatYear += +v; return renderStats();
    case 'revMode': revMode = v; return renderStats();
    case 'revShift': revCursor = revMode === 'month' ? new Date(revCursor.getFullYear(), revCursor.getMonth() + +v, 1) : new Date(revCursor.getFullYear() + +v, revCursor.getMonth(), 1); return renderStats();
    case 'export': return exportAll();
    case 'persist': await navigator.storage.persist(); return renderMore();
    case 'wipe':
      if (!confirm('Wirklich ALLE Einträge und Fotos löschen? Das kann nicht rückgängig gemacht werden.')) return;
      await DB.clear('entries'); await DB.clear('photos'); entries.clear(); urlCache.clear(); return renderMore();
  }
});
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'q') { query = t.value; return drawList(); }
  const f = t.dataset.f; if (!f) return;
  if (f === 'hl') cur.highlight.text = t.value;
  else { const d = cur.discoveries[+t.closest('.disc').dataset.i]; d[f] = t.value; }
  scheduleSave();
});
document.addEventListener('change', async ev => {
  const t = ev.target;
  if (t.id === 'pick') { if (t.value) { await flush(); curDate = t.value; loadCur(); renderToday(); } return; }
  if (t.dataset.f === 'cat') return; // bereits über input erfasst
  if (t.type !== 'file' || !t.files[0]) return;
  const act = t.dataset.act, file = t.files[0]; t.value = '';
  try {
    if (act === 'import') return await importAll(file);
    const id = await storePhoto(file);
    if (act === 'hPhoto') cur.highlight.photo = id;
    else cur.discoveries[+t.closest('.disc').dataset.i].photo = id;
    const y = scrollY; renderToday(); scrollTo(0, y); scheduleSave();
  } catch (e) { alert('Fehler: ' + (e.message || 'Datei konnte nicht verarbeitet werden.')); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
addEventListener('pagehide', () => flush());

/* ---------- Start ---------- */
(async () => {
  await DB.open();
  (await DB.all('entries')).forEach(e => entries.set(e.date, e));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.storage?.persist?.();
  go('today');
})();

/* Il mio Calendario — app offline, tutti i dati restano sul dispositivo (IndexedDB). */
'use strict';

// ---------- Costanti ----------
const CATS = {
  personale: { label: 'Personale', color: 'var(--c-personale)', icon: '🙂' },
  salute:    { label: 'Salute / Dottore', color: 'var(--c-salute)', icon: '🩺' },
  business:  { label: 'Lavoro', color: 'var(--c-business)', icon: '💼' },
  altro:     { label: 'Altro', color: 'var(--c-altro)', icon: '📌' },
};
const RCATS = {
  mediche:  { label: 'Spese mediche e farmaci', icon: '💊', detr: true },
  business: { label: 'Lavoro', icon: '💼' },
  altre_detr: { label: 'Altre spese detraibili', icon: '📑', detr: true },
  altro:    { label: 'Altro', icon: '🧾' },
};
const REMINDERS = [
  [-1, 'Nessun avviso'], [0, 'All\'ora esatta'], [10, '10 minuti prima'], [30, '30 minuti prima'],
  [60, '1 ora prima'], [120, '2 ore prima'], [1440, '1 giorno prima'], [2880, '2 giorni prima'], [10080, '1 settimana prima'],
];
const FRANCHIGIA = 129.11; // franchigia spese sanitarie (Italia)
const MONTHS = ['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];

// ---------- Database ----------
let db;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('mio-calendario', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const s of ['events', 'notes', 'receipts', 'settings']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function tx(store, mode = 'readonly') { return db.transaction(store, mode).objectStore(store); }
function all(store) { return new Promise((res, rej) => { const r = tx(store).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function put(store, obj) { return new Promise((res, rej) => { const r = tx(store, 'readwrite').put(obj); r.onsuccess = () => res(obj); r.onerror = () => rej(r.error); }); }
function del(store, id) { return new Promise((res, rej) => { const r = tx(store, 'readwrite').delete(id); r.onsuccess = () => res(); r.onerror = () => rej(r.error); }); }
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

let S = { events: [], notes: [], receipts: [] };
async function load() {
  [S.events, S.notes, S.receipts] = await Promise.all([all('events'), all('notes'), all('receipts')]);
}

// ---------- Utilità date ----------
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayStr = () => ymd(new Date());
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
function niceDate(s, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  return parseYmd(s).toLocaleDateString('it-IT', opts);
}
function relDay(s) {
  const t = todayStr();
  if (s === t) return 'Oggi';
  if (s === addDays(t, 1)) return 'Domani';
  if (s === addDays(t, -1)) return 'Ieri';
  return niceDate(s);
}
function daysUntil(s) { return Math.round((parseYmd(s) - parseYmd(todayStr())) / 86400000); }
const euro = n => (n || 0).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sortEv = (a, b) => (a.date + (a.time || '99')).localeCompare(b.date + (b.time || '99'));
const $ = id => document.getElementById(id);

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2600);
}

// ---------- Rendering ----------
let view = 'oggi';
let calMonth = new Date(); calMonth.setDate(1);
let selDay = todayStr();
let year = new Date().getFullYear();

function eventItem(e) {
  const cat = CATS[e.cat] || CATS.altro;
  const late = e.type === 'scadenza' && !e.done && e.date < todayStr();
  const isDl = e.type === 'scadenza';
  const when = (isDl ? '' : relDay(e.date)) + (e.time ? (isDl ? '' : ' · ') + e.time : '');
  let sub = '';
  if (isDl) {
    const d = daysUntil(e.date);
    sub = e.done ? 'Fatto ✓' : d < 0 ? `Scaduta da ${-d} ${-d === 1 ? 'giorno' : 'giorni'}` : d === 0 ? 'Scade oggi' : d === 1 ? 'Scade domani' : `Scade tra ${d} giorni · ${niceDate(e.date)}`;
  } else sub = when;
  return `<div class="item ${e.done ? 'done' : ''} ${late ? 'late' : ''}" data-ev="${e.id}">
    <span class="bar" style="background:${cat.color}"></span>
    ${isDl ? `<button class="check ${e.done ? 'on' : ''}" data-toggle="${e.id}" aria-label="Segna come fatto">${e.done ? '✓' : ''}</button>` : ''}
    <div class="main">
      <div class="title">${cat.icon} ${esc(e.title)}</div>
      <div class="sub">${isDl ? `<span class="pill ${late ? 'red' : ''}">Scadenza</span>` : ''}${esc(sub)}${e.remind >= 0 ? ' · 🔔' : ''}${e.files?.length ? ' · 📎 ' + e.files.length : ''}</div>
    </div>
  </div>`;
}
const listOr = (arr, fn, empty) => arr.length ? arr.map(fn).join('') : `<div class="empty">${empty}</div>`;

function renderOggi() {
  const t = todayStr();
  const today = S.events.filter(e => e.date === t && e.type !== 'scadenza').sort(sortEv);
  const dls = S.events.filter(e => e.type === 'scadenza' && (!e.done || e.date >= t) && e.date <= addDays(t, 60)).sort(sortEv);
  const week = S.events.filter(e => e.type !== 'scadenza' && e.date > t && e.date <= addDays(t, 7)).sort(sortEv);
  $('todayList').innerHTML = listOr(today, eventItem, 'Niente in programma oggi. Tocca + per aggiungere.');
  $('deadlineList').innerHTML = listOr(dls, eventItem, 'Nessuna scadenza nei prossimi 60 giorni. 🎉');
  $('weekList').innerHTML = listOr(week, eventItem, 'Settimana libera.');
  const h = new Date().getHours();
  $('hello').textContent = h < 13 ? 'Buongiorno! ☀️' : h < 18 ? 'Buon pomeriggio! 👋' : 'Buonasera! 🌙';
  $('todayLabel').textContent = new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  $('notifBanner').classList.toggle('hidden', !('Notification' in window) || Notification.permission === 'granted');
}

function renderCal() {
  const y = calMonth.getFullYear(), m = calMonth.getMonth();
  $('monthTitle').textContent = `${MONTHS[m]} ${y}`;
  const first = new Date(y, m, 1);
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  const byDay = {};
  for (const e of S.events) (byDay[e.date] ||= []).push(e);
  let html = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const s = ymd(d);
    const evs = (byDay[s] || []).slice(0, 4);
    html += `<button class="day ${d.getMonth() !== m ? 'other' : ''} ${s === todayStr() ? 'today' : ''} ${s === selDay ? 'sel' : ''}" data-day="${s}">
      <span class="n">${d.getDate()}</span>
      <span class="dots">${evs.map(e => `<i style="background:${(CATS[e.cat] || CATS.altro).color}"></i>`).join('')}</span></button>`;
    if (i === 34 && d.getMonth() !== m) break;
  }
  $('monthGrid').innerHTML = html;
  $('dayTitle').textContent = niceDate(selDay, { weekday: 'long', day: 'numeric', month: 'long' });
  const evs = (byDay[selDay] || []).sort(sortEv);
  $('dayList').innerHTML = listOr(evs, eventItem, 'Niente in questo giorno.');
}

function yearTotals(y) {
  const rs = S.receipts.filter(r => r.date.startsWith(String(y)));
  const tot = {}; for (const k in RCATS) tot[k] = 0;
  for (const r of rs) tot[r.cat] = (tot[r.cat] || 0) + (Number(r.amount) || 0);
  const med = tot.mediche;
  const detrMed = Math.max(0, med - FRANCHIGIA) * 0.19;
  const detrAltre = tot.altre_detr * 0.19;
  return { rs, tot, detrMed, detrAltre, all: rs.reduce((a, r) => a + (Number(r.amount) || 0), 0) };
}

function renderScontrini() {
  const years = new Set([new Date().getFullYear(), ...S.receipts.map(r => Number(r.date.slice(0, 4)))]);
  $('yearSel').innerHTML = [...years].sort((a, b) => b - a).map(y => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('');
  const T = yearTotals(year);
  $('summary').innerHTML = `
    <div class="stat big"><div class="k">Possibile rimborso dalle detrazioni ${year} (stima)</div>
      <div class="v">${euro(T.detrMed + T.detrAltre)}</div>
      <div class="note">19% delle spese detraibili, per le mediche oltre la franchigia di ${euro(FRANCHIGIA)}. Da verificare col commercialista.</div></div>
    ${Object.entries(RCATS).map(([k, c]) => `<div class="stat"><div class="k">${c.icon} ${c.label}</div><div class="v">${euro(T.tot[k])}</div></div>`).join('')}`;
  const rs = T.rs.sort((a, b) => b.date.localeCompare(a.date));
  $('receiptList').innerHTML = listOr(rs, r => `<div class="item" data-rc="${r.id}">
      ${r.blob && r.mime?.startsWith('image/') ? `<img class="thumb" data-thumb="${r.id}" alt="">` : `<span class="thumb" style="display:grid;place-items:center;font-size:22px">${r.blob ? '📄' : (RCATS[r.cat] || RCATS.altro).icon}</span>`}
      <div class="main"><div class="title">${esc(r.desc || (RCATS[r.cat] || RCATS.altro).label)}</div>
      <div class="sub">${niceDate(r.date, { day: 'numeric', month: 'short', year: 'numeric' })} · ${(RCATS[r.cat] || RCATS.altro).label}</div></div>
      <div class="right">${euro(Number(r.amount))}</div></div>`, 'Nessuno scontrino per quest\'anno. Tocca + e scegli "Scontrino".');
  // miniature
  for (const img of document.querySelectorAll('[data-thumb]')) {
    const r = S.receipts.find(x => x.id === img.dataset.thumb);
    if (r?.blob) { const u = URL.createObjectURL(r.blob); img.src = u; img.onload = () => URL.revokeObjectURL(u); }
  }
}

function renderNote() {
  const ns = [...S.notes].sort((a, b) => (b.pinned - a.pinned) || b.updated - a.updated);
  $('noteList').innerHTML = listOr(ns, n => {
    const [first, ...rest] = (n.text || '').split('\n');
    return `<div class="item" data-note="${n.id}"><span class="bar" style="background:var(--c-altro)"></span><div class="main">
      <div class="title">${n.pinned ? '📌 ' : ''}${esc(first || 'Nota')}</div>
      <div class="sub">${esc(rest.join(' ').slice(0, 90)) || new Date(n.updated).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' })}</div></div></div>`;
  }, 'Nessuna nota. Tocca + per scriverne una.');
}

function render() {
  for (const v of ['oggi', 'calendario', 'scontrini', 'note']) $('view-' + v).classList.toggle('hidden', v !== view);
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  if (view === 'oggi') renderOggi();
  if (view === 'calendario') renderCal();
  if (view === 'scontrini') renderScontrini();
  if (view === 'note') renderNote();
}

// ---------- Finestre (sheet) ----------
function openSheet(html) { $('sheet').innerHTML = html; $('sheetBg').classList.remove('hidden'); }
function closeSheet() { $('sheetBg').classList.add('hidden'); $('sheet').innerHTML = ''; }

function chooseNew() {
  openSheet(`<h3>Cosa vuoi aggiungere?</h3>
    <div class="choice">
      <button data-new="evento"><span>📅</span>Evento</button>
      <button data-new="scadenza"><span>⏰</span>Scadenza</button>
      <button data-new="scontrino"><span>🧾</span>Scontrino / Fattura</button>
      <button data-new="nota"><span>📝</span>Nota</button>
    </div>
    <div class="actions"><button class="btn ghost" data-close>Annulla</button></div>`);
}

function segHtml(name, items, cur) {
  return `<div class="seg" data-seg="${name}">${items.map(([k, l]) => `<button type="button" data-v="${k}" class="${k === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}
function segVal(name) { return $('sheet').querySelector(`[data-seg="${name}"] .on`)?.dataset.v; }

function editEvent(e) {
  const isNew = !e.id;
  e = { id: uid(), title: '', type: 'evento', date: view === 'calendario' ? selDay : todayStr(), time: '', cat: 'personale', notes: '', remind: 30, done: false, ...e };
  if (isNew && e.type === 'scadenza') e.remind = 1440;
  openSheet(`<h3>${isNew ? (e.type === 'scadenza' ? 'Nuova scadenza' : 'Nuovo evento') : (e.type === 'scadenza' ? 'Modifica scadenza' : 'Modifica evento')}</h3>
    <div class="field"><label>Titolo</label><input id="f-title" value="${esc(e.title)}" placeholder="${e.type === 'scadenza' ? 'Es. Pagare F24, Rinnovo assicurazione' : 'Es. Visita dal dottore'}"></div>
    <div class="field"><label>Tipo</label>${segHtml('type', [['evento', '📅 Evento'], ['scadenza', '⏰ Scadenza']], e.type)}</div>
    <div class="field"><label>Categoria</label>${segHtml('cat', Object.entries(CATS).map(([k, c]) => [k, c.icon + ' ' + c.label]), e.cat)}</div>
    <div class="two">
      <div class="field"><label>Giorno</label><input id="f-date" type="date" value="${e.date}"></div>
      <div class="field"><label>Ora (facoltativa)</label><input id="f-time" type="time" value="${e.time}"></div>
    </div>
    <div class="field"><label>Avviso con suoneria</label><select id="f-remind">${REMINDERS.map(([v, l]) => `<option value="${v}" ${v === e.remind ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="hint">Senza ora, l'avviso arriva alle 9:00.</div></div>
    <div class="field"><label>Note</label><textarea id="f-notes" placeholder="Indirizzo, cosa portare, numeri utili…">${esc(e.notes)}</textarea></div>
    <div class="field"><label>Foto e documenti (biglietti, prenotazioni, screenshot…)</label>
      <div class="files" id="f-files"></div>
      <div class="row-btns" style="margin:8px 0 0">
        <label class="btn small">📷 Foto<input type="file" accept="image/*" capture="environment" id="f-fcam" class="hidden"></label>
        <label class="btn small ghost">📎 Aggiungi file<input type="file" accept="image/*,application/pdf" multiple id="f-fadd" class="hidden"></label>
      </div></div>
    <div class="actions">
      <button class="btn" id="f-save">Salva</button>
      ${!isNew ? `<button class="btn ghost" id="f-ics">📲 Metti nel calendario del telefono</button><button class="btn danger" id="f-del">Elimina</button>` : ''}
      <button class="btn ghost" data-close>Annulla</button>
    </div>`);
  if (isNew) $('f-title').focus();
  let files = [...(e.files || [])];
  const drawFiles = () => {
    $('f-files').innerHTML = files.map((f, i) => `<div class="file">
      ${f.mime?.startsWith('image/') ? `<img data-fview="${i}" alt="">` : `<button type="button" class="doc" data-fview="${i}">📄<small>${esc(f.name || 'file')}</small></button>`}
      <button type="button" class="x" data-frm="${i}" aria-label="Rimuovi">×</button></div>`).join('');
    $('f-files').querySelectorAll('img[data-fview]').forEach(img => { const u = URL.createObjectURL(files[img.dataset.fview].blob); img.src = u; });
    $('f-files').querySelectorAll('[data-fview]').forEach(el => el.onclick = () => viewFile(files[el.dataset.fview]));
    $('f-files').querySelectorAll('[data-frm]').forEach(el => el.onclick = () => { if (confirm('Togliere questo allegato?')) { files.splice(Number(el.dataset.frm), 1); drawFiles(); } });
  };
  drawFiles();
  const addFiles = async ev => {
    for (const f of ev.target.files) { const blob = await compressImage(f); files.push({ id: uid(), name: f.name, mime: blob.type || f.type, blob }); }
    ev.target.value = ''; drawFiles();
  };
  $('f-fcam').onchange = addFiles; $('f-fadd').onchange = addFiles;
  $('f-save').onclick = async () => {
    const title = $('f-title').value.trim();
    if (!title) { toast('Scrivi un titolo'); return; }
    const n = { ...e, title, type: segVal('type'), cat: segVal('cat'), date: $('f-date').value || todayStr(), time: $('f-time').value, remind: Number($('f-remind').value), notes: $('f-notes').value, files };
    if (n.date !== e.date || n.time !== e.time || n.remind !== e.remind) n.notified = false;
    await put('events', n); await load(); closeSheet(); render(); toast('Salvato ✓');
    askNotifOnce();
  };
  if (!isNew) {
    $('f-del').onclick = async () => { if (confirm('Eliminare?')) { await del('events', e.id); await load(); closeSheet(); render(); toast('Eliminato'); } };
    $('f-ics').onclick = () => shareICS([e], `${e.title}.ics`);
  }
}

function editNote(n) {
  const isNew = !n;
  n = n || { id: uid(), text: '', pinned: false, updated: Date.now() };
  openSheet(`<h3>${isNew ? 'Nuova nota' : 'Nota'}</h3>
    <div class="field"><textarea id="f-text" style="min-height:220px" placeholder="La prima riga è il titolo…">${esc(n.text)}</textarea></div>
    <label style="display:flex;gap:8px;align-items:center;font-size:14px"><input type="checkbox" id="f-pin" ${n.pinned ? 'checked' : ''}> Fissa in alto 📌</label>
    <div class="actions"><button class="btn" id="f-save">Salva</button>
      ${!isNew ? '<button class="btn danger" id="f-del">Elimina</button>' : ''}<button class="btn ghost" data-close>Annulla</button></div>`);
  $('f-text').focus();
  $('f-save').onclick = async () => {
    if (!$('f-text').value.trim()) { toast('La nota è vuota'); return; }
    await put('notes', { ...n, text: $('f-text').value, pinned: $('f-pin').checked, updated: Date.now() });
    await load(); closeSheet(); view = 'note'; render(); toast('Salvato ✓');
  };
  if (!isNew) $('f-del').onclick = async () => { if (confirm('Eliminare la nota?')) { await del('notes', n.id); await load(); closeSheet(); render(); } };
}

async function compressImage(file) {
  if (!file.type.startsWith('image/') || file.size < 600000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', 0.85));
  } catch { return file; }
}

function editReceipt(r) {
  const isNew = !r;
  r = r || { id: uid(), date: todayStr(), amount: '', cat: 'mediche', desc: '', blob: null, mime: '' };
  let blob = r.blob, mime = r.mime;
  openSheet(`<h3>${isNew ? 'Nuovo scontrino o fattura' : 'Scontrino'}</h3>
    <div class="field" id="photoBox">
      <img id="f-prev" class="preview ${blob && mime.startsWith('image/') ? '' : 'hidden'}" alt="">
      <div id="f-pdf" class="empty ${blob && !mime.startsWith('image/') ? '' : 'hidden'}">📄 File allegato</div>
      <div class="row-btns">
        <label class="btn">📷 Scatta foto<input type="file" accept="image/*" capture="environment" id="f-cam" class="hidden"></label>
        <label class="btn ghost">📁 Scegli file<input type="file" accept="image/*,application/pdf" id="f-file" class="hidden"></label>
      </div>
    </div>
    <div class="two">
      <div class="field"><label>Importo €</label><input id="f-amount" type="number" inputmode="decimal" step="0.01" min="0" value="${r.amount}" placeholder="0,00"></div>
      <div class="field"><label>Data</label><input id="f-date" type="date" value="${r.date}"></div>
    </div>
    <div class="field"><label>Tipo di spesa</label>${segHtml('rcat', Object.entries(RCATS).map(([k, c]) => [k, c.icon + ' ' + c.label]), r.cat)}</div>
    <div class="field"><label>Descrizione</label><input id="f-desc" value="${esc(r.desc)}" placeholder="Es. Farmacia, visita oculistica, materiale ufficio"></div>
    <div class="hint">💡 Per detrarre le spese mediche (tranne farmaci) devi aver pagato con carta o bonifico.</div>
    <div class="actions"><button class="btn" id="f-save">Salva</button>
      ${!isNew && blob ? '<button class="btn ghost" id="f-dl">⬇️ Scarica file</button>' : ''}
      ${!isNew ? '<button class="btn danger" id="f-del">Elimina</button>' : ''}<button class="btn ghost" data-close>Annulla</button></div>`);
  const show = () => {
    const isImg = blob && mime.startsWith('image/');
    $('f-prev').classList.toggle('hidden', !isImg); $('f-pdf').classList.toggle('hidden', !blob || isImg);
    if (isImg) $('f-prev').src = URL.createObjectURL(blob);
  };
  show();
  const onFile = async ev => { const f = ev.target.files[0]; if (!f) return; blob = await compressImage(f); mime = blob.type || f.type; show(); };
  $('f-cam').onchange = onFile; $('f-file').onchange = onFile;
  $('f-save').onclick = async () => {
    const amount = parseFloat(String($('f-amount').value).replace(',', '.'));
    if (!(amount >= 0)) { toast('Scrivi l\'importo'); return; }
    await put('receipts', { ...r, amount, date: $('f-date').value || todayStr(), cat: segVal('rcat'), desc: $('f-desc').value.trim(), blob, mime });
    year = Number(($('f-date').value || todayStr()).slice(0, 4));
    await load(); closeSheet(); view = 'scontrini'; render(); toast('Salvato ✓');
  };
  if (!isNew) {
    $('f-del').onclick = async () => { if (confirm('Eliminare lo scontrino?')) { await del('receipts', r.id); await load(); closeSheet(); render(); } };
    if ($('f-dl')) $('f-dl').onclick = () => download(blob, receiptName(r));
  }
}

function viewFile(f) {
  if (!f?.blob) return;
  if (!f.mime?.startsWith('image/')) return download(f.blob, f.name || 'documento.pdf');
  const v = document.createElement('div'); v.className = 'viewer';
  const u = URL.createObjectURL(f.blob);
  v.innerHTML = `<img src="${u}" alt=""><div class="vbar"><button class="btn" data-vdl>⬇️ Scarica</button><button class="btn ghost" data-vx>Chiudi</button></div>`;
  const close = () => { URL.revokeObjectURL(u); v.remove(); };
  v.querySelector('[data-vx]').onclick = close;
  v.querySelector('[data-vdl]').onclick = () => download(f.blob, f.name || 'foto.jpg');
  v.onclick = ev => { if (ev.target === v) close(); };
  document.body.appendChild(v);
}

// ---------- File: download, ICS, ZIP, backup ----------
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const safe = s => String(s).replace(/[^\w\-àèéìòù ]+/gi, '').trim().replace(/\s+/g, '_').slice(0, 40);
function receiptName(r) {
  const ext = (r.mime || '').includes('pdf') ? 'pdf' : (r.mime || '').includes('png') ? 'png' : 'jpg';
  return `${r.date}_${safe((RCATS[r.cat] || RCATS.altro).label)}_${Number(r.amount).toFixed(2).replace('.', ',')}EUR${r.desc ? '_' + safe(r.desc) : ''}.${ext}`;
}

function icsEsc(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, m => '\\' + m); }
function buildICS(events) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//IlMioCalendario//IT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  for (const e of events) {
    const d = e.date.replace(/-/g, '');
    L.push('BEGIN:VEVENT', `UID:${e.id}@ilmiocalendario`, `DTSTAMP:${stamp}`);
    if (e.time) {
      const t = e.time.replace(':', '') + '00';
      const end = new Date(parseYmd(e.date).getTime()); const [h, m] = e.time.split(':').map(Number); end.setHours(h + 1, m);
      L.push(`DTSTART:${d}T${t}`, `DTEND:${ymd(end).replace(/-/g, '')}T${pad(end.getHours())}${pad(end.getMinutes())}00`);
    } else L.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${addDays(e.date, 1).replace(/-/g, '')}`);
    L.push(`SUMMARY:${icsEsc((e.type === 'scadenza' ? '⏰ ' : '') + e.title)}`);
    if (e.notes) L.push(`DESCRIPTION:${icsEsc(e.notes)}`);
    L.push(`CATEGORIES:${icsEsc((CATS[e.cat] || CATS.altro).label)}`);
    if (e.remind >= 0) {
      const off = e.time ? -e.remind : 540 - e.remind; // senza ora: avviso alle 9:00
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(e.title)}`, off >= 0 ? `TRIGGER:PT${off}M` : `TRIGGER:-PT${-off}M`, 'END:VALARM');
    }
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return new Blob([L.join('\r\n')], { type: 'text/calendar' });
}
async function shareICS(events, name) {
  const blob = buildICS(events);
  const file = new File([blob], safe(name.replace(/\.ics$/, '')) + '.ics', { type: 'text/calendar' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (err) { if (err.name === 'AbortError') return; }
  }
  download(blob, file.name); toast('File scaricato: aprilo per aggiungerlo al calendario');
}

// ZIP minimale (senza compressione), nessuna libreria esterna
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
async function makeZip(files) {
  const enc = new TextEncoder(); const parts = []; const central = []; let offset = 0;
  const now = new Date();
  const dosT = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosD = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const data = f.data instanceof Blob ? new Uint8Array(await f.data.arrayBuffer()) : enc.encode(f.data);
    const name = enc.encode(f.name); const crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dosT, true); h.setUint16(12, dosD, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(h.buffer, name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, dosT, true); c.setUint16(14, dosD, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(c.buffer, name);
    offset += 30 + name.length + data.length;
  }
  const csize = central.reduce((a, b) => a + (b.byteLength ?? b.length), 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, csize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, e.buffer], { type: 'application/zip' });
}

function summaryHTML(y) {
  const T = yearTotals(y);
  const rows = T.rs.sort((a, b) => a.date.localeCompare(b.date)).map(r => `<tr><td>${niceDate(r.date, { day: '2-digit', month: '2-digit', year: 'numeric' })}</td><td>${esc((RCATS[r.cat] || RCATS.altro).label)}</td><td>${esc(r.desc)}</td><td style="text-align:right">${euro(Number(r.amount))}</td><td>${r.blob ? esc(receiptName(r)) : '—'}</td></tr>`).join('');
  return `<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><title>Riepilogo spese ${y}</title>
  <style>body{font-family:system-ui,Arial,sans-serif;margin:32px;color:#1c1f2e}h1{margin:0 0 4px}table{border-collapse:collapse;width:100%;margin-top:16px;font-size:13px}td,th{border-bottom:1px solid #ddd;padding:6px 8px;text-align:left}.box{display:flex;gap:12px;flex-wrap:wrap;margin-top:16px}.b{border:1px solid #ddd;border-radius:10px;padding:10px 14px}.b b{display:block;font-size:20px}</style></head><body>
  <h1>Riepilogo spese ${y}</h1><div style="color:#666">Creato il ${new Date().toLocaleDateString('it-IT')} — stima indicativa, da verificare con il commercialista o il CAF.</div>
  <div class="box">${Object.entries(RCATS).map(([k, c]) => `<div class="b">${c.label}<b>${euro(T.tot[k])}</b></div>`).join('')}
  <div class="b">Detrazione stimata (19%)<b>${euro(T.detrMed + T.detrAltre)}</b></div></div>
  <p style="font-size:13px;color:#555">Spese mediche: 19% sulla parte oltre la franchigia di ${euro(FRANCHIGIA)}. Le spese mediche (tranne farmaci e dispositivi medici) sono detraibili solo se pagate con mezzi tracciabili.</p>
  <table><thead><tr><th>Data</th><th>Tipo</th><th>Descrizione</th><th style="text-align:right">Importo</th><th>File</th></tr></thead><tbody>${rows || '<tr><td colspan="5">Nessuna spesa</td></tr>'}</tbody></table></body></html>`;
}

async function exportYearZip() {
  const T = yearTotals(year);
  if (!T.rs.length) { toast('Nessuno scontrino in ' + year); return; }
  toast('Preparo il file…');
  const files = [];
  const used = new Set();
  for (const r of T.rs) if (r.blob) {
    let n = receiptName(r), i = 2; while (used.has(n)) n = n.replace(/(\.\w+)$/, `_${i++}$1`); used.add(n);
    files.push({ name: `${(RCATS[r.cat] || RCATS.altro).label.replace(/[^\w ]/g, '').trim()}/${n}`, data: r.blob });
  }
  const csv = ['Data;Tipo;Descrizione;Importo;File', ...T.rs.map(r => [r.date, (RCATS[r.cat] || RCATS.altro).label, (r.desc || '').replace(/;/g, ','), Number(r.amount).toFixed(2).replace('.', ','), r.blob ? receiptName(r) : ''].join(';'))].join('\r\n');
  files.push({ name: `riepilogo_${year}.csv`, data: '\uFEFF' + csv });
  files.push({ name: `riepilogo_${year}.html`, data: summaryHTML(year) });
  download(await makeZip(files), `Scontrini_e_fatture_${year}.zip`);
}

const b64 = blob => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
async function exportBackup() {
  toast('Preparo il backup…');
  const receipts = await Promise.all(S.receipts.map(async r => ({ ...r, blob: r.blob ? await b64(r.blob) : null })));
  const events = await Promise.all(S.events.map(async e => ({ ...e, files: await Promise.all((e.files || []).map(async f => ({ ...f, blob: await b64(f.blob) }))) })));
  const data = { app: 'il-mio-calendario', version: 1, created: new Date().toISOString(), events, notes: S.notes, receipts };
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `backup_calendario_${todayStr()}.json`);
  await put('settings', { id: 'lastBackup', value: Date.now() });
}
function normEvent(r) {
  if (!r || !r.title || !/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) return null;
  const type = r.type === 'scadenza' ? 'scadenza' : 'evento';
  return { id: r.id || uid(), title: String(r.title), type, date: r.date, time: /^\d{2}:\d{2}$/.test(r.time || '') ? r.time : '',
    cat: CATS[r.cat] ? r.cat : 'altro', notes: r.notes || '', remind: Number.isFinite(r.remind) ? r.remind : (type === 'scadenza' ? 1440 : 30),
    done: !!r.done, notified: !!r.notified, files: Array.isArray(r.files) ? r.files : [] };
}
async function importBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.events)) throw new Error('file non valido');
    let added = 0, skipped = 0;
    for (const raw of data.events) {
      const e = normEvent(raw);
      if (!e) { skipped++; continue; }
      if (!raw.id && S.events.some(x => x.title === e.title && x.date === e.date)) { skipped++; continue; } // già presente
      e.files = await Promise.all((e.files || []).map(async f => ({ ...f, blob: typeof f.blob === 'string' ? await (await fetch(f.blob)).blob() : f.blob })));
      await put('events', e); added++;
    }
    for (const n of data.notes || []) await put('notes', n);
    for (const r of data.receipts || []) {
      if (r.blob) r.blob = await (await fetch(r.blob)).blob();
      await put('receipts', r);
    }
    await load(); render(); closeSheet();
    toast(added ? `Importati ${added} ${added === 1 ? 'elemento' : 'elementi'} ✓${skipped ? ` (${skipped} già presenti)` : ''}` : 'Era già tutto nel calendario ✓');
  } catch (err) { toast('Impossibile leggere il file: ' + err.message); }
}

function openSettings() {
  openSheet(`<h3>Impostazioni e backup</h3>
    <p class="hint" style="font-size:14px">I tuoi dati restano solo su questo dispositivo, senza internet e senza abbonamenti. Fai un backup ogni tanto e conservalo (per esempio su una chiavetta o nel PC).</p>
    <div class="actions" style="flex-direction:column">
      <button class="btn full" id="s-backup">💾 Salva backup completo</button>
      <button class="btn ghost full" id="s-import">📥 Importa eventi o un backup</button>
      <button class="btn ghost full" id="s-ics">📲 Esporta tutti gli eventi nel calendario del telefono</button>
      <button class="btn ghost full" id="s-notif">🔔 Prova avviso con suoneria</button>
      <button class="btn ghost full" data-close>Chiudi</button>
    </div>`);
  $('s-backup').onclick = exportBackup;
  $('s-import').onclick = () => $('importFile').click();
  $('s-ics').onclick = () => { const evs = S.events.filter(e => e.date >= addDays(todayStr(), -1)); evs.length ? shareICS(evs, 'calendario.ics') : toast('Nessun evento futuro'); };
  $('s-notif').onclick = async () => { await askNotif(); fire({ title: 'Prova avviso', id: 'test', time: '', date: todayStr(), notes: 'Funziona! 🎉' }); };
}

// ---------- Avvisi con suoneria ----------
async function askNotif() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'default') await Notification.requestPermission();
  renderOggi();
  return Notification.permission === 'granted';
}
function askNotifOnce() { if ('Notification' in window && Notification.permission === 'default') askNotif(); }

let audioCtx;
function ring() {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const notes = [880, 1175, 1568, 1175, 1568];
    notes.forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(audioCtx.destination);
      const t = audioCtx.currentTime + i * 0.18;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
      o.start(t); o.stop(t + 0.18);
    });
  } catch { /* audio non disponibile */ }
}
async function fire(e) {
  ring();
  const body = `${relDay(e.date)}${e.time ? ' alle ' + e.time : ''}${e.notes ? '\n' + e.notes.slice(0, 120) : ''}`;
  const title = (e.type === 'scadenza' ? '⏰ ' : '📅 ') + e.title;
  if ('Notification' in window && Notification.permission === 'granted') {
    const opts = { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: e.id, vibrate: [300, 150, 300, 150, 300], requireInteraction: true };
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) reg.showNotification(title, opts); else new Notification(title, opts);
  } else toast(title + ' — ' + body);
}
function dueAt(e) {
  const d = parseYmd(e.date);
  if (e.time) { const [h, m] = e.time.split(':').map(Number); d.setHours(h, m); } else d.setHours(9, 0);
  return d.getTime() - e.remind * 60000;
}
async function checkReminders() {
  const now = Date.now();
  for (const e of S.events) {
    if (e.remind < 0 || e.notified || e.done) continue;
    const at = dueAt(e);
    if (now >= at && now - at < 12 * 3600000) { e.notified = true; await put('events', e); fire(e); }
    else if (now - at >= 12 * 3600000) { e.notified = true; await put('events', e); }
  }
}

// ---------- Eventi UI ----------
document.addEventListener('click', async ev => {
  const t = ev.target.closest('button, .item, [data-close]');
  if (!t) { if (ev.target === $('sheetBg')) closeSheet(); return; }
  if (t.dataset.close !== undefined) return closeSheet();
  if (t.dataset.view) { view = t.dataset.view; window.scrollTo(0, 0); return render(); }
  if (t.dataset.toggle) {
    ev.stopPropagation();
    const e = S.events.find(x => x.id === t.dataset.toggle); e.done = !e.done; await put('events', e); render();
    if (e.done) toast('Fatto! 👏'); return;
  }
  if (t.dataset.day) { selDay = t.dataset.day; return renderCal(); }
  if (t.dataset.new) {
    const k = t.dataset.new;
    if (k === 'evento' || k === 'scadenza') return editEvent({ type: k });
    if (k === 'nota') return editNote();
    if (k === 'scontrino') return editReceipt();
  }
  if (t.dataset.seg === undefined && t.parentElement?.dataset.seg) {
    t.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === t)); return;
  }
  if (t.dataset.ev) return editEvent(S.events.find(x => x.id === t.dataset.ev));
  if (t.dataset.note) return editNote(S.notes.find(x => x.id === t.dataset.note));
  if (t.dataset.rc) return editReceipt(S.receipts.find(x => x.id === t.dataset.rc));
});
$('sheetBg').addEventListener('click', e => { if (e.target === $('sheetBg')) closeSheet(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
$('fab').onclick = () => {
  if (view === 'note') return editNote();
  if (view === 'scontrini') return editReceipt();
  chooseNew();
};
$('prevMonth').onclick = () => { calMonth.setMonth(calMonth.getMonth() - 1); renderCal(); };
$('nextMonth').onclick = () => { calMonth.setMonth(calMonth.getMonth() + 1); renderCal(); };
$('yearSel').onchange = e => { year = Number(e.target.value); renderScontrini(); };
$('exportZip').onclick = exportYearZip;
$('printSummary').onclick = () => { const w = window.open('', '_blank'); if (!w) return download(new Blob([summaryHTML(year)], { type: 'text/html' }), `riepilogo_${year}.html`); w.document.write(summaryHTML(year)); w.document.close(); setTimeout(() => w.print(), 300); };
$('settingsBtn').onclick = openSettings;
$('enableNotif').onclick = askNotif;
$('importFile').onchange = e => { if (e.target.files[0]) importBackup(e.target.files[0]); e.target.value = ''; };
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); checkReminders(); } });

// ---------- Avvio ----------
(async () => {
  db = await openDB();
  await load();
  render();
  checkReminders();
  setInterval(checkReminders, 20000);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage?.persist) navigator.storage.persist();
})();

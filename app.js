'use strict';

/* =========================================================
   Утилиты
   ========================================================= */
const KEY = 'sila.v1';
const view = document.getElementById('view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const keyToDate = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const round2 = (n) => Math.round(n * 100) / 100;
const fmtNum = (n) => String(round2(n || 0)).replace('.', ',');
const parseNum = (s) => { const v = parseFloat(String(s).replace(',', '.')); return isFinite(v) ? v : 0; };
const DOW = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MON_S = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const fmtDate = (d) => { d = new Date(d); return `${d.getDate()} ${MON[d.getMonth()]}`; };
const fmtDateS = (d) => { d = new Date(d); return `${d.getDate()} ${MON_S[d.getMonth()]}`; };
function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
function daysAgo(iso) {
  const n = Math.round((keyToDate(dayKey()) - keyToDate(dayKey(new Date(iso)))) / 864e5);
  if (n <= 0) return 'сегодня';
  if (n === 1) return 'вчера';
  return `${n} ${plural(n, 'день', 'дня', 'дней')} назад`;
}
const minutesSince = (ts) => Math.max(0, Math.floor((Date.now() - ts) / 60000));

/* =========================================================
   Состояние
   ========================================================= */
function defaultState() {
  return {
    v: 1,
    profile: { bodyWeight: null, rest: 90 },
    customEx: {},
    program: { days: JSON.parse(JSON.stringify(DEFAULT_PROGRAM)), next: 0 },
    sessions: [],
    body: [],
    supps: { taking: { protein: true, bcaa: true, zinc: true, magnesium: true }, slot: {}, custom: [] },
    suppLog: {},
    active: null,
    lastBackup: null,
    hideInstall: false,
  };
}
function migrate(s) {
  const d = defaultState();
  for (const k in d) if (s[k] === undefined) s[k] = d[k];
  for (const k in d.profile) if (s.profile[k] === undefined) s.profile[k] = d.profile[k];
  for (const k in d.supps) if (s.supps[k] === undefined) s.supps[k] = d.supps[k];
  return s;
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.v) return migrate(s);
  } catch (e) { /* повреждённые данные — начнём заново */ }
  return defaultState();
}
let S = load();
function save() {
  // чистим журнал БАДов старше 60 дней
  const cut = dayKey(new Date(Date.now() - 60 * 864e5));
  for (const k in S.suppLog) if (k < cut) delete S.suppLog[k];
  localStorage.setItem(KEY, JSON.stringify(S));
}

const ui = { tab: 'today', suppTab: 'mine', moreTab: 'food', sheet: null, timer: null };

const EX = (id) => S.customEx[id] || EXERCISES[id] || { name: 'Упражнение', type: 'weight', inc: 2.5 };
const allExIds = () => [...Object.keys(EXERCISES), ...Object.keys(S.customEx)];
const allSupps = () => [...SUPPS, ...S.supps.custom];
const suppById = (id) => allSupps().find((s) => s.id === id);
const suppSlot = (s) => S.supps.slot[s.id] || s.slot;
const takenSupps = () => allSupps().filter((s) => S.supps.taking[s.id]);
const unitOf = (type) => (type === 'time' ? 'сек' : 'повт');

/* =========================================================
   История и рекорды
   ========================================================= */
function entriesFor(exId) {
  const out = [];
  for (const s of S.sessions) {
    const e = s.entries.find((x) => x.ex === exId);
    if (e && e.sets.length) out.push({ date: s.date, sets: e.sets, sid: s.id });
  }
  return out;
}
const e1rm = (w, r) => (!w || !r ? 0 : r === 1 ? w : w * (1 + r / 30));
function bestOf(type, sets) {
  if (type === 'weight') {
    let best = null;
    for (const s of sets) {
      const e = e1rm(s.w, s.r);
      if (!best || e > best.e || (e === best.e && s.w > best.w)) best = { e, w: s.w, r: s.r };
    }
    return best;
  }
  let r = 0;
  for (const s of sets) r = Math.max(r, s.r);
  return { e: r, r, w: 0 };
}
function fmtSet(type, s) {
  if (type === 'weight') return `${fmtNum(s.w)} кг × ${s.r}`;
  if (type === 'time') return `${s.r} сек`;
  return `${s.r} ${plural(s.r, 'раз', 'раза', 'раз')}`;
}
function fmtSetsCompact(type, sets) {
  if (type === 'weight') {
    const sameW = sets.every((s) => s.w === sets[0].w);
    if (sameW) return `${fmtNum(sets[0].w)} кг × ${sets.map((s) => s.r).join(', ')}`;
    return sets.map((s) => `${fmtNum(s.w)}×${s.r}`).join(', ');
  }
  return sets.map((s) => s.r).join(', ') + (type === 'time' ? ' сек' : '');
}
function suggest(item) {
  const ex = EX(item.ex);
  const hist = entriesFor(item.ex);
  const last = hist[hist.length - 1];
  if (!last) return { w: item.weight || 0, r: item.reps, text: ex.type === 'weight' ? 'Первый раз — подбери рабочий вес, чтобы последние повторы давались с усилием, но с чистой техникой.' : '', up: false, lastSets: null };
  const sets = last.sets;
  const allHit = sets.length >= item.sets && sets.every((s) => s.r >= item.reps);
  if (ex.type === 'weight') {
    const topW = Math.max(...sets.map((s) => s.w));
    if (allHit) return { w: round2(topW + ex.inc), r: item.reps, up: true, text: `В прошлый раз все повторы сделаны — сегодня можно ${fmtNum(topW + ex.inc)} кг`, lastSets: sets };
    return { w: topW, r: item.reps, up: false, text: 'Оставь вес прошлого раза и постарайся добрать повторы.', lastSets: sets };
  }
  const step = ex.type === 'time' ? 5 : 1;
  if (allHit) return { w: 0, r: item.reps + step, up: true, text: ex.type === 'time' ? 'В прошлый раз цель выполнена — попробуй на 5 секунд дольше' : 'В прошлый раз цель выполнена — попробуй на 1 повтор больше', lastSets: sets };
  return { w: 0, r: item.reps, up: false, text: '', lastSets: sets };
}

/* =========================================================
   Рендер
   ========================================================= */
function render() {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === ui.tab));
  const fn = { today: renderToday, workout: renderWorkout, progress: renderProgress, supps: renderSupps, more: renderMore }[ui.tab];
  view.innerHTML = fn();
}

function stars(n) {
  if (!n) return '';
  if (n === 1.5) return '<span class="stars" title="от слабых до хороших данных">★–★★</span>';
  return `<span class="stars">${'★'.repeat(n)}</span>`;
}

/* ---------- Сегодня ---------- */
function renderToday() {
  const now = new Date();
  const h = now.getHours();
  const hello = h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
  return `
    <header class="top"><div class="muted">${DOW[now.getDay()]}, ${now.getDate()} ${MON[now.getMonth()]}</div><h1>${hello}!</h1></header>
    ${installCard()}
    ${backupNag()}
    ${todayWorkoutCard()}
    ${todaySuppsCard()}
    ${proteinCard()}`;
}

function isStandalone() {
  return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}
function installCard() {
  if (isStandalone() || S.hideInstall) return '';
  return `<div class="card accent">
    <div class="label">Совет</div>
    <h2>Установи на экран «Домой»</h2>
    <p class="muted">Тогда приложение будет открываться одной иконкой, на весь экран и без интернета.</p>
    <div class="btn-row"><button class="btn" data-a="sheet" data-s="install">Как это сделать</button></div>
    <button class="btn ghost" data-a="hideInstall">Уже установлено</button>
  </div>`;
}
function backupNag() {
  if (S.sessions.length < 3) return '';
  const last = S.lastBackup ? new Date(S.lastBackup).getTime() : 0;
  if (Date.now() - last < 30 * 864e5) return '';
  return `<div class="card">
    <div class="row"><div class="grow"><b>Пора сохранить копию данных</b><div class="muted small">${S.lastBackup ? 'Последняя копия — ' + fmtDate(S.lastBackup) : 'Копии ещё не было'}. Займёт 10 секунд.</div></div></div>
    <button class="btn secondary" data-a="exportData">Сохранить копию</button>
  </div>`;
}
const repsLabel = (it) => (EX(it.ex).type === 'time' ? `${it.reps} сек` : it.reps);
function todayWorkoutCard() {
  if (S.active) {
    const done = S.active.entries.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);
    return `<div class="card">
      <div class="label">Тренировка идёт</div>
      <h2>${esc(S.active.dayName)}</h2>
      <div class="muted">${minutesSince(S.active.start)} мин · ${done} ${plural(done, 'подход', 'подхода', 'подходов')} сделано</div>
      <button class="btn" data-a="tab" data-tab="workout">Продолжить тренировку</button>
    </div>`;
  }
  const days = S.program.days;
  if (!days.length) {
    return `<div class="card"><h2>Программа пуста</h2><p class="muted">Добавь тренировочный день в разделе «Тренировка».</p><button class="btn" data-a="tab" data-tab="workout">Открыть</button></div>`;
  }
  const d = days[S.program.next % days.length];
  const last = S.sessions[S.sessions.length - 1];
  return `<div class="card">
    <div class="label">Следующая тренировка</div>
    <h2>${esc(d.name)}</h2>
    <ul class="plain">${d.items.map((it) => `<li><span>${esc(EX(it.ex).name)}</span><span class="muted">${it.sets}&nbsp;×&nbsp;${repsLabel(it)}</span></li>`).join('')}</ul>
    <button class="btn" data-a="start" data-day="${esc(d.id)}">Начать тренировку</button>
    ${days.length > 1 ? '<button class="btn ghost" data-a="sheet" data-s="pickDay">Выбрать другой день</button>' : ''}
    ${last ? `<div class="muted small center mt">Последняя тренировка: ${daysAgo(last.date)} · ${esc(last.dayName)}</div>` : ''}
  </div>`;
}
function conflictsBySlot(list) {
  const notes = [];
  for (const slot of SLOTS) {
    const ids = list.filter((s) => suppSlot(s) === slot.id).map((s) => s.id);
    for (const [a, b, text] of CONFLICTS) {
      if (ids.includes(a) && ids.includes(b)) notes.push(`<b>${slot.icon} ${slot.name}: ${esc(suppById(a).name)} + ${esc(suppById(b).name)}</b>${text}`);
    }
  }
  const all = list.map((s) => s.id);
  for (const [a, b, text] of DOUBLES) {
    if (all.includes(a) && all.includes(b)) notes.push(`<b>${esc(suppById(a).name)} + ${esc(suppById(b).name)}</b>${text}`);
  }
  return notes;
}
function todaySuppsCard() {
  const list = takenSupps();
  if (!list.length) {
    return `<div class="card"><div class="label">БАДы</div><h2>Что ты принимаешь?</h2><p class="muted">Отметь свои добавки в справочнике — здесь появится расписание на каждый день.</p><button class="btn secondary" data-a="goSupps" data-v="all">Открыть справочник</button></div>`;
  }
  const log = S.suppLog[dayKey()] || {};
  const doneN = list.filter((s) => log[s.id]).length;
  let html = `<div class="card">
    <div class="row"><div class="grow"><div class="label">БАДы на сегодня</div></div><span class="pill ${doneN === list.length ? 'ok' : ''}">${doneN} из ${list.length}</span></div>`;
  for (const slot of SLOTS) {
    const items = list.filter((s) => suppSlot(s) === slot.id);
    if (!items.length) continue;
    html += `<div class="slot-title">${slot.icon} ${slot.name}${slot.hint ? ` <span class="muted small">· ${slot.hint}</span>` : ''}</div>`;
    for (const s of items) {
      const on = !!log[s.id];
      html += `<button class="chk-row ${on ? 'on' : ''}" data-a="suppCheck" data-id="${esc(s.id)}" aria-pressed="${on}">
        <span class="box">${on ? '✓' : ''}</span>
        <span class="grow"><b>${esc(s.name)}</b><span class="muted small block">${esc(s.d || '')}</span></span>
      </button>`;
    }
  }
  const notes = conflictsBySlot(list);
  if (notes.length) html += notes.map((n) => `<div class="note">${n}</div>`).join('');
  return html + '</div>';
}
function proteinCard() {
  const bw = S.profile.bodyWeight;
  if (!bw) {
    return `<div class="card"><div class="label">Питание</div><h2>Сколько белка нужно в день?</h2><p class="muted">Укажи свой вес — посчитаю норму.</p><button class="btn secondary" data-a="sheet" data-s="weight">Указать вес</button></div>`;
  }
  const target = Math.round(bw * 1.6 / 5) * 5;
  const meals = Math.max(3, Math.round(target / 35));
  return `<div class="card"><div class="label">Белок на сегодня</div>
    <div class="row"><div class="big-num">~${target} г</div></div>
    <p class="muted">Это ${meals} ${plural(meals, 'приём', 'приёма', 'приёмов')} пищи по 30–40 г белка. Источники белка — в разделе «Ещё → Питание».</p></div>`;
}

/* ---------- Тренировка ---------- */
function renderWorkout() {
  return S.active ? renderSession() : renderProgram();
}

function renderProgram() {
  const days = S.program.days;
  const next = days.length ? days[S.program.next % days.length] : null;
  let html = `<header class="top"><h1>Тренировка</h1></header>`;
  if (next) html += `<button class="btn" data-a="start" data-day="${esc(next.id)}">Начать: ${esc(next.name)}</button>`;
  html += `<div class="section-title">Программа</div>
    <p class="muted small" style="margin:0 4px">Дни идут по очереди. Нажми на упражнение, чтобы поменять подходы, повторы или вес.</p>`;
  days.forEach((d, idx) => {
    const isNext = next && d.id === next.id;
    html += `<div class="card day-card">
      <div class="row"><h2>${esc(d.name)}</h2>${isNext ? '<span class="badge">следующий</span>' : ''}
        <button class="icon-btn" data-a="dayRename" data-day="${esc(d.id)}" aria-label="Переименовать">✎</button></div>
      <div class="mt">`;
    d.items.forEach((it, i) => {
      const ex = EX(it.ex);
      const w = ex.type === 'weight' && it.weight ? ` · ${fmtNum(it.weight)} кг` : '';
      html += `<button class="item-row" data-a="sheet" data-s="editItem" data-day="${esc(d.id)}" data-i="${i}">
        <span class="grow"><b>${esc(ex.name)}</b><span class="muted small block">${it.sets} × ${repsLabel(it)}${ex.type === 'time' ? '' : ' повт'}${w}</span></span><span class="muted">›</span></button>`;
    });
    if (!d.items.length) html += '<p class="muted">Пока нет упражнений.</p>';
    html += `</div>
      <div class="btn-row"><button class="btn secondary" data-a="sheet" data-s="addItem" data-day="${esc(d.id)}">+ Упражнение</button></div>
      ${!isNext && days.length > 1 ? `<button class="btn ghost" data-a="setNext" data-i="${idx}">Сделать следующим</button>` : ''}
      ${days.length > 1 ? `<button class="btn danger" data-a="dayDel" data-day="${esc(d.id)}">Удалить день</button>` : ''}
    </div>`;
  });
  html += `<button class="btn secondary" data-a="dayAdd">+ Добавить тренировочный день</button>`;
  html += `<div class="section-title">Отдых между подходами</div>
    <div class="seg">${[60, 90, 120, 180].map((v) => `<button class="${S.profile.rest === v ? 'on' : ''}" data-a="setRest" data-v="${v}">${v < 120 ? v + ' сек' : v / 60 + ' мин'}</button>`).join('')}</div>
    <p class="muted small" style="margin:0 4px">После отметки подхода запустится таймер со звуковым сигналом.</p>`;
  return html;
}

function renderSession() {
  const a = S.active;
  let html = `<header class="top"><div class="muted">Тренировка идёт · <span id="elapsed">${minutesSince(a.start)} мин</span></div><h1>${esc(a.dayName)}</h1></header>
    <div class="note ok"><b>Дыхание</b>Выдох — на усилии. Не задерживай дыхание надолго на тяжёлых подходах.</div>`;
  a.entries.forEach((e, i) => {
    const ex = EX(e.ex);
    const one = ex.type !== 'weight';
    html += `<div class="card">
      <div class="ex-head"><div class="grow"><h2>${esc(ex.name)}</h2>
        <div class="muted small">Цель: ${e.target.sets} × ${e.target.reps}${ex.type === 'time' ? ' сек' : ' повт'}${e.lastText ? ' · В прошлый раз: ' + esc(e.lastText) : ''}</div></div>
        ${ex.tip ? `<button class="icon-btn" data-a="sheet" data-s="exTip" data-ex="${esc(e.ex)}" aria-label="Техника">?</button>` : ''}</div>
      ${e.hint ? `<div class="sugg ${e.up ? 'up' : ''}">${e.up ? '↑ ' : ''}${esc(e.hint)}</div>` : ''}
      <div class="sets-head ${one ? 'one' : ''}"><span>#</span>${one ? '' : '<span>кг</span>'}<span>${ex.type === 'time' ? 'секунды' : 'повторы'}</span><span>готово</span></div>`;
    e.sets.forEach((s, j) => {
      html += `<div class="set ${one ? 'one' : ''} ${s.done ? 'done' : ''}" id="set-${i}-${j}">
        <div class="set-n">${j + 1}</div>
        ${one ? '' : stepper(i, j, 'w', s.w)}
        ${stepper(i, j, 'r', s.r)}
        <button class="check" data-a="toggleSet" data-i="${i}" data-j="${j}" aria-label="Подход ${j + 1} выполнен">✓</button>
      </div>`;
    });
    html += `<div class="set-actions"><button data-a="addSet" data-i="${i}">+ подход</button>${e.sets.length > 1 ? `<button data-a="delSet" data-i="${i}">− подход</button>` : ''}</div></div>`;
  });
  html += `<button class="btn" data-a="finish">Завершить тренировку</button>
    <button class="btn danger" data-a="cancelSession">Отменить без сохранения</button>`;
  return html;
}
function stepper(i, j, f, v) {
  return `<div class="stp">
    <button data-a="stp" data-i="${i}" data-j="${j}" data-f="${f}" data-d="-1" aria-label="Меньше">−</button>
    <input inputmode="decimal" value="${fmtNum(v)}" data-c="setVal" data-i="${i}" data-j="${j}" data-f="${f}" aria-label="${f === 'w' ? 'Вес' : 'Повторы'}">
    <button data-a="stp" data-i="${i}" data-j="${j}" data-f="${f}" data-d="1" aria-label="Больше">+</button>
  </div>`;
}

/* ---------- Прогресс ---------- */
function renderProgress() {
  const sess = S.sessions;
  const now = Date.now();
  const in30 = sess.filter((s) => now - new Date(s.date).getTime() < 30 * 864e5).length;
  const in7 = sess.filter((s) => now - new Date(s.date).getTime() < 7 * 864e5).length;
  let html = `<header class="top"><h1>Прогресс</h1></header>
    <div class="stats">
      <div class="stat"><b>${in7}</b><span>за неделю</span></div>
      <div class="stat"><b>${in30}</b><span>за 30 дней</span></div>
      <div class="stat"><b>${sess.length}</b><span>всего</span></div>
    </div>`;

  // Рекорды по упражнениям
  const order = [];
  S.program.days.forEach((d) => d.items.forEach((it) => { if (!order.includes(it.ex)) order.push(it.ex); }));
  sess.forEach((s) => s.entries.forEach((e) => { if (!order.includes(e.ex)) order.push(e.ex); }));
  const trained = order.filter((id) => entriesFor(id).length);
  html += `<div class="section-title">Рекорды</div><div class="card">`;
  if (!trained.length) html += '<p class="muted">Здесь появятся лучшие результаты по каждому упражнению после первой тренировки.</p>';
  trained.forEach((id) => {
    const ex = EX(id);
    const hist = entriesFor(id);
    const best = bestOf(ex.type, hist.flatMap((h) => h.sets));
    html += `<button class="list-row" data-a="sheet" data-s="exStats" data-ex="${esc(id)}">
      <span class="grow"><b>${esc(ex.name)}</b><span class="muted small block">🏆 ${fmtSet(ex.type, best)} · ${hist.length} ${plural(hist.length, 'тренировка', 'тренировки', 'тренировок')}</span></span><span class="chev">›</span></button>`;
  });
  html += '</div>';

  // Вес тела
  const body = S.body;
  html += `<div class="section-title">Вес тела</div><div class="card">`;
  if (body.length) {
    const last = body[body.length - 1];
    const first = body[0];
    const diff = round2(last.w - first.w);
    html += `<div class="row"><div class="grow"><div class="big-num">${fmtNum(last.w)} кг</div><div class="muted small">${fmtDate(keyToDate(last.date))}${body.length > 1 ? ` · ${diff > 0 ? '+' : ''}${fmtNum(diff)} кг с ${fmtDate(keyToDate(first.date))}` : ''}</div></div></div>`;
    html += chart(body.map((b) => ({ x: keyToDate(b.date), y: b.w })), 'кг');
  } else {
    html += '<p class="muted">Записывай вес раз в неделю, утром натощак — будет виден тренд.</p>';
  }
  html += `<button class="btn secondary" data-a="sheet" data-s="weight">Записать вес</button></div>`;

  // История
  html += `<div class="section-title">История тренировок</div><div class="card">`;
  if (!sess.length) html += '<p class="muted">Пока пусто.</p>';
  sess.slice().reverse().slice(0, 40).forEach((s) => {
    const n = s.entries.reduce((k, e) => k + e.sets.length, 0);
    const dur = s.end ? Math.round((new Date(s.end) - new Date(s.date)) / 60000) : null;
    html += `<button class="list-row" data-a="sheet" data-s="session" data-id="${esc(s.id)}">
      <span class="grow"><b>${fmtDate(s.date)} · ${esc(s.dayName)}</b><span class="muted small block">${n} ${plural(n, 'подход', 'подхода', 'подходов')}${dur ? ` · ${dur} мин` : ''}</span></span><span class="chev">›</span></button>`;
  });
  return html + '</div>';
}

function chart(points, unit) {
  points = points.slice(-30);
  if (points.length < 2) return '<p class="muted small">График появится, когда будет хотя бы две записи.</p>';
  const W = 340, H = 170, pl = 8, pr = 8, pt = 22, pb = 24;
  const ys = points.map((p) => p.y);
  let min = Math.min(...ys), max = Math.max(...ys);
  if (min === max) { min -= 1; max += 1; }
  const padY = (max - min) * 0.15;
  min -= padY; max += padY;
  const X = (i) => pl + (i * (W - pl - pr)) / (points.length - 1);
  const Y = (v) => pt + ((max - v) * (H - pt - pb)) / (max - min);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
  const area = `${line} L${X(points.length - 1).toFixed(1)},${H - pb} L${X(0).toFixed(1)},${H - pb} Z`;
  const lastP = points[points.length - 1];
  const maxI = ys.indexOf(Math.max(...ys));
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="График">
    <line class="gr" x1="${pl}" x2="${W - pr}" y1="${H - pb}" y2="${H - pb}"/>
    <path class="ar" d="${area}"/><path class="ln" d="${line}"/>`;
  points.forEach((p, i) => { if (points.length <= 15 || i === points.length - 1 || i === maxI) svg += `<circle class="dt" cx="${X(i).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="4"/>`; });
  const anchor = (i) => (i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle');
  svg += `<text class="val" x="${X(points.length - 1).toFixed(1)}" y="${(Y(lastP.y) - 9).toFixed(1)}" text-anchor="end">${fmtNum(lastP.y)} ${unit}</text>`;
  if (maxI !== points.length - 1) svg += `<text class="val" x="${X(maxI).toFixed(1)}" y="${(Y(ys[maxI]) - 9).toFixed(1)}" text-anchor="${anchor(maxI)}">${fmtNum(ys[maxI])}</text>`;
  svg += `<text x="${pl}" y="${H - 6}">${fmtDateS(points[0].x)}</text><text x="${W - pr}" y="${H - 6}" text-anchor="end">${fmtDateS(lastP.x)}</text></svg>`;
  return svg;
}

/* ---------- БАДы ---------- */
function renderSupps() {
  let html = `<header class="top"><h1>БАДы</h1></header>
    <div class="seg">
      <button class="${ui.suppTab === 'mine' ? 'on' : ''}" data-a="suppTab" data-v="mine">Мои</button>
      <button class="${ui.suppTab === 'all' ? 'on' : ''}" data-a="suppTab" data-v="all">Справочник</button>
      <button class="${ui.suppTab === 'rules' ? 'on' : ''}" data-a="suppTab" data-v="rules">Правила</button>
    </div>`;
  if (ui.suppTab === 'mine') html += renderSuppsMine();
  else if (ui.suppTab === 'all') html += renderSuppsAll();
  else html += renderSuppsRules();
  return html;
}
function renderSuppsMine() {
  const list = takenSupps();
  if (!list.length) return `<div class="card"><p>Ты пока не отметил ни одной добавки.</p><button class="btn" data-a="suppTab" data-v="all">Открыть справочник</button></div>`;
  let html = '<p class="muted small" style="margin:0 4px">Расписание на день. Нажми на добавку, чтобы посмотреть подробности или поменять время приёма.</p>';
  for (const slot of SLOTS) {
    const items = list.filter((s) => suppSlot(s) === slot.id);
    if (!items.length) continue;
    html += `<div class="section-title">${slot.icon} ${slot.name}${slot.hint ? ' · ' + slot.hint : ''}</div><div class="card">`;
    for (const s of items) {
      html += `<button class="supp-row" data-a="sheet" data-s="supp" data-id="${esc(s.id)}">
        <span class="grow"><b>${esc(s.name)}</b> ${stars(s.stars)}<span class="muted small block">${esc(s.d || '')}${s.when && s.when !== '—' ? ' · ' + esc(s.when) : ''}</span></span><span class="chev muted">›</span></button>`;
    }
    html += '</div>';
  }
  const notes = conflictsBySlot(list);
  if (notes.length) html += `<div class="section-title">Обрати внимание</div>` + notes.map((n) => `<div class="note">${n}</div>`).join('');
  const skip = list.filter((s) => s.group === 'skip');
  if (skip.length) html += `<div class="note accent"><b>Можно сэкономить</b>${skip.map((s) => esc(s.name) + ' — ' + esc(s.short.toLowerCase())).join('<br>')}</div>`;
  return html;
}
function renderSuppsAll() {
  let html = `<input class="inp full" id="suppSearch" type="search" placeholder="🔍 Поиск: магний, сон, суставы…" autocomplete="off">
    <div class="note ok"><b>Как читать</b>★★★ надёжно доказано · ★★ хорошие данные · ★ слабо или спорно. Переключатель справа — «принимаю». Нажми на название — подробная карточка.</div>`;
  for (const g of SUPP_GROUPS) {
    html += `<div class="sgroup"><div class="section-title">${g.name}</div><div class="card">`;
    for (const s of SUPPS.filter((x) => x.group === g.id)) html += suppRow(s, g.name);
    html += '</div></div>';
  }
  html += `<div class="sgroup keep"><div class="section-title">Свои добавки</div><div class="card">`;
  for (const s of S.supps.custom) html += suppRow(s, '');
  html += `<button class="btn secondary" data-a="sheet" data-s="suppAdd">+ Добавить свою</button></div></div>
    <p class="muted small center hidden" id="suppNone">Ничего не нашлось.</p>`;
  return html;
}
function filterSupps(q) {
  q = q.trim().toLowerCase();
  let any = false;
  view.querySelectorAll('.sgroup').forEach((g) => {
    let vis = 0;
    g.querySelectorAll('.supp-row').forEach((r) => {
      const ok = !q || r.dataset.q.includes(q);
      r.classList.toggle('hidden', !ok);
      if (ok) vis++;
    });
    g.classList.toggle('hidden', !!q && !vis && !g.classList.contains('keep'));
    if (vis) any = true;
  });
  document.getElementById('suppNone').classList.toggle('hidden', !q || any);
}
function suppRow(s, groupName) {
  const on = !!S.supps.taking[s.id];
  const q = [s.name, s.short, s.benefit, groupName].join(' ').toLowerCase();
  return `<div class="supp-row" data-q="${esc(q)}">
    <button class="grow" style="background:none;border:0;text-align:left;padding:0" data-a="sheet" data-s="supp" data-id="${esc(s.id)}">
      <b>${esc(s.name)}</b> ${stars(s.stars)}<span class="muted small block">${esc(s.short || s.d || '')}</span></button>
    <button class="sw ${on ? 'on' : ''}" data-a="toggleTake" data-id="${esc(s.id)}" aria-pressed="${on}" aria-label="Принимаю ${esc(s.name)}"></button>
  </div>`;
}
function renderSuppsRules() {
  const block = (title, ico, list) => `<div class="section-title">${title}</div><div class="card">${list.map((r) => `<div class="rule"><span class="ico">${ico}</span><span>${esc(r)}</span></div>`).join('')}</div>`;
  const pairs = (title, list) => `<div class="section-title">${title}</div><div class="card">${list.map(([t, d]) => `<div class="rule"><span class="grow"><b>${esc(t)}</b><span class="block muted">${esc(d)}</span></span></div>`).join('')}</div>`;
  const cof = `<div class="section-title">Кофакторы — что работает в паре</div>` + COFACTORS.map((c) => `<div class="card">
      <h3 style="margin:0 0 6px">${c.ico} ${esc(c.title)}</h3><div>${esc(c.text)}</div>
      <div class="chips">${c.ids.map(suppById).filter(Boolean).map((s) => `<button class="chip ${S.supps.taking[s.id] ? 'on' : ''}" data-a="sheet" data-s="supp" data-id="${esc(s.id)}">${esc(s.name)}</button>`).join('')}</div>
    </div>`).join('');
  return `<div class="note ok" style="margin-top:0"><b>Подсветка</b>Оранжевым отмечены добавки, которые ты принимаешь. Нажми — откроется карточка.</div>`
    + cof
    + block('Пить вместе', '✅', RULES.together) + block('Разносить по времени', '⛔', RULES.apart) + block('Осторожно', '⚠️', RULES.warn)
    + block('Пить постоянно', '🔁', RULES.always) + block('Пить курсами', '📅', RULES.courses)
    + pairs('Как выбирать при покупке', RULES.buying)
    + pairs('Как начинать', RULES.start)
    + pairs('Анализы раз в год', RULES.tests)
    + `<p class="muted small" style="margin:12px 4px">Справка общая и не заменяет консультацию врача. Перед началом приёма новых добавок полезно с ним посоветоваться.</p>`;
}

/* ---------- Ещё: питание и настройки ---------- */
function renderMore() {
  let html = `<header class="top"><h1>${ui.moreTab === 'food' ? 'Питание' : 'Настройки'}</h1></header>
    <div class="seg">
      <button class="${ui.moreTab === 'food' ? 'on' : ''}" data-a="moreTab" data-v="food">Питание</button>
      <button class="${ui.moreTab === 'settings' ? 'on' : ''}" data-a="moreTab" data-v="settings">Настройки</button>
    </div>`;
  return html + (ui.moreTab === 'food' ? renderFood() : renderSettings());
}
function renderFood() {
  const bw = S.profile.bodyWeight;
  let html = `<div class="card"><div class="label">Норма белка</div>`;
  if (bw) {
    const lo = Math.round(bw * 1.4), mid = Math.round(bw * 1.6), hi = Math.round(bw * 2);
    html += `<div class="big-num">~${Math.round(mid / 5) * 5} г в день</div>
      <p class="muted">1,6 г на кг веса (${fmtNum(bw)} кг) — оптимум для роста мышц. Рабочий диапазон ${lo}–${hi} г.</p>
      <p>За один приём — <b>30–40 г</b>. Так мышцы получают больше пользы, чем от одного большого приёма вечером.</p>`;
  } else {
    html += `<p>Нужно ~1,6 г белка на кг веса в день, по 30–40 г за приём.</p><button class="btn secondary" data-a="sheet" data-s="weight">Указать вес — посчитаю</button>`;
  }
  html += `</div><div class="section-title">Сколько белка в продуктах</div><div class="card"><table class="tbl">
    ${PROTEIN_FOODS.map(([n, g]) => `<tr><td>${esc(n)}</td><td>${g} г</td></tr>`).join('')}</table>
    <p class="muted small">Пример на 35 г: 3 яйца + 100 г творога, или 150 г курицы, или протеин + стакан молока.</p></div>
    <div class="section-title">Главные правила</div><div class="card">
    ${FOOD_TIPS.map((t) => `<div class="rule"><span class="grow"><b>${esc(t.t)}</b><span class="block muted">${esc(t.d)}</span></span></div>`).join('')}</div>`;
  return html;
}
function renderSettings() {
  return `<div class="card">
      <div class="field"><span>Мой вес</span><b>${S.profile.bodyWeight ? fmtNum(S.profile.bodyWeight) + ' кг' : '—'}</b><button class="btn secondary" style="width:auto;margin:0;min-height:46px" data-a="sheet" data-s="weight">Изменить</button></div>
    </div>
    <div class="section-title">Резервная копия</div>
    <div class="card">
      <p>Все данные хранятся только на этом телефоне. Раз в месяц сохраняй копию — в «Файлы» (iCloud Drive) или отправь себе в мессенджер.</p>
      <p class="muted small">${S.lastBackup ? 'Последняя копия: ' + fmtDate(S.lastBackup) : 'Копий ещё не было.'}</p>
      <button class="btn" data-a="exportData">Сохранить копию</button>
      <button class="btn secondary" data-a="importData">Восстановить из копии</button>
    </div>
    <div class="section-title">Приложение</div>
    <div class="card">
      <button class="list-row" data-a="sheet" data-s="install"><span class="grow">Как установить на экран «Домой»</span><span class="chev">›</span></button>
      <button class="list-row" data-a="resetProgram"><span class="grow">Вернуть программу по умолчанию</span><span class="chev">›</span></button>
    </div>
    <button class="btn danger" data-a="resetAll">Удалить все данные</button>
    <p class="muted small center">Сила · версия 1.2</p>`;
}

/* =========================================================
   Шторки (bottom sheets)
   ========================================================= */
const sheetEl = document.getElementById('sheet');
const sheetBody = document.getElementById('sheetBody');
function openSheet(type, args = {}) {
  ui.sheet = { type, args };
  refreshSheet();
  sheetEl.classList.remove('hidden');
  document.body.classList.add('locked');
  sheetBody.scrollTop = 0;
}
function refreshSheet() {
  if (!ui.sheet) return;
  sheetBody.innerHTML = `<div class="sheet-handle"></div>` + SHEETS[ui.sheet.type](ui.sheet.args);
}
function closeSheet() {
  ui.sheet = null;
  sheetEl.classList.add('hidden');
  document.body.classList.remove('locked');
  sheetBody.innerHTML = '';
}
const head = (title) => `<div class="sheet-head"><h2>${title}</h2><button class="x" data-a="closeSheet" aria-label="Закрыть">✕</button></div>`;

const SHEETS = {
  install() {
    return head('Установка на iPhone') + `<ol class="steps">
      <li>Открой эту страницу в <b>Safari</b> (не в Chrome и не внутри мессенджера).</li>
      <li>Нажми кнопку <b>«Поделиться»</b> — квадрат со стрелкой вверх внизу экрана.</li>
      <li>Пролистай и выбери <b>«На экран „Домой“»</b>.</li>
      <li>Нажми <b>«Добавить»</b>. На экране появится иконка «Сила».</li>
    </ol>
    <div class="note ok"><b>Важно</b>Дальше открывай приложение только иконкой — данные хранятся именно там.</div>
    <button class="btn" data-a="closeSheet">Понятно</button>`;
  },
  pickDay() {
    return head('Какой день сегодня?') + S.program.days.map((d) => `<button class="btn secondary" data-a="start" data-day="${esc(d.id)}">${esc(d.name)}</button>`).join('');
  },
  weight() {
    const v = S.profile.bodyWeight ? fmtNum(S.profile.bodyWeight) : '';
    return head('Вес тела') + `<p class="muted">Лучше взвешиваться утром натощак, раз в неделю.</p>
      <input class="inp full" id="weightInp" inputmode="decimal" placeholder="Например, 82,5" value="${v}" style="font-size:1.4rem;text-align:center">
      <button class="btn" data-a="saveWeight">Сохранить</button>`;
  },
  exTip({ ex }) {
    const e = EX(ex);
    return head(esc(e.name)) + `<p>${esc(e.tip || 'Следи за техникой: контролируемое движение, без рывков.')}</p>
      <div class="note ok"><b>Общее правило</b>Разминка 5–10 минут и 1–2 лёгких разминочных подхода перед рабочим весом. Если появляется боль в суставе (а не усталость мышцы) — снизь вес или замени упражнение.</div>
      <button class="btn" data-a="closeSheet">Понятно</button>`;
  },
  exStats({ ex }) {
    const e = EX(ex);
    const hist = entriesFor(ex);
    const best = bestOf(e.type, hist.flatMap((h) => h.sets));
    const pts = hist.map((h) => ({ x: new Date(h.date), y: e.type === 'weight' ? Math.max(...h.sets.map((s) => s.w)) : Math.max(...h.sets.map((s) => s.r)) }));
    let html = head(esc(e.name)) + `<div class="card"><div class="label">Рекорд</div><div class="big-num">🏆 ${fmtSet(e.type, best)}</div>
      ${e.type === 'weight' && best.r > 1 ? `<div class="muted small">Расчётный максимум на 1 повтор ≈ ${fmtNum(Math.round(best.e * 2) / 2)} кг</div>` : ''}</div>
      <div class="card"><div class="label">${e.type === 'weight' ? 'Рабочий вес, кг' : e.type === 'time' ? 'Лучшее время, сек' : 'Лучший подход, повторы'}</div>
      ${chart(pts, e.type === 'weight' ? 'кг' : e.type === 'time' ? 'сек' : '')}</div>
      <div class="section-title">История</div><div class="card">`;
    hist.slice().reverse().forEach((h) => {
      html += `<div class="rule"><span class="grow"><b>${fmtDate(h.date)}</b><span class="block muted">${fmtSetsCompact(e.type, h.sets)}</span></span></div>`;
    });
    return html + '</div>';
  },
  session({ id }) {
    const s = S.sessions.find((x) => x.id === id);
    if (!s) return head('Тренировка') + '<p>Не найдена.</p>';
    const dur = s.end ? Math.round((new Date(s.end) - new Date(s.date)) / 60000) : null;
    let html = head(`${fmtDate(s.date)} · ${esc(s.dayName)}`) + (dur ? `<p class="muted">Длительность: ${dur} мин</p>` : '') + '<div class="card">';
    s.entries.forEach((e) => {
      const ex = EX(e.ex);
      html += `<div class="rule"><span class="grow"><b>${esc(ex.name)}</b><span class="block muted">${fmtSetsCompact(ex.type, e.sets)}</span></span></div>`;
    });
    return html + `</div><button class="btn danger" data-a="delSession" data-id="${esc(s.id)}">Удалить эту тренировку</button>`;
  },
  summary({ html }) {
    return head('Тренировка сохранена') + html + '<button class="btn" data-a="closeSheet">Отлично</button>';
  },
  editItem({ day, i }) {
    const d = S.program.days.find((x) => x.id === day);
    const it = d && d.items[i];
    if (!it) return head('Упражнение') + '<p>Не найдено.</p>';
    const ex = EX(it.ex);
    const mini = (f, v, label) => `<div class="field"><span>${label}</span><div class="mini-stp">
      <button data-a="itemStep" data-f="${f}" data-d="-1" aria-label="Меньше">−</button><b>${v}</b><button data-a="itemStep" data-f="${f}" data-d="1" aria-label="Больше">+</button></div></div>`;
    return head(esc(ex.name)) + `<div class="card">
      ${mini('sets', it.sets, 'Подходы')}
      ${mini('reps', it.reps, ex.type === 'time' ? 'Секунды' : 'Повторы')}
      ${ex.type === 'weight' ? `<div class="field"><span>Начальный вес, кг<span class="muted small block">пока нет истории</span></span><input class="inp" inputmode="decimal" value="${fmtNum(it.weight || 0)}" data-c="itemWeight"></div>` : ''}
    </div>
    ${ex.tip ? `<p class="muted small" style="margin:0 4px">${esc(ex.tip)}</p>` : ''}
    <div class="btn-row"><button class="btn secondary" data-a="itemMove" data-d="-1" ${i === 0 ? 'disabled' : ''}>↑ Выше</button><button class="btn secondary" data-a="itemMove" data-d="1" ${i === d.items.length - 1 ? 'disabled' : ''}>↓ Ниже</button></div>
    <button class="btn" data-a="closeSheet">Готово</button>
    <button class="btn danger" data-a="itemDel">Убрать из программы</button>`;
  },
  addItem({ day }) {
    const groups = [
      ['Ноги', ['goblet_squat', 'squat', 'lunge', 'rdl', 'deadlift', 'calf']],
      ['Грудь и плечи', ['floor_press', 'bench_press', 'db_bench', 'pushup', 'ohp', 'db_press', 'lateral']],
      ['Спина', ['pullup', 'chinup', 'row', 'db_row', 'shrug']],
      ['Руки', ['curl', 'db_curl', 'triceps']],
      ['Пресс', ['hanging_leg', 'plank']],
    ];
    const custom = Object.keys(S.customEx);
    if (custom.length) groups.push(['Мои упражнения', custom]);
    let html = head('Добавить упражнение');
    for (const [g, ids] of groups) {
      html += `<div class="section-title">${g}</div><div class="card">`;
      ids.forEach((id) => { html += `<button class="list-row" data-a="addEx" data-day="${esc(day)}" data-ex="${esc(id)}"><span class="grow">${esc(EX(id).name)}</span><span class="chev">+</span></button>`; });
      html += '</div>';
    }
    return html + `<button class="btn secondary" data-a="sheet" data-s="newEx" data-day="${esc(day)}">Своё упражнение</button>`;
  },
  newEx({ day }) {
    return head('Своё упражнение') + `
      <input class="inp full" id="exName" placeholder="Название" style="margin-top:8px">
      <div class="label mt">Тип</div>
      <div class="chips" id="exType">
        <button class="chip on" data-a="pickChip" data-v="weight">С весом</button>
        <button class="chip" data-a="pickChip" data-v="reps">Своим весом</button>
        <button class="chip" data-a="pickChip" data-v="time">На время</button>
      </div>
      <button class="btn" data-a="saveNewEx" data-day="${esc(day)}">Добавить</button>`;
  },
  supp({ id }) {
    const s = suppById(id);
    if (!s) return head('Добавка') + '<p>Не найдена.</p>';
    const on = !!S.supps.taking[s.id];
    const slot = suppSlot(s);
    const block = (ico, label, text) => (text && text !== '—' ? `<div class="info-block"><div class="label">${ico} ${label}</div><div>${esc(text)}</div></div>` : '');
    const grp = SUPP_GROUPS.find((g) => g.id === s.group);
    const links = (s.links || []).map(suppById).filter(Boolean);
    const card = (inner) => (inner.trim() ? `<div class="card">${inner}</div>` : '');
    return head(esc(s.name)) + `
      ${s.custom ? '' : `<div>${stars(s.stars)} <span class="muted small">${grp ? esc(grp.name) : ''}</span></div>`}
      <div class="card"><div class="row"><span class="grow"><b>Принимаю</b></span><button class="sw ${on ? 'on' : ''}" data-a="toggleTake" data-id="${esc(s.id)}" aria-pressed="${on}" aria-label="Принимаю"></button></div></div>
      ${card(block('🎯', 'Зачем', s.benefit) + block('🔬', 'Что говорят исследования', s.evidence))}
      ${card(block('💊', 'Доза', s.dose || s.d) + block('🕐', 'Когда пить', s.when) + block('🏷', 'Какую форму выбрать', s.forms) + block('⏳', 'Когда ждать эффекта', s.effect))}
      ${card(block('🥩', 'Где есть в еде', s.food) + block('🔎', 'Признаки нехватки', s.signs))}
      ${card(block('🤝', 'Хорошо сочетается', s.with) + (links.length ? `<div class="info-block"><div class="label">🔗 Связанные добавки</div><div class="chips">${links.map((l) => `<button class="chip" data-a="sheet" data-s="supp" data-id="${esc(l.id)}">${esc(l.name)}</button>`).join('')}</div></div>` : ''))}
      ${card(block('⚠️', 'Осторожно', s.avoid) + block('🚦', 'Побочные эффекты и максимум', s.side) + block('📝', 'Заметка', s.note))}
      <div class="label" style="margin:8px 4px 0">Время приёма в моём расписании</div>
      <div class="chips">${SLOTS.map((sl) => `<button class="chip ${sl.id === slot ? 'on' : ''}" data-a="suppSlot" data-id="${esc(s.id)}" data-v="${sl.id}">${sl.icon} ${sl.name}</button>`).join('')}</div>
      ${s.custom ? `<button class="btn danger mt" data-a="suppDel" data-id="${esc(s.id)}">Удалить добавку</button>` : ''}
      <button class="btn" data-a="closeSheet">Готово</button>`;
  },
  suppAdd() {
    return head('Своя добавка') + `
      <input class="inp full" id="suppName" placeholder="Название, например «Ашваганда»" style="margin-top:8px">
      <input class="inp full mt" id="suppDose" placeholder="Доза, например «300 мг»">
      <div class="label mt">Когда пить</div>
      <div class="chips" id="suppSlotPick">${SLOTS.map((sl, k) => `<button class="chip ${k === 0 ? 'on' : ''}" data-a="pickChip" data-v="${sl.id}">${sl.icon} ${sl.name}</button>`).join('')}</div>
      <button class="btn" data-a="saveSuppAdd">Добавить</button>`;
  },
};

/* =========================================================
   Таймер отдыха, звук, экран
   ========================================================= */
let actx = null;
function unlockAudio() {
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
  } catch (e) { /* без звука */ }
}
function beep() {
  if (!actx) return;
  const t = actx.currentTime;
  for (let k = 0; k < 3; k++) {
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = 880;
    o.connect(g); g.connect(actx.destination);
    const st = t + k * 0.28;
    g.gain.setValueAtTime(0.0001, st);
    g.gain.exponentialRampToValueAtTime(0.5, st + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, st + 0.2);
    o.start(st); o.stop(st + 0.22);
  }
}
const timerEl = document.getElementById('timer');
let timerInt = null;
function startTimer(sec) {
  ui.timer = { end: Date.now() + sec * 1000, over: false };
  timerEl.className = 'timer';
  timerEl.innerHTML = `<span class="t-label">Отдых</span><span class="t-time"></span><button data-a="timerAdd">+30 с</button><button data-a="timerStop">Хватит</button>`;
  clearInterval(timerInt);
  timerInt = setInterval(tickTimer, 250);
  tickTimer();
}
function tickTimer() {
  if (!ui.timer) return;
  const left = Math.ceil((ui.timer.end - Date.now()) / 1000);
  if (left > 0) {
    timerEl.querySelector('.t-time').textContent = `${Math.floor(left / 60)}:${pad(left % 60)}`;
    return;
  }
  if (!ui.timer.over) {
    ui.timer.over = Date.now();
    beep();
    timerEl.className = 'timer over';
    timerEl.innerHTML = `<span class="t-time">Отдых окончен — следующий подход 💪</span><button data-a="timerStop">✕</button>`;
  } else if (Date.now() - ui.timer.over > 6000) stopTimer();
}
function stopTimer() {
  ui.timer = null;
  clearInterval(timerInt);
  timerEl.className = 'timer hidden';
  timerEl.innerHTML = '';
}
let wake = null;
async function requestWake() {
  try { if ('wakeLock' in navigator && S.active && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) { wake = null; }
}
function releaseWake() { try { if (wake) wake.release(); } catch (e) { /* ignore */ } wake = null; }

/* =========================================================
   Тренировка: старт и завершение
   ========================================================= */
function startSession(dayId) {
  const d = S.program.days.find((x) => x.id === dayId);
  if (!d) return;
  if (S.active && !confirm('Уже идёт тренировка. Начать новую? Текущая не сохранится.')) return;
  S.active = {
    id: uid(), dayId: d.id, dayName: d.name, start: Date.now(),
    entries: d.items.map((it) => {
      const sg = suggest(it);
      const ex = EX(it.ex);
      return {
        ex: it.ex,
        target: { sets: it.sets, reps: it.reps },
        hint: sg.text, up: sg.up,
        lastText: sg.lastSets ? fmtSetsCompact(ex.type, sg.lastSets) : '',
        sets: Array.from({ length: it.sets }, (_, j) => ({
          w: ex.type === 'weight' ? sg.w : 0,
          r: !sg.up && sg.lastSets && sg.lastSets[j] && ex.type !== 'weight' ? sg.lastSets[j].r : sg.r,
          done: false,
        })),
      };
    }),
  };
  save();
  requestWake();
  closeSheet();
  ui.tab = 'workout';
  render();
  window.scrollTo(0, 0);
}
function finishSession() {
  const a = S.active;
  const entries = a.entries
    .map((e) => ({ ex: e.ex, sets: e.sets.filter((s) => s.done).map((s) => ({ w: s.w, r: s.r })) }))
    .filter((e) => e.sets.length);
  if (!entries.length) {
    if (!confirm('Ни один подход не отмечен галочкой. Завершить без сохранения?')) return;
    S.active = null; save(); stopTimer(); releaseWake(); render(); return;
  }
  const recs = [];
  for (const e of entries) {
    const ex = EX(e.ex);
    const prev = entriesFor(e.ex);
    if (!prev.length) continue;
    const prevBest = bestOf(ex.type, prev.flatMap((h) => h.sets));
    const cur = bestOf(ex.type, e.sets);
    if (cur.e > prevBest.e + 1e-9) recs.push(`<div class="rule"><span class="ico">🏆</span><span class="grow"><b>${esc(ex.name)}</b><span class="block muted">${fmtSet(ex.type, cur)} (было ${fmtSet(ex.type, prevBest)})</span></span></div>`);
  }
  const end = new Date();
  S.sessions.push({ id: a.id, date: new Date(a.start).toISOString(), end: end.toISOString(), dayId: a.dayId, dayName: a.dayName, entries });
  const idx = S.program.days.findIndex((d) => d.id === a.dayId);
  if (idx >= 0) S.program.next = (idx + 1) % S.program.days.length;
  S.active = null;
  save(); stopTimer(); releaseWake();

  const nSets = entries.reduce((n, e) => n + e.sets.length, 0);
  const tonnage = entries.reduce((t, e) => t + (EX(e.ex).type === 'weight' ? e.sets.reduce((x, s) => x + s.w * s.r, 0) : 0), 0);
  const mins = Math.round((end - a.start) / 60000);
  const html = `<div class="trophy">${recs.length ? '🏆' : '💪'}</div>
    <div class="stats"><div class="stat"><b>${mins}</b><span>минут</span></div><div class="stat"><b>${nSets}</b><span>${plural(nSets, 'подход', 'подхода', 'подходов')}</span></div><div class="stat"><b>${tonnage >= 1000 ? fmtNum(Math.round(tonnage / 100) / 10) + ' т' : Math.round(tonnage)}</b><span>${tonnage >= 1000 ? 'поднято' : 'кг поднято'}</span></div></div>
    ${recs.length ? `<div class="section-title">${recs.length === 1 ? 'Новый рекорд!' : 'Новые рекорды!'}</div><div class="card">${recs.join('')}</div>` : '<p class="center muted mt">Хорошая работа! Восстановление — такая же часть тренировки: белок, сон, вода.</p>'}`;
  ui.tab = 'today';
  render();
  window.scrollTo(0, 0);
  openSheet('summary', { html });
}

/* Изменение значения в подходе; новый вес переносится на следующие неотмеченные подходы */
function setSetVal(i, j, f, v) {
  const e = S.active.entries[i];
  e.sets[j][f] = v;
  updInput(i, j, f, v);
  if (f === 'w') for (let k = j + 1; k < e.sets.length; k++) if (!e.sets[k].done) { e.sets[k].w = v; updInput(i, k, 'w', v); }
  save();
}
function updInput(i, j, f, v) {
  const inp = view.querySelector(`input[data-i="${i}"][data-j="${j}"][data-f="${f}"]`);
  if (inp && document.activeElement !== inp) inp.value = fmtNum(v);
}

/* =========================================================
   Резервная копия
   ========================================================= */
async function exportData() {
  const name = `sila-kopiya-${dayKey()}.json`;
  const data = JSON.stringify(S);
  const file = new File([data], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Сила — копия данных' });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    S.lastBackup = new Date().toISOString();
    save();
    render();
  } catch (e) {
    if (e && e.name !== 'AbortError') alert('Не получилось сохранить копию: ' + e.message);
  }
}
document.getElementById('importFile').addEventListener('change', async (ev) => {
  const f = ev.target.files && ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  try {
    const obj = JSON.parse(await f.text());
    if (!obj || !obj.v || !Array.isArray(obj.sessions)) throw new Error('это не файл копии приложения');
    if (!confirm(`Восстановить копию? В ней ${obj.sessions.length} ${plural(obj.sessions.length, 'тренировка', 'тренировки', 'тренировок')}. Текущие данные на телефоне будут заменены.`)) return;
    S = migrate(obj);
    save();
    render();
    alert('Готово, данные восстановлены.');
  } catch (e) {
    alert('Не получилось прочитать файл: ' + e.message);
  }
});

/* =========================================================
   Действия
   ========================================================= */
const findDay = (id) => S.program.days.find((d) => d.id === id);
const ACTIONS = {
  tab(el) {
    ui.tab = el.dataset.tab;
    closeSheet();
    render();
    window.scrollTo(0, 0);
  },
  sheet(el) { openSheet(el.dataset.s, { ...el.dataset, i: el.dataset.i !== undefined ? +el.dataset.i : undefined }); },
  closeSheet() { closeSheet(); render(); },
  hideInstall() { S.hideInstall = true; save(); render(); },
  goSupps(el) { ui.tab = 'supps'; ui.suppTab = el.dataset.v; render(); window.scrollTo(0, 0); },

  start(el) { startSession(el.dataset.day); },
  finish() { finishSession(); },
  cancelSession() {
    if (!confirm('Отменить тренировку? Отмеченные подходы не сохранятся.')) return;
    S.active = null; save(); stopTimer(); releaseWake(); render();
  },
  stp(el) {
    const i = +el.dataset.i, j = +el.dataset.j, f = el.dataset.f, d = +el.dataset.d;
    const e = S.active.entries[i];
    const ex = EX(e.ex);
    const step = f === 'w' ? ex.inc || 2.5 : ex.type === 'time' ? 5 : 1;
    setSetVal(i, j, f, Math.max(0, round2((e.sets[j][f] || 0) + d * step)));
  },
  toggleSet(el) {
    const i = +el.dataset.i, j = +el.dataset.j;
    const s = S.active.entries[i].sets[j];
    s.done = !s.done;
    document.getElementById(`set-${i}-${j}`).classList.toggle('done', s.done);
    save();
    if (s.done) startTimer(S.profile.rest);
  },
  addSet(el) {
    const e = S.active.entries[+el.dataset.i];
    const last = e.sets[e.sets.length - 1];
    e.sets.push({ w: last ? last.w : 0, r: last ? last.r : e.target.reps, done: false });
    save(); render();
  },
  delSet(el) {
    const e = S.active.entries[+el.dataset.i];
    if (e.sets.length > 1) e.sets.pop();
    save(); render();
  },
  timerAdd() { if (ui.timer && !ui.timer.over) ui.timer.end += 30000; tickTimer(); },
  timerStop() { stopTimer(); },

  setRest(el) { S.profile.rest = +el.dataset.v; save(); render(); },
  setNext(el) { S.program.next = +el.dataset.i; save(); render(); },
  dayRename(el) {
    const d = findDay(el.dataset.day);
    const name = prompt('Название дня', d.name);
    if (name && name.trim()) { d.name = name.trim().slice(0, 40); save(); render(); }
  },
  dayDel(el) {
    const d = findDay(el.dataset.day);
    if (!confirm(`Удалить «${d.name}» из программы? История тренировок останется.`)) return;
    S.program.days = S.program.days.filter((x) => x !== d);
    S.program.next = 0;
    save(); render();
  },
  dayAdd() {
    const letters = 'ABCDEFGH';
    const used = S.program.days.map((d) => d.name);
    const letter = [...letters].find((l) => !used.includes('День ' + l)) || String(S.program.days.length + 1);
    S.program.days.push({ id: uid(), name: 'День ' + letter, items: [] });
    save(); render();
    window.scrollTo(0, document.body.scrollHeight);
  },
  itemStep(el) {
    const { day, i } = ui.sheet.args;
    const it = findDay(day).items[i];
    const f = el.dataset.f;
    const step = f === 'reps' && EX(it.ex).type === 'time' ? 5 : 1;
    it[f] = Math.max(1, it[f] + +el.dataset.d * step);
    save(); refreshSheet(); render();
  },
  itemMove(el) {
    const a = ui.sheet.args;
    const items = findDay(a.day).items;
    const to = a.i + +el.dataset.d;
    if (to < 0 || to >= items.length) return;
    [items[a.i], items[to]] = [items[to], items[a.i]];
    a.i = to;
    save(); refreshSheet(); render();
  },
  itemDel() {
    const { day, i } = ui.sheet.args;
    const d = findDay(day);
    if (!confirm(`Убрать «${EX(d.items[i].ex).name}» из программы?`)) return;
    d.items.splice(i, 1);
    save(); closeSheet(); render();
  },
  addEx(el) {
    const d = findDay(el.dataset.day);
    const ex = EX(el.dataset.ex);
    d.items.push({ ex: el.dataset.ex, sets: 3, reps: ex.type === 'time' ? 30 : 10, weight: 0 });
    save(); render();
    openSheet('editItem', { day: d.id, i: d.items.length - 1 });
  },
  pickChip(el) {
    el.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === el));
  },
  saveNewEx(el) {
    const name = document.getElementById('exName').value.trim();
    if (!name) { document.getElementById('exName').focus(); return; }
    const type = document.querySelector('#exType .chip.on').dataset.v;
    const id = 'c_' + uid();
    S.customEx[id] = { name: name.slice(0, 50), type, inc: type === 'weight' ? 2.5 : type === 'time' ? 5 : 1, custom: true };
    const d = findDay(el.dataset.day);
    d.items.push({ ex: id, sets: 3, reps: type === 'time' ? 30 : 10, weight: 0 });
    save(); render();
    openSheet('editItem', { day: d.id, i: d.items.length - 1 });
  },
  resetProgram() {
    if (!confirm('Заменить текущую программу на программу по умолчанию? История тренировок останется.')) return;
    S.program = { days: JSON.parse(JSON.stringify(DEFAULT_PROGRAM)), next: 0 };
    save(); render();
    alert('Готово.');
  },
  delSession(el) {
    if (!confirm('Удалить эту тренировку из истории? Это нельзя отменить.')) return;
    S.sessions = S.sessions.filter((s) => s.id !== el.dataset.id);
    save(); closeSheet(); render();
  },

  suppTab(el) { ui.suppTab = el.dataset.v; render(); window.scrollTo(0, 0); },
  toggleTake(el) {
    const id = el.dataset.id;
    S.supps.taking[id] = !S.supps.taking[id];
    if (!S.supps.taking[id]) delete S.supps.taking[id];
    save(); refreshSheet(); render();
  },
  suppSlot(el) { S.supps.slot[el.dataset.id] = el.dataset.v; save(); refreshSheet(); render(); },
  suppCheck(el) {
    const k = dayKey();
    const log = (S.suppLog[k] = S.suppLog[k] || {});
    log[el.dataset.id] = !log[el.dataset.id];
    save(); render();
  },
  saveSuppAdd() {
    const name = document.getElementById('suppName').value.trim();
    if (!name) { document.getElementById('suppName').focus(); return; }
    const dose = document.getElementById('suppDose').value.trim();
    const slot = document.querySelector('#suppSlotPick .chip.on').dataset.v;
    const id = 'cs_' + uid();
    S.supps.custom.push({ id, name: name.slice(0, 50), d: dose.slice(0, 40), dose: dose.slice(0, 40), slot, custom: true, group: 'custom', stars: 0, short: dose });
    S.supps.taking[id] = true;
    save(); closeSheet(); render();
  },
  suppDel(el) {
    if (!confirm('Удалить эту добавку?')) return;
    S.supps.custom = S.supps.custom.filter((s) => s.id !== el.dataset.id);
    delete S.supps.taking[el.dataset.id];
    save(); closeSheet(); render();
  },

  moreTab(el) { ui.moreTab = el.dataset.v; render(); },
  saveWeight() {
    const v = parseNum(document.getElementById('weightInp').value);
    if (v < 30 || v > 250) { alert('Проверь значение веса.'); return; }
    S.profile.bodyWeight = v;
    const k = dayKey();
    const ex = S.body.find((b) => b.date === k);
    if (ex) ex.w = v; else S.body.push({ date: k, w: v });
    S.body.sort((a, b) => (a.date < b.date ? -1 : 1));
    save(); closeSheet(); render();
  },
  exportData() { exportData(); },
  importData() { document.getElementById('importFile').click(); },
  resetAll() {
    if (!confirm('Удалить ВСЕ данные: тренировки, рекорды, вес, БАДы? Это нельзя отменить.')) return;
    if (!confirm('Точно удалить? Сначала лучше сохранить копию.')) return;
    S = defaultState(); save(); render();
  },
};

const CHANGES = {
  setVal(el) {
    const i = +el.dataset.i, j = +el.dataset.j, f = el.dataset.f;
    const v = Math.max(0, round2(parseNum(el.value)));
    el.value = fmtNum(v);
    setSetVal(i, j, f, v);
  },
  itemWeight(el) {
    const { day, i } = ui.sheet.args;
    findDay(day).items[i].weight = Math.max(0, round2(parseNum(el.value)));
    el.value = fmtNum(findDay(day).items[i].weight);
    save(); render();
  },
};

document.addEventListener('click', (ev) => {
  unlockAudio();
  const el = ev.target.closest('[data-a]');
  if (!el || el.disabled) return;
  const fn = ACTIONS[el.dataset.a];
  if (fn) { ev.preventDefault(); fn(el, ev); }
});
document.addEventListener('change', (ev) => {
  const el = ev.target.closest('[data-c]');
  if (el && CHANGES[el.dataset.c]) CHANGES[el.dataset.c](el);
});
document.addEventListener('input', (ev) => {
  if (ev.target.id === 'suppSearch') filterSupps(ev.target.value);
});
document.addEventListener('focusin', (ev) => {
  if (ev.target.matches('.stp input, .inp')) setTimeout(() => ev.target.select && ev.target.select(), 0);
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && ev.target.matches('input')) ev.target.blur();
  if (ev.key === 'Escape' && ui.sheet) { closeSheet(); render(); }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    checkUpdate();
    requestWake();
    tickTimer();
    if (!ui.sheet) render();
  }
});
setInterval(() => {
  const el = document.getElementById('elapsed');
  if (el && S.active) el.textContent = minutesSince(S.active.start) + ' мин';
}, 20000);

/* Проверка новой версии: при запуске и при каждом возвращении в приложение (не чаще раза в минуту) */
let lastUpdateCheck = 0;
function checkUpdate() {
  if (!('serviceWorker' in navigator) || Date.now() - lastUpdateCheck < 60000) return;
  lastUpdateCheck = Date.now();
  navigator.serviceWorker.getRegistration().then((r) => r && r.update()).catch(() => {});
}

/* =========================================================
   Запуск
   ========================================================= */
if (S.active) ui.tab = 'workout';
render();
if (S.active) requestWake();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(checkUpdate).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !S.active) location.reload();
  });
}

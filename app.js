'use strict';
/* 同じドメインの他アプリと localStorage を共有するため、キーは必ず 'fusen.' で始める。
 * localStorage.clear() は他アプリのデータも消すので使わない。 */
const PREFIX = 'fusen.', NOTE = PREFIX + 'note.', SETTINGS = PREFIX + 'settings';
/* 上限。保存容量（約500万文字）は他アプリと共用なので、最大でも約4分の1に収まる値にしている */
const MAX_BOARD = 50, MAX_PEELED = 200, MAX_CHARS = 5000;
const FS_MIN = 8, FS_MAX = 72, FS_STEP = 2, FS_DEFAULT = 16;
const MIN_W = 150, MIN_H = 100, DEF_W = 260, DEF_H = 240;
const COLORS = { yellow: '黄', green: '緑', pink: '桃', purple: '紫', blue: '青', gray: '灰', charcoal: '黒' };
const DEFAULT_FONT = 'MS Gothic';
const FONTS = ['MS Gothic', 'BIZ UDGothic', 'Consolas', 'Cascadia Mono', 'Cascadia Code', 'Courier New', 'Lucida Console', 'MS Mincho', 'BIZ UDMincho',
  'MS PGothic', 'Meiryo', 'Yu Gothic', 'Yu Gothic UI', 'Yu Mincho', 'UD Digi Kyokasho N-R', 'Segoe UI', 'Arial', 'Menlo', 'Monaco', 'Osaka-Mono', 'Hiragino Sans', 'Noto Sans Mono', 'Noto Sans JP'];

/* 付箋の窓（?note=<id>）では、その1枚だけを表示する */
const SINGLE = new URLSearchParams(location.search).get('note');
const PHONE = navigator.userAgentData?.mobile ?? /Android|iPhone|iPad/.test(navigator.userAgent);
const $ = id => document.getElementById(id);
const board = $('board'), listEl = $('list'), menu = $('menu'), dialog = $('settings');
const notes = new Map();   // id → 付箋
const els = new Map();     // id → 貼ってある付箋の要素
let settings = { font: DEFAULT_FONT, size: FS_DEFAULT, color: 'yellow', colorMode: 'last', fixed: 'yellow', seq: 0, custom: [], onClose: 'ask', startList: true, kind: 'memo', mode: 'window' };
const windowMode = () => !PHONE && settings.mode === 'window';
let activeId = null, menuId = null, filter = 'all';
const openCards = new Set();

/* ---------- 小道具 ---------- */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
const num = (v, def) => Number.isFinite(v) ? v : def;
const pad = n => String(n).padStart(2, '0');
const fmt = t => { const d = new Date(t); return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const onBoard = () => [...notes.values()].filter(n => !n.peeled);
const peeled = () => [...notes.values()].filter(n => n.peeled);
const visible = n => !n.peeled && (SINGLE ? n.id === SINGLE : !windowMode());
const sizeOf = n => n.fs || settings.size;

/* 色は、用意した7色の名前か、自由に選んだ '#rrggbb' */
const isColor = c => typeof c === 'string' && (Object.hasOwn(COLORS, c) || /^#[0-9a-f]{6}$/.test(c));
const colorName = c => COLORS[c] || c;
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
function paint(e, cls, c) {
  const own = Object.hasOwn(COLORS, c);
  e.className = own ? `${cls} c-${c}`.trim() : cls;
  const v = own ? [0, 0, 0] : rgb(c), dark = 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2] < 140;
  const set = (k, x) => own ? e.style.removeProperty(k) : e.style.setProperty(k, x);
  set('--body', c); set('--head', `rgb(${v.map(x => Math.round(x * (dark ? 0.78 : 0.9))).join(' ')})`); set('--ink', dark ? '#fff' : '#1b1b1b');
}
/* 色順：用意した7色の順、その後ろに自由な色を色相の順 */
function colorRank(c) {
  const i = Object.keys(COLORS).indexOf(c); if (i >= 0) return [i, 0];
  const [r, g, b] = rgb(c), mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  return [99, !d ? 360 + mx : 60 * (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4)];
}
/* 新しい付箋の色 */
function nextColor(near) {
  const keys = Object.keys(COLORS), last = [...notes.values()].sort((a, b) => b.created - a.created)[0]?.color;
  if (settings.colorMode === 'fixed') return settings.fixed;
  if (settings.colorMode === 'random') { const k = keys.filter(c => c !== last); return k[Math.floor(Math.random() * k.length)]; }
  if (settings.colorMode === 'order') { const c = keys[settings.seq % keys.length]; settings.seq = (settings.seq + 1) % keys.length; saveSettings(); return c; }
  return near ? near.color : settings.color;
}
/* 色の見本のボタンを並べる。最後は自由に選べるカラーパレット */
function swatches(box, current, pick) {
  const button = c => {
    const b = el('button', '', c === current ? '✓' : ''); paint(b, 'swatch', c);
    b.title = colorName(c); b.setAttribute('aria-label', colorName(c)); b.setAttribute('aria-pressed', c === current);
    b.onclick = () => pick(c, true);
    return b;
  };
  const any = el('label', 'any', '好きな色…'), input = el('input');
  input.type = 'color';
  input.value = current.startsWith('#') ? current : { yellow: '#fff7d1', green: '#e4f9e0', pink: '#ffe4f1', purple: '#f2e6ff', blue: '#e2f1ff', gray: '#f3f2f1', charcoal: '#595959' }[current];
  input.oninput = () => pick(input.value, false);
  input.onchange = () => {
    settings.custom = [input.value, ...settings.custom.filter(c => c !== input.value)].slice(0, 7);
    pick(input.value, true);
  };
  any.prepend(input);
  const row = (...x) => { const r = el('div', 'swatches'); r.append(...x); return r; };
  box.replaceChildren(row(...Object.keys(COLORS).map(button)), ...(settings.custom.length ? [row(...settings.custom.map(button))] : []), any);
}
const openDialog = () => document.querySelector('dialog[open]');

function toast(msg, { action, run, error, key = msg } = {}) {
  for (const t of $('toasts').children) if (t.dataset.key === key) t.remove();
  const t = el('div', 'toast' + (error ? ' error' : '')), close = () => t.remove();
  t.dataset.key = key;
  t.append(el('span', '', msg));
  if (action) { const b = el('button', '', action); b.onclick = () => { close(); run(); }; t.append(b); }
  /* 設定画面は最前面に出るため、開いている間は通知もその中に入れて見えるようにする */
  (openDialog() || document.body).append($('toasts'));
  $('toasts').append(t);
  while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
  setTimeout(close, action || error ? 9000 : 4000);
}

/* ---------- 保存 ---------- */
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { toast('保存できませんでした。ブラウザの保存容量が足りないか、保存が禁止されています。大事な内容はtxtで保存してください', { error: true }); return false; }
}
const save = n => write(NOTE + n.id, n);
const saveSettings = () => write(SETTINGS, settings);

function parseNote(id, raw) {
  let o; try { o = JSON.parse(raw); } catch { return null; }
  if (!o || typeof o !== 'object' || typeof o.text !== 'string') return null;
  const now = Date.now();
  return {
    id, text: o.text, kind: o.kind === 'list' ? 'list' : 'memo', done: Array.isArray(o.done) ? o.done.filter(i => Number.isInteger(i) && i >= 0) : [], color: isColor(o.color) ? o.color : 'yellow',
    x: num(o.x, 20), y: num(o.y, 20), w: Math.max(MIN_W, num(o.w, DEF_W)), h: Math.max(MIN_H, num(o.h, DEF_H)), z: num(o.z, 1),
    fs: o.fs ? clamp(num(o.fs, FS_DEFAULT), FS_MIN, FS_MAX) : null, peeled: num(o.peeled, 0), win: parseWin(o.win), created: num(o.created, now), updated: num(o.updated, now)
  };
}
function parseWin(w) {
  if (!w || ![w.x, w.y, w.w, w.h].every(Number.isFinite)) return null;
  return { x: w.x, y: w.y, w: Math.max(100, w.w), h: Math.max(80, w.h), ...(w.outer ? { outer: true } : {}) };
}
function parseSettings(raw) {
  let o; try { o = JSON.parse(raw) || {}; } catch { o = {}; }
  settings = {
    font: typeof o.font === 'string' && o.font.trim() ? o.font.slice(0, 100) : DEFAULT_FONT,
    size: clamp(num(o.size, FS_DEFAULT), FS_MIN, FS_MAX), color: isColor(o.color) ? o.color : 'yellow',
    colorMode: ['order', 'random', 'fixed'].includes(o.colorMode) ? o.colorMode : 'last', fixed: isColor(o.fixed) ? o.fixed : 'yellow',
    seq: Number.isInteger(o.seq) && o.seq >= 0 ? o.seq : 0, custom: Array.isArray(o.custom) ? o.custom.filter(c => isColor(c) && c[0] === '#').slice(0, 7) : [],
    onClose: ['keep', 'close'].includes(o.onClose) ? o.onClose : 'ask', startList: o.startList !== false, kind: o.kind === 'list' ? 'list' : 'memo',
    mode: o.mode === 'board' ? 'board' : 'window'
  };
}
function load() {
  notes.clear();
  try {
    parseSettings(localStorage.getItem(SETTINGS));
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k.startsWith(NOTE)) continue;
      const n = parseNote(k.slice(NOTE.length), localStorage.getItem(k));
      if (n) notes.set(n.id, n);
    }
  } catch { toast('このブラウザでは保存機能が使えません。閉じると内容が消えます', { error: true }); }
}

/* ---------- 付箋の表示 ---------- */
function applyFont() {
  const esc = settings.font.replace(/[\\"]/g, '\\$&').replace(/[\n\r\f]/g, ' ');
  const s = document.documentElement.style;
  s.setProperty('--font', `"${esc}", "MS Gothic", "ＭＳ ゴシック", "Osaka-Mono", monospace`);
  s.setProperty('--size', settings.size + 'px');
}
/* 貼れる広さ。窓で表示している時はボードがないので、画面の広さで考える */
const area = () => board.clientWidth ? { w: board.clientWidth, h: board.clientHeight } : { w: screen.availWidth - 80, h: screen.availHeight - 100 };
/* ウィンドウが小さい時は見える所へ寄せて表示する。保存した位置は変えないので、広げれば元の場所に戻る */
function shown(n) {
  const { w: bw, h: bh } = area();
  const w = Math.min(n.w, Math.max(MIN_W, bw)), h = Math.min(n.h, Math.max(MIN_H, bh));
  return { w, h, x: clamp(n.x, 0, Math.max(0, bw - w)), y: clamp(n.y, 0, Math.max(0, bh - h)) };
}
function place(n) {
  const e = els.get(n.id); if (!e || SINGLE) return;
  const p = shown(n);
  Object.assign(e.style, { left: p.x + 'px', top: p.y + 'px', width: p.w + 'px', height: p.h + 'px', zIndex: '' });
}
function build(n) {
  const e = el('section', 'note'), head = el('div', 'note-head'), grip = el('div', 'grip'), ta = el('textarea'), sizer = el('div', 'sizer');
  const btn = (text, label, fn) => { const b = el('button', '', text); b.title = label; b.setAttribute('aria-label', label); b.onclick = fn; return b; };
  e.dataset.id = n.id;
  grip.tabIndex = 0; grip.setAttribute('role', 'group');
  grip.setAttribute('aria-label', '付箋の移動。矢印キーで移動、Shift+矢印キーで大きさを変更');
  const more = btn('⋯', '色・文字サイズ・保存', () => menuId === n.id ? closeMenu() : openMenu(n.id, more));
  more.dataset.menu = '1';
  const add = btn('＋', '新しい付箋', () => create({ near: notes.get(n.id) }));
  add.dataset.new = '1';
  head.append(add, grip, more, btn(SINGLE ? '剥がす' : '×', '剥がす（一覧に残ります）', () => peel(n.id)));
  if (SINGLE) { grip.removeAttribute('tabindex'); grip.removeAttribute('role'); grip.removeAttribute('aria-label'); more.before(btn('≡', '一覧（Alt+L）', openMain)); }
  ta.maxLength = MAX_CHARS; ta.spellcheck = false; ta.setAttribute('aria-label', '付箋の内容');
  /* textarea なので、貼り付けた文字の装飾は必ず落ちて文字だけになる */
  ta.addEventListener('beforeinput', ev => {
    const s = /^insertFrom(Paste|Drop)/.test(ev.inputType) && (ev.data ?? ev.dataTransfer?.getData('text/plain'));
    if (s && ta.value.length - (ta.selectionEnd - ta.selectionStart) + s.replace(/\r\n/g, '\n').length > MAX_CHARS) toast(`1枚に書けるのは${MAX_CHARS}文字までです。入りきらない分は貼り付けていません`, { error: true });
  });
  ta.addEventListener('input', () => { const m = notes.get(n.id); setText(m, ta.value); drawLines(m); renderList(); if (SINGLE) paintWindow(); });
  e.addEventListener('focusin', () => activate(n.id));
  e.addEventListener('pointerdown', () => activate(n.id));
  grip.addEventListener('pointerdown', ev => drag(ev, n.id, grip, (s, dx, dy) => ({ x: s.x + dx, y: s.y + dy })));
  sizer.addEventListener('pointerdown', ev => drag(ev, n.id, sizer, (s, dx, dy) => ({
    w: clamp(s.w + dx, MIN_W, Math.max(MIN_W, board.clientWidth - s.x)), h: clamp(s.h + dy, MIN_H, Math.max(MIN_H, board.clientHeight - s.y)) })));
  grip.addEventListener('keydown', ev => {
    const d = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[ev.key];
    if (!d || ev.ctrlKey || ev.altKey) return;
    ev.preventDefault();
    const m = notes.get(n.id), s = shown(m);
    Object.assign(m, s, ev.shiftKey ? { w: Math.max(MIN_W, s.w + d[0]), h: Math.max(MIN_H, s.h + d[1]) } : { x: s.x + d[0], y: s.y + d[1] });
    Object.assign(m, shown(m)); place(m); save(m);
  });
  const body = el('div', 'note-body'), lines = el('div', 'lines');
  body.append(ta, lines); bindLines(n.id, ta, lines);
  e.append(head, body, sizer);
  els.set(n.id, e);
  board.append(e);
}
function drag(ev, id, handle, move) {
  if (ev.button !== 0 || SINGLE) return;
  closeMenu();
  const start = shown(notes.get(id)), x0 = ev.clientX, y0 = ev.clientY;
  let moved = false;
  handle.setPointerCapture(ev.pointerId);
  const onMove = e => {
    const n = notes.get(id);
    if (!n || e.pointerId !== ev.pointerId) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (!moved && Math.hypot(dx, dy) < 3) return;
    moved = true;
    Object.assign(n, start, move(start, dx, dy));
    Object.assign(n, shown(n)); place(n);
  };
  const end = e => {
    if (e.pointerId !== ev.pointerId) return;
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.removeEventListener(t, end);
    handle.removeEventListener('pointermove', onMove);
    const n = notes.get(id);
    if (moved && n) save(n);
  };
  handle.addEventListener('pointermove', onMove);
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(t, end);
}
function renderNote(id) {
  const n = notes.get(id);
  if (!n || !visible(n)) {
    if (id === SINGLE && els.has(id) && !closing) closeSelf('この付箋は剥がされました');
    els.get(id)?.remove(); els.delete(id);
    if (activeId === id) activeId = null;
    if (menuId === id) closeMenu();
    return;
  }
  if (!els.has(id)) build(n);
  const e = els.get(id), ta = e.querySelector('textarea');
  paint(e, activeId === id ? 'note active' : 'note', n.color);
  if (ta.value !== n.text) ta.value = n.text;
  ta.parentElement.style.fontSize = n.fs ? n.fs + 'px' : '';
  drawLines(n);
  if (SINGLE) paintWindow();
  place(n);
}
/* 重なり順は z の小さい順に 1, 2, 3… と振り直す */
function stack() {
  onBoard().sort((a, b) => a.z - b.z || a.created - b.created).forEach((n, i) => { const e = els.get(n.id); if (e) e.style.zIndex = i + 1; });
}
const FULL_TEXT = `貼れるのは${MAX_BOARD}枚までです。使わない付箋を剥がしてください`;
function renderStatus() {
  const b = onBoard().length;
  $('count').textContent = `${b} / ${MAX_BOARD} 枚`;
  $('empty').hidden = b > 0;
  /* 上限まで貼っている間は、新しい付箋のボタンを押せなくする */
  const full = b >= MAX_BOARD;
  for (const x of document.querySelectorAll('[data-new]')) {
    x.dataset.title ??= x.title;
    x.disabled = full; x.title = full ? FULL_TEXT : x.dataset.title;
  }
}
function renderAll() {
  for (const id of new Set([...els.keys(), ...notes.keys()])) renderNote(id);
  stack(); renderStatus(); renderList();
}
function refresh(id) { renderNote(id); stack(); renderStatus(); renderList(); }

function activate(id) {
  if (activeId !== id) {
    els.get(activeId)?.classList.remove('active');
    activeId = id;
    els.get(id)?.classList.add('active');
  }
  const n = notes.get(id); if (!n || SINGLE) return;
  const top = Math.max(0, ...onBoard().filter(m => m !== n).map(m => m.z));
  if (n.z <= top) { n.z = top + 1; save(n); stack(); }
}
function deactivate() { els.get(activeId)?.classList.remove('active'); activeId = null; }
function focusNote(id) {
  if (id !== SINGLE && windowMode()) return void openNote(id);
  activate(id); els.get(id)?.querySelector('textarea').focus();
}

/* ---------- 付箋の操作 ---------- */
function boardFull() {
  if (onBoard().length < MAX_BOARD) return false;
  toast(FULL_TEXT, { error: true });
  return true;
}
function freeSpot(x, y) {
  const used = onBoard();
  for (let i = 0; i < MAX_BOARD; i++) {
    const p = shown({ x, y, w: DEF_W, h: DEF_H });
    if (!used.some(n => Math.abs(n.x - p.x) < 12 && Math.abs(n.y - p.y) < 12)) return p;
    x = p.x + 28; y = p.y + 28;
    if (x + DEF_W > area().w) x = 20 + i * 5;
    if (y + DEF_H > area().h) y = 20;
  }
  return shown({ x, y, w: DEF_W, h: DEF_H });
}
function create({ near, x, y } = {}) {
  if (boardFull()) return;
  const now = Date.now(), base = near && shown(near);
  const p = x != null ? shown({ x, y, w: DEF_W, h: DEF_H }) : freeSpot(base ? base.x + 28 : 24, base ? base.y + 28 : 24);
  const n = { id: now.toString(36) + Math.random().toString(36).slice(2, 7), text: '', kind: settings.kind, done: [], color: nextColor(near), x: p.x, y: p.y, w: DEF_W, h: DEF_H, z: 0, fs: null, peeled: 0, win: null, created: now, updated: now };
  if (SINGLE) n.win = { x: Math.round(screenX) + 32, y: Math.round(screenY) + 32, w: DEF_W, h: DEF_H };
  notes.set(n.id, n); save(n);
  refresh(n.id);
  focusNote(n.id);
}
function peel(id) {
  const n = notes.get(id); if (!n) return;
  if (!n.text.trim()) return void remove(id, true);   // 何も書いていない付箋は残さない
  if (peeled().length >= MAX_PEELED) return toast(`剥がした付箋は${MAX_PEELED}枚まで残せます。一覧で不要なものを削除してください`, { error: true, action: '一覧を開く', run: () => { if (SINGLE) return openMain(); setFilter('peeled'); toggleList(true); } });
  n.peeled = Date.now(); save(n); refresh(id);
  toast('剥がしました。一覧から見直せます', { action: '元に戻す', run: () => restick(id) });
}
function restick(id) {
  const n = notes.get(id);
  if (!n || !n.peeled || boardFull()) return;
  n.peeled = 0; save(n); refresh(id); focusNote(id);
}
function remove(id, silent) {
  const n = notes.get(id); if (!n) return;
  notes.delete(id); openCards.delete(id);
  try { localStorage.removeItem(NOTE + id); } catch { /* 保存できない環境 */ }
  refresh(id);
  if (!silent) toast('削除しました', { action: '元に戻す', run: () => {
    if (n.peeled ? peeled().length >= MAX_PEELED : onBoard().length >= MAX_BOARD) return toast('枚数の上限に達しているため、元に戻せません', { error: true });
    notes.set(id, n); save(n); refresh(id);
  } });
}
function setColor(id, color, done = true) {
  const n = notes.get(id); if (!n) return;
  n.color = color; save(n); refresh(id);
  if (done) { settings.color = color; saveSettings(); }   // 「直前と同じ色」の時に使う
}
/* 付箋を選んでいる時はその付箋だけ、選んでいない時は標準の文字サイズを変える。dir=0 は標準に戻す */
function zoom(dir, id = activeId) {
  const n = notes.get(id);
  if (n) {
    n.fs = dir ? clamp(sizeOf(n) + dir * FS_STEP, FS_MIN, FS_MAX) : null;
    save(n); renderNote(id); stack();
    if (menuId) $('menu-size').textContent = sizeOf(n);
    else toast(`この付箋の文字サイズ：${sizeOf(n)}`, { key: 'size' });
  } else {
    setSize(dir ? settings.size + dir * FS_STEP : FS_DEFAULT);
    toast(`標準の文字サイズ：${settings.size}`, { key: 'size' });
  }
}
function setSize(v) { settings.size = clamp(Math.round(v), FS_MIN, FS_MAX); saveSettings(); applyFont(); $('size').value = settings.size; }

/* ---------- 付箋のメニュー ---------- */
function openMenu(id, anchor) {
  const n = notes.get(id); menuId = id;
  swatches($('menu-colors'), n.color, (c, done) => { setColor(id, c, done); if (done) { closeMenu(); focusNote(id); } });
  for (const b of menu.querySelectorAll('[data-kind]')) b.setAttribute('aria-pressed', b.dataset.kind === n.kind);
  $('menu-size').textContent = sizeOf(n);
  menu.hidden = false;
  const a = anchor.getBoundingClientRect();
  menu.style.left = clamp(a.right - menu.offsetWidth, 4, innerWidth - menu.offsetWidth - 4) + 'px';
  menu.style.top = clamp(a.bottom + 2, 4, innerHeight - menu.offsetHeight - 4) + 'px';
  menu.querySelector('button').focus();
}
function closeMenu() { menu.hidden = true; menuId = null; }
menu.addEventListener('click', e => {
  const act = e.target.closest('[data-act]')?.dataset.act, kind = e.target.closest('[data-kind]')?.dataset.kind, id = menuId;
  if (kind) { setKind(id, kind); closeMenu(); focusNote(id); }
  if (act === 'smaller') zoom(-1, id);
  else if (act === 'larger') zoom(1, id);
  else if (act === 'reset') zoom(0, id);
  else if (act === 'save') { closeMenu(); saveOne(id); }
  else if (act === 'peel') { closeMenu(); peel(id); }
});
document.addEventListener('pointerdown', e => {
  if (menuId && !menu.contains(e.target) && !e.target.closest('[data-menu]')) closeMenu();
}, true);

/* ---------- 一覧 ---------- */
const stamp = n => n.peeled || n.updated;
function listed() {
  const q = $('search').value.trim().toLowerCase();
  return [...notes.values()].filter(n => (filter === 'all' || (filter === 'peeled') === !!n.peeled) && n.text.toLowerCase().includes(q)).sort((a, b) => stamp(b) - stamp(a));
}
function renderList() {
  if (listEl.hidden) return;
  const all = listed();
  $('btn-export').disabled = !all.length;
  const keep = $('cards').scrollTop;
  $('cards').replaceChildren(...all.map(n => {
    const c = el('article'), acts = el('div', 'card-acts');
    const act = (label, fn) => { const b = el('button', '', label); b.onclick = fn; acts.append(b); return b; };
    const text = cardText(n);
    paint(c, openCards.has(n.id) ? 'card open' : 'card', n.color);
    c.dataset.id = n.id;
    c.append(text, el('div', 'card-meta', n.peeled ? `${fmt(n.peeled)} に剥がした` : `貼付中・${fmt(n.updated)} 更新`), acts);
    if (n.peeled) {
      const b = act('貼り直す', () => restick(n.id));
      if (onBoard().length >= MAX_BOARD) { b.disabled = true; b.title = FULL_TEXT; }
    }
    else act(windowMode() ? '窓を開く' : 'この付箋へ', () => { if (matchMedia('(max-width: 640px)').matches) toggleList(false); focusNote(n.id); });
    if (n.text.split('\n').length > 6 || n.text.length > 120) {
      const b = act(openCards.has(n.id) ? 'たたむ' : '全文', () => {
        const open = !openCards.delete(n.id); if (open) openCards.add(n.id);
        c.classList.toggle('open', open); b.textContent = open ? 'たたむ' : '全文';
      });
    }
    act('txt保存', () => saveOne(n.id));
    if (n.peeled) act('削除', () => remove(n.id)); else act('剥がす', () => peel(n.id));
    return c;
  }));
  if (!all.length) $('cards').append(el('p', 'none', $('search').value.trim() ? '見つかりませんでした' : filter === 'peeled' ? '剥がした付箋はありません' : '付箋はありません'));
  $('cards').scrollTop = keep;
}
function setFilter(f) {
  filter = f;
  for (const b of document.querySelectorAll('[data-filter]')) b.setAttribute('aria-pressed', b.dataset.filter === f);
  renderList();
}
function toggleList(open = listEl.hidden) {
  if (SINGLE) return openMain();
  if (windowMode()) return $('search').focus();
  listEl.hidden = !open;
  $('btn-list').setAttribute('aria-expanded', open);
  renderList();
  if (open) $('search').focus(); else $('btn-list').focus();
}

/* ---------- txt保存 ---------- */
function download(name, text) {
  const url = URL.createObjectURL(new Blob([text.replace(/\r?\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }));
  const a = el('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const fileStamp = () => fmt(Date.now()).replace(/[/:]/g, '').replace(' ', '_');
function saveOne(id) {
  const n = notes.get(id); if (!n) return;
  if (!n.text.trim()) return toast('何も書かれていないため、保存しませんでした');
  const title = [...n.text.trim().split('\n')[0].replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim()].slice(0, 30).join('').replace(/[. ]+$/, '');
  download(`付箋_${title || '無題'}_${fileStamp()}.txt`, toTxt(n));
}
function saveListed() {
  const all = listed().filter(n => n.text.trim());
  if (!all.length) return toast('保存する内容がありません');
  download(`付箋_${all.length}枚_${fileStamp()}.txt`, all.map((n, i) =>
    `==== ${i + 1}/${all.length} ${n.peeled ? `剥がした付箋（${fmt(n.peeled)}）` : `貼付中（${fmt(n.updated)} 更新）`} ====\n${toTxt(n)}\n`).join('\n'));
}

/* ---------- 設定 ---------- */
let fontNames = null;
function installed(name) {
  const c = installed.c ||= document.createElement('canvas').getContext('2d'), s = 'mmiiWWあ永0';
  return ['monospace', 'serif', 'sans-serif'].some(g => { c.font = `40px ${g}`; const w = c.measureText(s).width; c.font = `40px "${name}", ${g}`; return c.measureText(s).width !== w; });
}
function fillFonts() {
  fontNames ||= FONTS.filter(f => f === DEFAULT_FONT || installed(f));
  const names = fontNames.includes(settings.font) ? fontNames : [settings.font, ...fontNames];
  $('font').replaceChildren(...names.map(f => new Option(f === DEFAULT_FONT ? 'MS ゴシック（標準）' : f, f)));
  $('font').value = settings.font;
}
function setFont(f) { settings.font = f; saveSettings(); applyFont(); fillFonts(); }
$('font').onchange = e => setFont(e.target.value);
$('font-load').hidden = !('queryLocalFonts' in window);
$('font-load').onclick = async () => {
  try {
    const got = [...new Set((await window.queryLocalFonts()).map(f => f.family))];
    if (!got.length) return toast('フォントを読み込めませんでした。フォント名を直接入力してください', { error: true });
    fontNames = [DEFAULT_FONT, ...got.filter(f => f !== DEFAULT_FONT).sort((a, b) => a.localeCompare(b, 'ja'))];
    fillFonts(); $('font').focus();
    toast(`${fontNames.length}種類のフォントから選べます`);
  } catch { toast('フォントの読み込みが許可されませんでした。フォント名の直接入力は使えます', { error: true }); }
};
const applyName = () => {
  const f = $('font-name').value.trim(); if (!f) return;
  if (!installed(f.replace(/["\\]/g, ''))) toast(`「${f}」がPCに見つかりません。見つからない間は標準のフォントで表示します`, { error: true });
  setFont(f); $('font-name').value = '';
};
$('font-apply').onclick = applyName;
$('font-name').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); applyName(); } };
Object.assign($('size'), { min: FS_MIN, max: FS_MAX });
$('size').onchange = e => setSize(Number(e.target.value) || FS_DEFAULT);
$('limits').textContent = `貼れるのは${MAX_BOARD}枚、剥がした付箋は${MAX_PEELED}枚、1枚${MAX_CHARS}文字までです。内容はこのブラウザの中だけに保存し、外部には送りません。閲覧データを消すと付箋も消えます。`;
$('btn-settings').onclick = () => { closeMenu(); fillFonts(); $('size').value = settings.size; showColorMode();
  $('on-close').value = settings.onClose; $('start-list').checked = settings.startList; $('new-kind').value = settings.kind;
  dialog.showModal(); };
function showColorMode() {
  $('color-mode').value = settings.colorMode;
  $('fixed-color').hidden = settings.colorMode !== 'fixed';
  swatches($('fixed-color'), settings.fixed, (c, done) => { settings.fixed = c; if (done) { saveSettings(); showColorMode(); } });
}
$('new-kind').onchange = e => { settings.kind = e.target.value; saveSettings(); };
$('on-close').onchange = e => { settings.onClose = e.target.value; saveSettings(); };
$('start-list').onchange = e => { settings.startList = e.target.checked; saveSettings(); };
$('color-mode').onchange = e => { settings.colorMode = e.target.value; settings.seq = 0; saveSettings(); showColorMode(); };
for (const d of document.querySelectorAll('dialog')) d.addEventListener('close', () => document.body.append($('toasts')));
$('settings-close').onclick = () => dialog.close();
dialog.onclick = e => { if (e.target === dialog) { const r = dialog.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close(); } };

/* ---------- 画面全体 ---------- */
$('btn-new').onclick = () => create();
$('btn-list').onclick = () => toggleList();
$('list-close').onclick = () => toggleList(false);
$('btn-export').onclick = saveListed;
$('search').oninput = renderList;
document.querySelector('.filters').onclick = e => { const f = e.target.dataset.filter; if (f) setFilter(f); };
board.addEventListener('pointerdown', e => { if (e.target === board) { deactivate(); document.activeElement?.blur(); } });
board.addEventListener('dblclick', e => { if (e.target === board) { const r = board.getBoundingClientRect(); create({ x: e.clientX - r.left - 40, y: e.clientY - r.top - 15 }); } });
new ResizeObserver(() => { for (const n of onBoard()) place(n); stack(); }).observe(board);

document.addEventListener('keydown', e => {
  if (e.isComposing) return;
  const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
  if (mod) {
    /* 日本語配列は「;」が＋のキー。Shift+「-」は「=」になるため、先に「-」のキーかどうかを見る */
    const minus = e.code === 'Minus' || e.code === 'NumpadSubtract' || e.key === '-';
    const plus = !minus && (['+', '=', ';'].includes(e.key) || e.code === 'NumpadAdd');
    if (minus || plus) { e.preventDefault(); zoom(minus ? -1 : 1); }
    /* 通常のブラウザでは Ctrl+N が予約されていて届かない。インストールしたアプリの窓だけで働く */
    else if (e.code === 'KeyN' && !e.shiftKey) { e.preventDefault(); if (!openDialog()) create(); }
    else if (e.key === '0') { e.preventDefault(); zoom(0); }
    else if (e.key.toLowerCase() === 's' && !e.shiftKey) { e.preventDefault(); if (activeId) saveOne(activeId); else toast('保存する付箋を選んでください'); }
  } else if (e.altKey && !e.ctrlKey && !openDialog() && e.code === 'KeyN') { e.preventDefault(); create(); }
  else if (e.altKey && !e.ctrlKey && !openDialog() && e.code === 'KeyL') { e.preventDefault(); toggleList(); }
  else if (e.key === 'Escape' && !openDialog()) {
    if (menuId) { const id = menuId; closeMenu(); focusNote(id); }
    else if (!listEl.hidden && listEl.contains(document.activeElement)) toggleList(false);
  }
});

/* 別のウィンドウでの変更を取り込む */
window.addEventListener('storage', e => {
  if (e.storageArea !== localStorage) return;
  if (e.key === null) { load(); applyFont(); renderAll(); }
  else if (e.key === SETTINGS) {
    const mode = windowMode();
    parseSettings(e.newValue); applyFont();
    if (mode !== windowMode()) { if (SINGLE) closeSelf('ボード表示に切り替えられました'); else applyMode(); }
  }
  else if (e.key.startsWith(NOTE)) {
    const id = e.key.slice(NOTE.length), n = e.newValue && parseNote(id, e.newValue);
    const old = notes.get(id);
    if (n) notes.set(id, n); else notes.delete(id);
    refresh(id);
    if (id === SINGLE && n) onRemoteNote(old, n);
  }
});

/* ---------- PWA ---------- */
let installEvent = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; $('btn-install').hidden = false; });
window.addEventListener('appinstalled', () => { $('btn-install').hidden = true; });
$('btn-install').onclick = async () => { if (!installEvent) return; $('btn-install').hidden = true; await installEvent.prompt(); installEvent = null; };
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* file:// などでは使えないだけなので、そのまま動かす */ });

load(); applyFont();
document.body.classList.toggle('single', !!SINGLE);
/* 続きは windows.js が、窓の種類に合わせて表示を始める */

'use strict';
/* 付箋の整列。計算（layout）は四角形を返すだけで、窓とボードの違いは applyLayout で吸収する */
const arr = { method: 'cascade', order: 'pos', cols: 3, rows: 2, same: false, from: [0, 0], to: [0, 0], picked: new Set() };
const arrangeDlg = $('arrange');
let undoLayout = null;

/* 並べる範囲。窓は一覧の窓があるモニターの作業領域、ボードは今見えている広さ */
const field = () => windowMode()
  ? { x: screen.availLeft || 0, y: screen.availTop || 0, w: screen.availWidth, h: screen.availHeight, gap: 0 }
  : { x: 0, y: 0, w: board.clientWidth, h: board.clientHeight, gap: 8 };
const rectOf = n => windowMode() ? winRect(n) : shown(n);
const ORDERS = {
  pos: (a, b) => { const p = rectOf(a), q = rectOf(b); return p.y - q.y || p.x - q.x; },
  color: (a, b) => { const p = colorRank(a.color), q = colorRank(b.color); return p[0] - q[0] || p[1] - q[1] || a.created - b.created; },
  new: (a, b) => b.created - a.created,
  old: (a, b) => a.created - b.created
};
const targets = () => onBoard().filter(n => arr.picked.has(n.id)).sort(ORDERS[arr.order]);

/* 範囲 r を cols 列で n 枚に分ける。最後の行が半端な時は、その行を広げて埋める */
function split(r, n, cols, gap) {
  const rows = Math.ceil(n / cols), out = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols), inRow = row === rows - 1 ? n - row * cols : cols, col = i % cols;
    const x0 = Math.round(r.x + r.w * col / inRow), x1 = Math.round(r.x + r.w * (col + 1) / inRow);
    const y0 = Math.round(r.y + r.h * row / rows), y1 = Math.round(r.y + r.h * (row + 1) / rows);
    out.push({ x: x0 + gap / 2, y: y0 + gap / 2, w: x1 - x0 - gap, h: y1 - y0 - gap });
  }
  return out;
}
/* いちばん細長い1枚が、なるべく正方形に近くなる列数を選ぶ */
function tile(r, n, gap) {
  let best = 1, score = Infinity;
  for (let c = 1; c <= n; c++) {
    const rows = Math.ceil(n / c), long = k => Math.abs(Math.log((r.w / k) / (r.h / rows) / 1.1));
    const s = Math.max(long(c), long(n - (rows - 1) * c));
    if (s < score) { score = s; best = c; }
  }
  return split(r, n, best, gap);
}
function region(f) {
  const [c0, c1] = [arr.from[0], arr.to[0]].sort((a, b) => a - b), [r0, r1] = [arr.from[1], arr.to[1]].sort((a, b) => a - b);
  const x = Math.round(f.w * c0 / arr.cols), y = Math.round(f.h * r0 / arr.rows);
  return { x: f.x + x, y: f.y + y, w: Math.round(f.w * (c1 + 1) / arr.cols) - x, h: Math.round(f.h * (r1 + 1) / arr.rows) - y, cols: c1 - c0 + 1, rows: r1 - r0 + 1, c0, c1, r0, r1 };
}
function layout(list, f = field()) {
  if (!list.length) return [];
  if (arr.method === 'tile') return tile(f, list.length, f.gap);
  if (arr.method === 'grid') {
    const r = region(f);   // マスの数と枚数が同じなら、1マスに1枚ずつ
    return list.length === r.cols * r.rows ? split(r, list.length, r.cols, f.gap) : tile(r, list.length, f.gap);
  }
  /* 重ねる：上の帯が見えるだけずらす。下か右に届いたら、少し右の上端から続ける */
  const step = windowMode() ? 40 : 34; let run = 0, k = 0;
  return list.map(n => {
    const { w, h } = arr.same ? { w: DEF_W, h: DEF_H } : rectOf(n);
    if (k && (16 + k * step + h > f.h || 16 + run * 150 + k * step + w > f.w)) { run++; k = 0; }
    const x = clamp(16 + run * 150 + k * step, 0, Math.max(0, f.w - w)), y = clamp(16 + k * step, 0, Math.max(0, f.h - h));
    k++;
    return { x: f.x + x, y: f.y + y, w, h, keep: true };
  });
}

/* 窓の時は n.win を書き換えて保存すると、付箋の窓が自分で動く（windows.js の onRemoteNote） */
async function applyLayout() {
  const list = targets(); if (!list.length) return;
  const rects = layout(list), top = Math.max(0, ...onBoard().map(n => n.z));
  undoLayout = list.map(n => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h, z: n.z, win: windowMode() ? { ...winRect(n) } : n.win }));
  list.forEach((n, i) => {
    const r = rects[i];
    if (windowMode()) n.win = { x: r.x, y: r.y, w: r.w, h: r.h, ...(r.keep ? {} : { outer: true }) };
    else Object.assign(n, { x: r.x, y: r.y, w: Math.max(MIN_W, r.w), h: Math.max(MIN_H, r.h) });
    n.z = top + 1 + i; save(n);
  });
  arrangeDlg.close();
  await showLayout(list);
  toast(`${list.length}枚を整列しました`, { action: '元に戻す', run: revertLayout });
}
async function revertLayout() {
  if (!undoLayout) return;
  const list = [];
  for (const { id, ...old } of undoLayout) { const n = notes.get(id); if (n && !n.peeled) { Object.assign(n, old); save(n); list.push(n); } }
  undoLayout = null;
  arrangeDlg.close();
  await showLayout(list.sort((a, b) => a.z - b.z));
  toast('整列する前の位置に戻しました');
}
async function showLayout(list) {
  if (!windowMode()) return renderAll();
  /* 開いている窓は順に前面へ出して重なりをそろえ、閉じている付箋は開く */
  const opened = await openIds();
  for (const n of list) {
    const w = handles.get(n.id);
    if (w && !w.closed) w.focus();
    else if (!opened.has(n.id) && !popup(n)) { showUnopened(); break; }
  }
  renderList();
}

/* ---------- 画面 ---------- */
function drawArrange() {
  const all = onBoard().sort(ORDERS[arr.order]), list = targets(), f = field();
  /* 色ごとの選択。押すと、その色だけをまとめて入れたり外したりする */
  $('arr-colors').replaceChildren(...[...new Set(all.map(n => n.color))].sort((a, b) => colorRank(a)[0] - colorRank(b)[0] || colorRank(a)[1] - colorRank(b)[1]).map(c => {
    const same = all.filter(n => n.color === c), on = same.every(n => arr.picked.has(n.id));
    const b = el('button', '', `${on ? '✓ ' : ''}${same.length}枚`);
    paint(b, '', c);
    b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', `${colorName(c)} ${same.length}枚`); b.title = colorName(c);
    b.onclick = () => { for (const n of same) on ? arr.picked.delete(n.id) : arr.picked.add(n.id); drawArrange(); };
    return b;
  }));
  $('arr-notes').replaceChildren(...all.map(n => {
    const l = el('label'), c = el('input');
    c.type = 'checkbox'; c.checked = arr.picked.has(n.id);
    c.onchange = () => { c.checked ? arr.picked.add(n.id) : arr.picked.delete(n.id); drawArrange(); $('arr-notes').querySelector(`[data-id="${n.id}"]`)?.focus(); };
    c.dataset.id = n.id;
    paint(l, '', n.color);
    l.append(c, el('span', '', n.text.trim().split('\n')[0] || '（空の付箋）'));
    return l;
  }));
  for (const r of document.querySelectorAll('[name=arr-method]')) r.checked = r.value === arr.method;
  $('arr-order').value = arr.order;
  $('arr-same').checked = arr.same; $('arr-same').parentElement.hidden = arr.method !== 'cascade';
  $('arr-grid').hidden = arr.method !== 'grid';
  $('arr-cols').value = arr.cols; $('arr-rows').value = arr.rows;
  /* 見本。マス目の時は、ここで場所も選ぶ */
  const box = $('arr-box'), W = 300, k = W / f.w;
  box.style.width = W + 'px'; box.style.height = Math.round(f.h * k) + 'px';
  const parts = [];
  if (arr.method === 'grid') {
    const g = region(f);
    for (let r = 0; r < arr.rows; r++) for (let c = 0; c < arr.cols; c++) {
      const b = el('button', 'cell'), on = c >= g.c0 && c <= g.c1 && r >= g.r0 && r <= g.r1;
      b.dataset.cell = `${c},${r}`; b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', `左から${c + 1}、上から${r + 1}のマス`);
      Object.assign(b.style, { left: 100 * c / arr.cols + '%', top: 100 * r / arr.rows + '%', width: 100 / arr.cols + '%', height: 100 / arr.rows + '%' });
      parts.push(b);
    }
  }
  layout(list, f).forEach((r, i) => {
    const d = el('i'); paint(d, '', list[i].color);
    Object.assign(d.style, { left: (r.x - f.x) * k + 'px', top: (r.y - f.y) * k + 'px', width: r.w * k + 'px', height: r.h * k + 'px' });
    parts.push(d);
  });
  box.replaceChildren(...parts);
  $('arr-go').disabled = !list.length;
  $('arr-go').textContent = list.length ? `${list.length}枚を整列` : '付箋を選んでください';
  $('arr-undo').disabled = !undoLayout;
}
let cellDrag = false;
const cellAt = e => document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-cell]')?.dataset.cell.split(',').map(Number);
$('arr-box').addEventListener('pointerdown', e => {
  const c = cellAt(e); if (!c || e.button !== 0) return;
  e.preventDefault(); cellDrag = true;
  if (!e.shiftKey) arr.from = c;
  arr.to = c; drawArrange();
});
$('arr-box').addEventListener('pointermove', e => {
  const c = cellDrag && cellAt(e);
  if (c && (c[0] !== arr.to[0] || c[1] !== arr.to[1])) { arr.to = c; drawArrange(); }
});
for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, () => { cellDrag = false; });
/* キーボード：Enter・Spaceでマスを選び、Shift+Enterで範囲を広げる */
$('arr-box').addEventListener('keydown', e => {
  const key = e.target.dataset.cell; if (!key || (e.key !== 'Enter' && e.key !== ' ')) return;
  e.preventDefault();
  const c = key.split(',').map(Number);
  if (!e.shiftKey) arr.from = c;
  arr.to = c; drawArrange(); $('arr-box').querySelector(`[data-cell="${key}"]`).focus();
});
for (const r of document.querySelectorAll('[name=arr-method]')) r.onchange = () => { arr.method = r.value; drawArrange(); };
$('arr-same').onchange = e => { arr.same = e.target.checked; drawArrange(); };
$('arr-order').onchange = e => { arr.order = e.target.value; drawArrange(); };
for (const [id, key, i] of [['arr-cols', 'cols', 0], ['arr-rows', 'rows', 1]]) $(id).onchange = e => {
  arr[key] = clamp(Math.round(Number(e.target.value)) || 1, 1, 8);
  arr.from[i] = Math.min(arr.from[i], arr[key] - 1); arr.to[i] = Math.min(arr.to[i], arr[key] - 1);
  drawArrange();
};
$('arr-all').onclick = () => { for (const n of onBoard()) arr.picked.add(n.id); drawArrange(); };
$('arr-none').onclick = () => { arr.picked.clear(); drawArrange(); };
$('arr-go').onclick = applyLayout;
$('arr-undo').onclick = revertLayout;
$('arr-close').onclick = () => arrangeDlg.close();
$('btn-arrange').onclick = () => {
  if (!onBoard().length) return toast('貼ってある付箋がありません');
  closeMenu(); arr.picked = new Set(onBoard().map(n => n.id));
  $('arr-where').textContent = windowMode() ? '一覧の窓があるモニターに並べます。' : '今見えているボードの範囲に並べます。';
  drawArrange(); arrangeDlg.showModal();
};

'use strict';
/* 色の管理。同じ色の付箋（貼付中・剥がした の両方）をまとめて変更・削除する */
const colorsDlg = $('colors');
let editing = null, asking = null;   // 色を選んでいる行・削除を確かめている行

const ofColor = c => [...notes.values()].filter(n => n.color === c);
const countText = list => {
  const b = list.filter(n => !n.peeled).length, p = list.length - b;
  return [b && `貼付中 ${b}枚`, p && `剥がした ${p}枚`].filter(Boolean).join('・') || '使っていません';
};
const pickSettings = () => ({ color: settings.color, fixed: settings.fixed, custom: [...settings.custom] });
/* 色 a がなくなる時に、候補と「次の付箋の色」からも外す */
function dropColor(a, to) {
  settings.custom = settings.custom.filter(c => c !== a);
  if (settings.color === a) settings.color = to;
  if (settings.fixed === a) settings.fixed = to;
}
function doneColors(msg, undo) {
  editing = asking = null;
  renderAll(); drawColors();
  toast(msg, { action: '元に戻す', key: 'colors', run: () => { undo(); renderAll(); drawColors(); } });
}
function changeColor(a, b, before) {
  const list = ofColor(a);
  for (const n of list) { n.color = b; save(n); }
  if (a[0] === '#') dropColor(a, b);
  saveSettings();
  doneColors(list.length ? `${list.length}枚の色を変えました` : '色を変えました', () => {
    for (const { id } of list) { const n = notes.get(id); if (n && n.color === b) { n.color = a; save(n); } }
    Object.assign(settings, before); saveSettings();
  });
}
function deleteColor(a) {
  const list = ofColor(a), before = pickSettings();
  for (const n of list) {
    notes.delete(n.id); openCards.delete(n.id);
    try { localStorage.removeItem(NOTE + n.id); } catch { /* 保存できない環境 */ }
  }
  if (a[0] === '#') { dropColor(a, 'yellow'); saveSettings(); }
  doneColors(list.length ? `${list.length}枚の付箋を削除しました` : '色を消しました', () => {
    const p = list.filter(n => n.peeled).length;
    if (onBoard().length + list.length - p > MAX_BOARD || peeled().length + p > MAX_PEELED) return toast('枚数の上限を超えるため、元に戻せません', { error: true });
    for (const n of list) { notes.set(n.id, n); save(n); }
    Object.assign(settings, before); saveSettings();
    if (windowMode() && list.length > p) openAll();
  });
}

function drawColors() {
  if (!colorsDlg.open) return;
  const all = [...new Set([...Object.keys(COLORS), ...settings.custom, ...[...notes.values()].map(n => n.color)])]
    .sort((a, b) => colorRank(a)[0] - colorRank(b)[0] || colorRank(a)[1] - colorRank(b)[1]);
  $('color-rows').replaceChildren(...all.map(c => {
    const list = ofColor(c), own = c[0] === '#', row = el('div', 'color-row'), head = el('div', 'color-head'), chip = el('span', '', `${list.length}枚`);
    const act = (label, fn, cls = '') => { const b = el('button', cls, label); b.onclick = fn; b.setAttribute('aria-label', `${colorName(c)}：${label}`); return b; };
    paint(chip, 'chip', c);
    row.dataset.color = c;
    const text = el('span', 'color-text'); text.append(el('b', '', colorName(c)), el('small', '', countText(list)));
    head.append(chip, text);
    if (list.length || own) head.append(act('色を変える', () => { editing = editing === c ? null : c; asking = null; drawColors(); }));
    if (list.length) head.append(act('付箋を削除', () => { asking = asking === c ? null : c; editing = null; drawColors(); }));
    else if (own) head.append(act('色を消す', () => deleteColor(c)));
    row.append(head);
    if (editing === c) {
      const box = el('div', 'palette'), before = pickSettings();
      swatches(box, c, (to, done) => {
        if (!done) return;
        if (to === c) { editing = null; return drawColors(); }
        changeColor(c, to, before);
      });
      row.append(el('p', 'hint', list.length ? '変更後の色を選ぶと、この色の付箋がすべて変わります。' : '変更後の色を選んでください。'), box);
    }
    if (asking === c) {
      const p = el('div', 'ask'); p.append(el('span', '', `この色の付箋${list.length}枚（${countText(list)}）を、内容ごと削除しますか？`),
        act('削除する', () => deleteColor(c), 'danger'), act('やめる', () => { asking = null; drawColors(); }));
      row.append(p);
    }
    return row;
  }));
}
$('btn-colors').onclick = () => { closeMenu(); editing = asking = null; colorsDlg.showModal(); drawColors(); };
$('colors-close').onclick = () => colorsDlg.close();
/* 別の窓での変更を枚数に反映する。選んでいる途中の行は壊さない */
window.addEventListener('storage', e => { if (e.key?.startsWith(PREFIX) && !editing && !asking) drawColors(); });

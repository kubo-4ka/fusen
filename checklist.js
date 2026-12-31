'use strict';
/* リスト形式。本文はメモと同じ1つの文字列で、1行を1項目とみなす。チェックは n.done に行番号で持つ。
 * 入力欄（textarea）の文字を透明にし、同じ位置に重ねた .lines が、チェックボックスと取り消し線付きの文字を描く。
 * 編集はすべて textarea が受けるので、複数行の選択・貼り付け・元に戻す・日本語入力がメモと同じように使える */

/* 本文が old から text に変わった時に、チェックを同じ項目へ付け替える。
 * 前後の変わっていない行を合わせ、間の行は上から順に対応させる */
function moveDone(old, text, done) {
  if (!done.length) return [];
  const a = old.split('\n'), b = text.split('\n');
  let p = 0, s = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const out = [];
  for (const i of done) {
    if (i < p) out.push(i);
    else if (i >= a.length - s) out.push(i + b.length - a.length);
    else if (i < b.length - s && b[i].trim()) out.push(i);
  }
  return out;
}
function setText(n, text) { n.done = moveDone(n.text, text, n.done); n.text = text; n.updated = Date.now(); save(n); }

/* rows の行のチェックを付け外しする。1つでも付いていない行があれば、全部付ける */
function toggleDone(id, rows) {
  const n = notes.get(id), lines = n.text.split('\n'), set = new Set(n.done);
  rows = rows.filter(i => lines[i]?.trim()); if (!rows.length) return;
  const on = rows.some(i => !set.has(i));
  for (const i of rows) on ? set.add(i) : set.delete(i);
  n.done = [...set].sort((a, b) => a - b); n.updated = Date.now();
  save(n); drawLines(n); renderList();
}
function setKind(id, kind) {
  const n = notes.get(id); if (!n || n.kind === kind) return;
  n.kind = kind; save(n); refresh(id);
}

function drawLines(n) {
  const e = els.get(n.id); if (!e) return;
  const box = e.querySelector('.lines'), ta = e.querySelector('textarea'), list = n.kind === 'list';
  e.querySelector('.note-body').classList.toggle('list', list);
  if (!list) return box.replaceChildren();
  const done = new Set(n.done);
  box.replaceChildren(...n.text.split('\n').map((t, i) => {
    const d = el('div', done.has(i) ? 'line done' : 'line');
    if (t.trim() || !n.text) {   // 空の行には付けない。何も書いていない時だけ、書く場所の目印に1つ出す
      const c = el('input'); c.type = 'checkbox'; c.checked = done.has(i); c.disabled = !n.text; c.tabIndex = -1;
      c.setAttribute('aria-label', t || '1つ目の項目');
      c.onmousedown = ev => ev.preventDefault();   // 書いている途中の位置を失わないように
      c.onchange = () => toggleDone(n.id, [i]);
      d.append(c);
    }
    d.append(el('span', '', t));
    return d;
  }));
  box.scrollTop = ta.scrollTop;
}
function bindLines(id, ta, box) {
  ta.addEventListener('scroll', () => { box.scrollTop = ta.scrollTop; });
  /* 変換中は、下線や候補が見えるように入力欄の文字の方を見せる */
  ta.addEventListener('compositionstart', () => ta.parentElement.classList.add('composing'));
  ta.addEventListener('compositionend', () => ta.parentElement.classList.remove('composing'));
  ta.addEventListener('keydown', ev => {
    if (ev.key !== 'Enter' || !ev.ctrlKey || ev.isComposing || notes.get(id)?.kind !== 'list') return;
    ev.preventDefault();
    const row = pos => ta.value.slice(0, pos).split('\n').length - 1, from = row(ta.selectionStart), to = row(ta.selectionEnd);
    toggleDone(id, Array.from({ length: to - from + 1 }, (_, k) => from + k));
  });
}

/* txt保存：リストは行の頭に [ ] か [x] を付ける */
function toTxt(n) {
  if (n.kind !== 'list') return n.text;
  return n.text.split('\n').map((t, i) => t.trim() ? `${n.done.includes(i) ? '[x]' : '[ ]'} ${t}` : t).join('\n');
}
/* 一覧のカードの中身 */
function cardText(n) {
  const box = el('div', 'card-text', n.kind === 'list' && n.text ? null : n.text || '（空の付箋）');
  if (!box.textContent) n.text.split('\n').forEach((t, i) => {
    const on = n.done.includes(i), d = el('div', on ? 'done' : '');
    d.append(t.trim() ? (on ? '☑ ' : '☐ ') : '\u200b', el('span', '', t)); box.append(d);
  });
  return box;
}

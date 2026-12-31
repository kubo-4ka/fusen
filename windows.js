'use strict';
/* 付箋1枚を1つの窓で開く仕組み。app.js の後に読み込む。
 * - 一覧の窓：index.html　付箋の窓：index.html?note=<id>
 * - 開いている付箋の窓は、自分の名前の Web Locks を持ち続ける。これで二重に開くのを防ぐ
 * - 窓の名前・ロックの名前も同じドメインの他アプリと共有なので 'fusen.' で始める */
const lockName = id => NOTE + id;
const handles = new Map();   // この画面から開いた窓

async function openIds() {
  /* 開いた直後の窓はまだロックを取っていないので、この画面から開いた窓も数える */
  const ids = new Set([...handles].filter(([, w]) => !w.closed).map(([id]) => id));
  try {
    for (const l of (await navigator.locks.query()).held) if (l.name.startsWith(NOTE)) ids.add(l.name.slice(NOTE.length));
  } catch { /* ファイルを直接開いた時などは使えないことがある */ }
  return ids;
}
/* 窓の位置と大きさ。まだ窓で開いたことがない付箋は、ボードでの位置を画面の位置に読み替える */
function winRect(n) {
  const sx = screen.availLeft || 0, sy = screen.availTop || 0;
  return n.win || { x: Math.round(sx + 40 + clamp(n.x, 0, Math.max(0, screen.availWidth - n.w - 80))), y: Math.round(sy + 40 + clamp(n.y, 0, Math.max(0, screen.availHeight - n.h - 100))), w: Math.round(n.w), h: Math.round(n.h) };
}
function popup(n) {
  const r = winRect(n);
  const w = window.open('index.html?note=' + encodeURIComponent(n.id), lockName(n.id), `popup,left=${r.x},top=${r.y},width=${r.w},height=${r.h}`);
  if (w) handles.set(n.id, w);
  return w;
}
/* 1枚を開く。もう開いていれば前面に出す。前面に出せない時は開き直す（古い方は自分で閉じる） */
async function openNote(id) {
  const n = notes.get(id); if (!n || n.peeled) return;
  const w = handles.get(id);
  if (w && !w.closed) return w.focus();
  if (popup(n)) checkUnopened(); else showUnopened();
}
/* 貼ってある付箋のうち、開いていないものをすべて開く。ポップアップの許可がないと途中で止まる */
async function openAll() {
  const opened = await openIds();
  let count = 0;
  for (const n of onBoard().sort((a, b) => a.z - b.z || a.created - b.created)) {
    if (opened.has(n.id)) continue;
    if (!popup(n)) { showUnopened(); return 0; }
    count++;
  }
  $('blocked').hidden = true;
  return count;   // 新しく開いた枚数（途中で止められたら 0）
}
/* 付箋の窓をすべて閉じる（剥がさない）。一覧を開き直した後などで窓を直接つかめない分は、合図を送って自分で閉じてもらう */
const channel = 'BroadcastChannel' in window ? new BroadcastChannel(PREFIX + 'windows') : null;
if (channel && SINGLE) channel.onmessage = e => {
  if (e.data === 'close') window.close();
  else if (e.data === 'main-closed') onMainClosed();
  else if (e.data === 'main-open' || e.data === 'keep') $('ask-close').hidden = true;
};
async function closeAll() {
  const n = (await openIds()).size;
  if (!n) return toast('開いている付箋の窓はありません');
  channel?.postMessage('close');
  for (const w of handles.values()) if (!w.closed) w.close();
  handles.clear();
  $('blocked').hidden = true;
  toast(`${n}枚の窓を閉じました。付箋は貼ったままです`, { action: '開き直す', run: openAll });
}
async function showUnopened() {
  const opened = await openIds(), rest = onBoard().filter(n => !opened.has(n.id)).length;
  $('blocked').hidden = !rest || !windowMode();
  $('blocked-count').textContent = `${rest}枚の付箋を開けていません。`;
}
/* 開いた窓がロックを取るまで少し待ってから、案内の枚数を数え直す */
function checkUnopened() { if (!$('blocked').hidden) setTimeout(() => { if (!$('blocked').hidden) showUnopened(); }, 1500); }

/* 一覧の窓を前面に出す。opener.focus() では最小化した窓が戻らないため、名前で呼び出す。
 * 一覧が閉じられているか、呼び出せない関係にある時は、空の窓が開くのでそこに一覧を表示する */
const MAIN = PREFIX + 'main';
function openMain() {
  const w = window.open('', MAIN, 'popup,width=640,height=600');
  if (!w) return toast('一覧の窓を開けませんでした。ポップアップを許可してください', { error: true });
  try { if (w.location.href === 'about:blank') w.location.replace(new URL('index.html?list', location.href).href); } catch { /* ファイルを直接開いた時は中を見られないが、一覧は表示されている */ }
  w.focus();
}
function closeSelf(msg) {
  closing = true;
  window.close();
  setTimeout(() => { document.body.replaceChildren(el('p', 'none', msg + '。この窓は閉じてください。')); }, 300);
}

/* ---------- 一覧の窓の開閉 ----------
 * 窓を閉じる瞬間に独自の質問は出せないので、一覧が閉じたことを付箋の窓へ知らせ、付箋の窓の側で聞く */
let hiding = false;
function startMainWindow() {
  window.name = MAIN;
  navigator.locks?.request(MAIN, { mode: 'shared' }, () => new Promise(() => {})).catch(() => { /* 使えない環境 */ });
  channel?.postMessage('main-open');
  window.addEventListener('pagehide', () => { if (windowMode() && !hiding) channel?.postMessage('main-closed'); });
}
async function onMainClosed() {
  if (settings.onClose === 'keep') return;
  /* 再読み込みでも同じ合図が来るので、少し待って一覧が戻っていなければ閉じられたとみなす */
  await new Promise(r => setTimeout(r, 1500));
  try { if ((await navigator.locks.query()).held.some(l => l.name === MAIN)) return; } catch { /* 使えない環境 */ }
  if (settings.onClose === 'close') return window.close();
  $('ask-close').hidden = false;
  setTimeout(() => { $('ask-close').hidden = true; }, 20000);
}
$('ask-close-yes').onclick = () => { channel?.postMessage('close'); window.close(); };
$('ask-close-no').onclick = () => { channel?.postMessage('keep'); $('ask-close').hidden = true; };

/* 「起動した時に一覧を表示する」を外している時は、付箋を並べ終えたら一覧を閉じる。
 * 閉じないのは：付箋から一覧を呼び出した時、付箋を開けなかった時、もう全部開いていた時（一覧を見たくて起動したとみなす）、
 * 再読み込みした時、アプリではなく普通のタブで開いている時 */
async function startWindows() {
  const count = await openAll();
  const wanted = settings.startList || new URLSearchParams(location.search).has('list') || matchMedia('(display-mode: browser)').matches
    || performance.getEntriesByType('navigation')[0]?.type !== 'navigate';
  if (wanted || !count) return;
  try {
    for (let i = 0; i < 40; i++) {
      const held = new Set((await navigator.locks.query()).held.map(l => l.name));
      if (onBoard().every(n => held.has(lockName(n.id)))) { hiding = true; window.close(); setTimeout(() => { hiding = false; }, 1000); return; }
      await new Promise(r => setTimeout(r, 250));
    }
  } catch { /* 開いたことを確かめられない時は、一覧を残す */ }
}

/* ---------- 付箋の窓の中 ---------- */
let closing = false;
function startNoteWindow() {
  const n = notes.get(SINGLE);
  if (!n || n.peeled) return closeSelf('この付箋は剥がされています');
  if (!windowMode()) return closeSelf('ボード表示に切り替えられています');
  renderAll();
  document.querySelectorAll('meta[name=theme-color]').forEach(m => m.remove());
  const m = el('meta'); m.name = 'theme-color'; document.head.append(m);
  paintWindow();
  /* 同じ付箋の窓が別にあれば、新しい方を残して古い方を閉じる */
  navigator.locks?.request(lockName(SINGLE), { steal: true }, () => new Promise(() => {})).catch(e => { if (e.name === 'AbortError') closeSelf('この付箋は別の窓で開いています'); });
  els.get(SINGLE).querySelector('textarea').focus();
  trackWindow(winRect(n));
}
/* 付箋の色をタイトルバーに、1行目を窓の名前にする */
function paintWindow() {
  const n = notes.get(SINGLE), e = els.get(SINGLE); if (!n || !e) return;
  document.title = n.text.trim().split('\n')[0].slice(0, 40) || '付箋';
  const m = document.querySelector('meta[name=theme-color]');
  if (m) m.content = getComputedStyle(e).getPropertyValue('--head').trim();
}
/* 窓の移動を知らせるイベントはないので、定期的に位置を見る。
 * 開いた直後の位置を基準にし、そこから動いた時だけ保存する（開くたびに少しずつずれたり、
 * モニターを外している間に元の位置を忘れたりしないように） */
let settle = () => {};
function trackWindow(want) {
  const read = () => ({ x: Math.round(screenX), y: Math.round(screenY), w: innerWidth, h: innerHeight });
  const same = (a, b) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
  let base = null, timer = 0;
  const check = () => {
    const n = notes.get(SINGLE), now = read();
    if (!base || !n || closing || now.x <= -30000 || now.w < 50 || now.h < 50) return;   // 最小化中など
    if (outerWidth >= screen.availWidth && outerHeight >= screen.availHeight) return;      // 最大化中
    if (same(base, now)) return;
    /* 動かしただけ・大きさを変えただけの時は、もう片方の保存済みの値を変えない */
    const old = n.win || base, moved = now.x !== base.x || now.y !== base.y, sized = now.w !== base.w || now.h !== base.h;
    n.win = { x: moved ? now.x : old.x, y: moved ? now.y : old.y, w: sized ? now.w : old.w, h: sized ? now.h : old.h };
    base = now; save(n);
  };
  /* 窓を want に合わせ、落ち着いた所を新しい基準にする。
   * 整列した直後の want は枠を含む大きさ（outer）なので、合わせた後に中身の大きさで保存し直す */
  settle = (want, move) => {
    base = null; clearTimeout(timer);
    if (want.outer) window.resizeTo(want.w, want.h);
    else if (innerWidth !== want.w || innerHeight !== want.h) window.resizeBy(want.w - innerWidth, want.h - innerHeight);
    /* 画面の端では、大きさが決まる前に動かすと押し戻されることがあるので、少し後にも合わせる */
    if (move || want.outer) { window.moveTo(want.x, want.y); setTimeout(() => window.moveTo(want.x, want.y), 150); }
    timer = setTimeout(() => {
      base = read();
      const n = notes.get(SINGLE);
      if (want.outer && n && !closing) { n.win = { ...base }; save(n); }
    }, 400);
  };
  setTimeout(() => { settle(notes.get(SINGLE)?.win || want, false); setInterval(check, 500); }, 200);
  window.addEventListener('pagehide', check);
}
/* 一覧の窓で整列した時など、別の窓が位置を書き換えたら、それに合わせて動く */
function onRemoteNote(old, n) {
  if (n.win && JSON.stringify(old?.win) !== JSON.stringify(n.win)) settle(n.win, true);
}

/* ---------- 表示の切り替え ---------- */
function applyMode() {
  const win = windowMode();
  document.body.classList.toggle('win', win);
  $('btn-mode').textContent = win ? 'ボード表示にする' : '窓で表示する';
  $('btn-mode').title = win ? '付箋の窓を閉じて、1つの画面にまとめて表示します' : '付箋を1枚ずつ別の窓で表示します';
  listEl.hidden = !win;
  $('btn-list').setAttribute('aria-expanded', win);
  if (!win) $('blocked').hidden = true;
  closeMenu(); deactivate(); renderAll();
}
$('btn-mode').onclick = () => {
  settings.mode = windowMode() ? 'board' : 'window';
  saveSettings(); applyMode();
  if (windowMode()) openAll();
};
$('btn-mode').hidden = PHONE;
$('btn-open-all').onclick = openAll;
$('btn-close-all').onclick = closeAll;
$('blocked-open').onclick = openAll;
$('screens').hidden = !('getScreenDetails' in window);
$('btn-screens').onclick = async () => {
  try { await window.getScreenDetails(); toast('許可されました。次から別のモニターの位置にも戻します'); }
  catch { toast('許可されませんでした', { error: true }); }
};

if (SINGLE) startNoteWindow();
else { startMainWindow(); applyMode(); if (windowMode()) startWindows(); }

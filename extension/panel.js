'use strict';
const $ = (s, r = document) => r.querySelector(s);
const list = $('#list'), menu = $('#menu'), toast = $('#toast'), notice = $('#notice');

const LIGHTS = ['done', 'running', 'attention', 'failed', 'idle']; // 也是显示顺序
const { t } = I18n;
const KIND = { chat: 'Chat', cowork: 'Cowork', code: 'Code' };
const SCALES = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

let items = {};
// list: {id, name, parent}，parent 为空是一级；数组顺序就是显示顺序
// order: 对话的先后，全由用户拖出来，不随状态变化
let groups = { list: [], assign: {}, order: [] };
let ui = { view: 'status', scale: 1, lang: 'auto', folded: { archive: true }, v: 2 };
let query = '';                                 // 归档里的搜索
let hoverId = null;
let filter = null, currentId = null, windowId = null;
let ready = false;
let busy = false, pending = false;              // 正在拖动或输入时先不重画

const byId = (id) => groups.list.find((g) => g.id === id);
const childrenOf = (id) => groups.list.filter((g) => (g.parent ?? null) === id);
const groupOf = (id) => { const g = groups.assign[id]; return byId(g) ? g : null; };
const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => {});
const saveGroups = () => chrome.storage.local.set({ groups });
const saveUi = () => chrome.storage.local.set({ ui });

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.filter((k) => k != null));
  return n;
}

// 按分组视图从上到下的顺序；“按状态”也沿用它，所以两边都不会自己重排
function visible() {
  const at = new Map((groups.order ?? []).map((id, n) => [id, n]));
  const gs = [...childrenOf(null).flatMap((g) => [g.id, ...childrenOf(g.id).map((c) => c.id)]), null];
  const place = (i) => gs.indexOf(groupOf(i.id));
  return Object.values(items).filter((i) => !i.archived)
    .sort((a, b) => place(a) - place(b) || (at.get(a.id) ?? -1) - (at.get(b.id) ?? -1));
}
// 新出现的对话加在最前面，已有的谁也不动
function ensureOrder() {
  const known = new Set(groups.order);
  const fresh = Object.values(items).filter((i) => !known.has(i.id));
  if (!fresh.length) return;
  // 第一次（从旧版升级）按当时看到的样子定下来
  fresh.sort((a, b) => (known.size ? 0 : LIGHTS.indexOf(a.status) - LIGHTS.indexOf(b.status)) || b.changedAt - a.changedAt || a.order - b.order);
  groups.order = [...fresh.map((i) => i.id), ...(groups.order ?? []).filter((id) => items[id])];
  saveGroups();
}
const archived = () => Object.values(items).filter((i) => i.archived).sort((a, b) => b.changedAt - a.changedAt || a.order - b.order);

// ---------- 画面 ----------

function render() {
  if (busy) { pending = true; return; }
  pending = false;
  const all = visible();
  for (const b of document.querySelectorAll('.signal')) {
    $('b', b).textContent = all.filter((i) => i.status === b.dataset.filter).length;
    b.setAttribute('aria-pressed', String(filter === b.dataset.filter));
  }
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(ui.view === b.dataset.view));
  $('#new-group').hidden = ui.view !== 'groups';

  const focusKey = document.activeElement?.dataset?.key;
  const rows = filter ? all.filter((i) => i.status === filter) : all;
  list.replaceChildren(...(ui.view === 'groups' ? groupView(rows) : statusView(rows)));
  if (!rows.length && !(ui.view === 'groups' && groups.list.length && !filter)) {
    list.append(el('p', { class: 'blank' }, filter ? t('emptyFilter', { s: t(filter) }) : t('empty')));
  }
  if (!filter) list.append(...archiveView());
  if (focusKey) list.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();
}

function statusView(rows) {
  return LIGHTS.flatMap((s) => {
    const mine = rows.filter((i) => i.status === s);
    if (!mine.length) return [];
    return [el('section', {},
      head({ key: s, name: t(s), count: mine.length, sweep: mine }),
      ...(ui.folded[s] ? [] : mine.map((i) => row(i))))];
  });
}

function groupView(rows) {
  const inGroup = (gid) => rows.filter((i) => groupOf(i.id) === gid);
  const out = [];
  for (const g of childrenOf(null)) {
    const subs = childrenOf(g.id);
    const own = inGroup(g.id);
    const everything = [...own, ...subs.flatMap((s) => inGroup(s.id))];
    if (filter && !everything.length) continue;
    const sec = el('section', { 'data-gid': g.id }, head({ key: g.id, name: g.name, tally: everything, group: g, sweep: everything }));
    if (!ui.folded[g.id]) {
      sec.append(...own.map((i) => row(i)));
      for (const s of subs) {
        const mine = inGroup(s.id);
        if (filter && !mine.length) continue;
        const box = el('div', { class: 'sub', 'data-gid': s.id }, head({ key: s.id, name: s.name, tally: mine, group: s, sweep: mine }));
        if (!ui.folded[s.id]) box.append(...mine.map((i) => row(i)));
        sec.append(box);
      }
    }
    out.push(sec);
  }
  const loose = inGroup(null);
  if (!groups.list.length && loose.length) out.push(hint(t('noGroups')));
  if (loose.length || (groups.list.length && !filter)) {
    out.push(el('section', { 'data-gid': '' }, head({ key: 'loose', name: t('ungrouped'), tally: loose, sweep: loose }),
      ...(ui.folded.loose ? [] : loose.map((i) => row(i)))));
  }
  return out;
}

const hint = (text) => el('p', { class: 'empty' }, text);

// 归档：收在最下面，默认折叠；可以搜索
function archiveView() {
  const all = archived();
  if (!all.length) return [];
  const sec = el('section', { class: 'archive' }, head({ key: 'archive', name: t('archived'), count: all.length }));
  if (ui.folded.archive) return [sec];
  const rows = all.map((i) => row(i));
  const match = () => {
    const q = query.trim().toLowerCase();
    for (const r of rows) r.hidden = !!q && !$('.open', r).title.toLowerCase().includes(q);
  };
  const box = el('input', { class: 'search', type: 'search', placeholder: t('searchArchive'), 'aria-label': t('searchArchive'), 'data-key': 'search',
    oninput: () => { query = box.value; match(); },
    oncompositionstart: () => { busy = true; }, // 打中文时先别重画
    oncompositionend: () => { query = box.value; match(); release(); } });
  box.value = query;
  match();
  sec.append(box, ...rows);
  return [sec];
}

function head({ key, name, count, tally, group, sweep }) {
  const h = el('div', { class: 'head', draggable: group ? 'true' : null },
    el('button', { type: 'button', class: 'fold', 'data-key': 'h:' + key, 'aria-expanded': String(!ui.folded[key]), onclick: () => {
      ui.folded[key] = !ui.folded[key];
      saveUi(); render();
    } }, el('span', { class: 'name' }, name), count != null ? el('span', { class: 'count' }, String(count)) : null));
  if (tally) {
    const box = el('span', { class: 'tally' });
    for (const s of LIGHTS.slice(0, 4)) {
      const n = tally.filter((i) => i.status === s).length;
      if (n) box.append(el('span', { title: `${t(s)}: ${n}` }, el('i', { class: 'light ' + s }), String(n)));
    }
    h.append(box);
  }
  const tools = el('span', { class: 'tools' });
  const seen = (sweep ?? []).filter((i) => i.status === 'idle' || (i.status === 'done' && i.seen)).map((i) => i.id);
  if (seen.length) tools.append(el('button', { type: 'button', class: 'icon', title: t('archiveSeen', { g: name, n: seen.length }), 'aria-label': t('archiveSeen', { g: name, n: seen.length }), onclick: () => archive(seen) }, boxIcon()));
  if (group && !group.parent) tools.append(el('button', { type: 'button', class: 'icon', title: t('addSub', { g: group.name }), 'aria-label': t('addSub', { g: group.name }), onclick: () => askName(group.id) }, '+'));
  if (group) tools.append(el('button', { type: 'button', class: 'icon', title: t('renameGroup', { g: group.name }), 'aria-label': t('renameGroup', { g: group.name }), onclick: () => renameGroup(group) }, penIcon()));
  if (group) tools.append(el('button', { type: 'button', class: 'icon', title: t('delGroup', { g: group.name }), 'aria-label': t('delGroup', { g: group.name }), onclick: () => removeGroup(group) }, '×'));
  if (tools.children.length) h.append(tools);
  return h;
}

function row(i) {
  const g = byId(groupOf(i.id));
  const path = g ? [byId(g.parent)?.name, g.name].filter(Boolean).join(' / ') : '';
  // 类型、位置、分组只放在悬停提示里
  const tip = [i.title, [t(i.status), KIND[i.kind] + (i.env ? ' · ' + t(i.env) : ''), path].filter(Boolean).join(' · ')].join('\n');
  const r = el('div', { class: `row ${i.status}${i.seen ? ' seen' : ''}${i.id === currentId ? ' current' : ''}`, draggable: ui.view === 'groups' && !i.archived ? 'true' : null, 'data-id': i.id },
    el('button', { type: 'button', class: 'open', title: tip, 'data-key': 'r:' + i.id, 'aria-current': i.id === currentId ? 'page' : null,
      onclick: (e) => open(i.id, e.metaKey || e.ctrlKey) },
      el('i', { class: 'light ' + i.status, role: 'img', 'aria-label': t(i.status) }),
      el('span', { class: 'title' }, i.title)),
    el('button', { type: 'button', class: 'icon', title: `${t(i.archived ? 'unarchive' : 'archive')} (E)`, 'aria-label': `${t(i.archived ? 'unarchive' : 'archive')}: ${i.title}`, onclick: () => archive([i.id], !i.archived) }, boxIcon(i.archived)),
    el('button', { type: 'button', class: 'icon more', 'aria-label': t('more', { t: i.title }), 'aria-haspopup': 'menu', onclick: (e) => openMenu(i.id, e.currentTarget) }, '⋯'));
  r.addEventListener('pointerenter', () => { hoverId = i.id; });
  r.addEventListener('pointerleave', () => { if (hoverId === i.id) hoverId = null; });
  r.addEventListener('contextmenu', (e) => { e.preventDefault(); openMenu(i.id, $('.more', r)); });
  return r;
}

function release() { busy = false; if (pending) render(); }

function open(id, newTab = false) {
  send({ t: 'open', id, newTab, windowId });
}

// ---------- 归档 ----------
// 只在这个面板里收起来，不会动 claude.ai 里的对话

const icon = (paths) => {
  const tpl = document.createElement('template');
  tpl.innerHTML = `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  return tpl.content.firstChild;
};
const boxIcon = (out) => icon(`<path d="M1.8 2.5h12.4v3H1.8zM3 5.5v8h10v-8"/><path d="${out ? 'M8 11.5v-4M6.2 9 8 7.2 9.8 9' : 'M8 7.5v4M6.2 9.8 8 11.6l1.8-1.8'}"/>`);
const penIcon = () => icon('<path d="M10.8 2.7l2.5 2.5-7.6 7.6-3.2.7.7-3.2z"/>');

function archive(ids, on = true) {
  send({ t: 'archive', ids, on });
  const one = { t: items[ids[0]].title };
  showToast(!on ? t('unarchivedOne', one) : ids.length === 1 ? t('archivedOne', one) : t('archivedMany', { n: ids.length }), () => send({ t: 'archive', ids, on: !on }));
}

// E：归档 / 取消归档鼠标指着的（或键盘选中的）那一条
document.addEventListener('keydown', (e) => {
  if (e.code !== 'KeyE' || e.metaKey || e.ctrlKey || e.altKey || e.repeat || busy || !menu.hidden || e.target.closest('input')) return;
  const focused = document.activeElement?.closest('.row');
  const id = hoverId ?? focused?.dataset.id;
  if (!items[id]) return;
  e.preventDefault();
  if (focused?.dataset.id === id) {
    const next = [...list.querySelectorAll('.row')];
    const n = next.indexOf(focused);
    $('.open', next[n + 1] ?? next[n - 1] ?? focused).focus();
  }
  hoverId = null;
  archive([id], !items[id].archived);
});

// ---------- 分组 ----------

function assign(id, gid) {
  if (gid) { groups.assign[id] = gid; delete ui.folded[gid]; saveUi(); } else delete groups.assign[id];
  const rest = groups.order.filter((x) => x !== id);
  groups.order = gid ? [...rest, id] : [id, ...rest]; // 进分组排最后；回到未分组排最前
  saveGroups();
  render();
}

// 把 moving 放到 target 的前面或后面
function beside(arr, moving, target, after) {
  const rest = arr.filter((x) => x !== moving);
  rest.splice(rest.indexOf(target) + (after ? 1 : 0), 0, moving);
  return rest;
}
function placeRow(id, target, after) {
  const gid = groupOf(target);
  if (gid) groups.assign[id] = gid; else delete groups.assign[id];
  groups.order = beside(groups.order, id, target, after);
  saveGroups(); render();
}
function placeGroup(id, target, after) {
  const g = byId(id), to = byId(target);
  g.parent = to.parent;
  groups.list = beside(groups.list, g, to, after);
  saveGroups(); render();
}
function moveSubTo(id, parent) {
  const g = byId(id);
  g.parent = parent;
  groups.list = [...groups.list.filter((x) => x !== g), g];
  delete ui.folded[parent]; saveUi();
  saveGroups(); render();
}

// ---------- 拖动 ----------

let drag = null, spot = null; // drag: {row} 或 {group}；spot: 现在松手会放到哪

function findSpot(e) {
  const over = e.target.closest('[data-gid]');
  if (!over) return null;
  const half = (n) => { const b = n.getBoundingClientRect(); return e.clientY > b.top + b.height / 2; };
  const line = (node, go) => { const after = half(node); return { node, cls: after ? 'drop-after' : 'drop-before', go: () => go(after) }; };

  if (drag.row) {
    const row = e.target.closest('.row');
    if (row) return row.dataset.id === drag.row ? null : line(row, (after) => placeRow(drag.row, row.dataset.id, after));
    return { node: $('.head', over), cls: 'drop', go: () => assign(drag.row, over.dataset.gid || null) };
  }
  const g = byId(drag.group);
  const sec = e.target.closest('section[data-gid]');
  if (!g.parent) { // 一级分组：只在一级之间换位置；“未分组”永远垫底
    if (sec.dataset.gid === g.id) return null;
    if (sec.dataset.gid) return line(sec, (after) => placeGroup(g.id, sec.dataset.gid, after));
    const last = childrenOf(null).at(-1);
    return last === g ? null : { node: sec, cls: 'drop-before', go: () => placeGroup(g.id, last.id, true) };
  }
  const sub = e.target.closest('.sub'); // 子分组：可以换位置，也可以搬到别的一级分组里
  if (sub) return sub.dataset.gid === g.id ? null : line(sub, (after) => placeGroup(g.id, sub.dataset.gid, after));
  return sec.dataset.gid ? { node: $('.head', sec), cls: 'drop', go: () => moveSubTo(g.id, sec.dataset.gid) } : null;
}
function showSpot(next) {
  if (spot?.node === next?.node && spot?.cls === next?.cls) { spot = next; return; }
  spot?.node.classList.remove(spot.cls);
  next?.node.classList.add(next.cls);
  spot = next;
}
list.addEventListener('dragstart', (e) => {
  const node = e.target.closest?.('[draggable="true"]');
  if (!node) return;
  drag = node.matches('.row') ? { row: node.dataset.id } : { group: node.closest('[data-gid]').dataset.gid };
  e.dataTransfer.setData('text/plain', '');
  e.dataTransfer.effectAllowed = 'move';
  busy = true;
  (drag.row ? node : node.closest('[data-gid]')).classList.add('dragging');
});
list.addEventListener('dragover', (e) => {
  if (!drag) return;
  showSpot(findSpot(e));
  if (spot) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }
});
list.addEventListener('dragleave', (e) => { if (!list.contains(e.relatedTarget)) showSpot(null); });
list.addEventListener('drop', (e) => {
  if (!drag || !spot) return;
  e.preventDefault();
  pending = true; // 松手后（dragend）再重画
  spot.go();
});
document.addEventListener('dragend', () => {
  if (!drag) return;
  list.querySelector('.dragging')?.classList.remove('dragging');
  showSpot(null);
  drag = null;
  release();
});

// Alt+↑ / Alt+↓：不用鼠标也能排
list.addEventListener('keydown', (e) => {
  if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || ui.view !== 'groups' || busy) return;
  const down = e.key === 'ArrowDown';
  const row = e.target.closest('.row[draggable]'), head = e.target.closest('.head[draggable]');
  if (row) {
    const peers = visible().filter((i) => groupOf(i.id) === groupOf(row.dataset.id)).map((i) => i.id);
    const next = peers[peers.indexOf(row.dataset.id) + (down ? 1 : -1)];
    if (next) placeRow(row.dataset.id, next, down);
  } else if (head) {
    const g = byId(head.closest('[data-gid]').dataset.gid);
    const peers = childrenOf(g.parent ?? null);
    const next = peers[peers.indexOf(g) + (down ? 1 : -1)];
    if (next) placeGroup(g.id, next.id, down);
  } else return;
  e.preventDefault();
});

// 起名用的输入框。回车或点别处确定，Esc 取消；place 决定它出现在哪里
function nameInput({ value = '', placeholder, place, done }) {
  const input = el('input', { class: 'naming', maxlength: '40', placeholder, 'aria-label': t('groupName') });
  input.value = value;
  busy = true;
  let over = false;
  const finish = (ok) => {
    if (over) return;
    over = true;
    const name = input.value.trim();
    input.remove();
    busy = false; pending = false;
    if (ok && name && name !== value) { done(name); saveGroups(); }
    render();
  };
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return; // 中文输入法选词时的回车不算确定
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  place(input);
  input.focus();
  input.select();
  input.scrollIntoView({ block: 'nearest' });
}
const headOf = (gid) => list.querySelector(`[data-key="h:${CSS.escape(gid)}"]`).closest('.head');

// moveId：建好后顺手把这条对话放进去
function askName(parent = null, moveId = null) {
  if (busy) return;
  if (ui.view !== 'groups' || filter || (parent && ui.folded[parent])) {
    ui.view = 'groups'; filter = null;
    if (parent) delete ui.folded[parent];
    saveUi(); render();
  }
  nameInput({
    placeholder: t(parent ? 'subPh' : 'groupPh'),
    place: (input) => (parent ? headOf(parent).after(input) : list.prepend(input)),
    done: (name) => {
      const g = { id: crypto.randomUUID(), name, parent };
      groups.list.push(g);
      if (moveId) assign(moveId, g.id);
    },
  });
}

function renameGroup(g) {
  if (busy) return;
  nameInput({
    value: g.name,
    placeholder: t('groupName'),
    place: (input) => headOf(g.id).replaceWith(input),
    done: (name) => { const now = byId(g.id); if (now) now.name = name; },
  });
}

function removeGroup(g) {
  const before = structuredClone(groups);
  const gone = new Set([g.id, ...childrenOf(g.id).map((s) => s.id)]);
  groups.list = groups.list.filter((x) => !gone.has(x.id));
  for (const [id, gid] of Object.entries(groups.assign)) {
    if (!gone.has(gid)) continue;
    if (g.parent) groups.assign[id] = g.parent; else delete groups.assign[id]; // 子分组删掉后，对话回到上一级
  }
  saveGroups(); render();
  showToast(t('groupDeleted', { g: g.name }), () => { groups = before; saveGroups(); render(); });
}

// ---------- 菜单和提示 ----------

let menuFrom = null;
function openMenu(id, from) {
  closeMenu();
  const i = items[id];
  if (!i) return;
  const cur = groupOf(id);
  const act = (text, fn, cls, checked) => el('button', { type: 'button', role: checked == null ? 'menuitem' : 'menuitemradio', 'aria-checked': checked == null ? null : String(checked), class: cls || '', onclick: () => { closeMenu(); fn(); } }, text);
  const kids = [];
  if (['attention', 'failed'].includes(i.status)) kids.push(act(t('markHandled'), () => send({ t: 'ack', id })), el('hr'));
  kids.push(el('p', {}, t('moveTo')));
  for (const g of childrenOf(null)) {
    kids.push(act(g.name, () => assign(id, g.id), '', cur === g.id));
    for (const s of childrenOf(g.id)) kids.push(act(s.name, () => assign(id, s.id), 'deep', cur === s.id));
  }
  kids.push(act(t('newGroupDots'), () => askName(null, id)));
  if (cur) kids.push(act(t('leaveGroup'), () => assign(id, null)));
  kids.push(el('hr'), act(t('openTab'), () => open(id, true)),
    act(t(i.archived ? 'unarchive' : 'archive'), () => archive([id], !i.archived)));
  menu.replaceChildren(...kids);
  menu.hidden = false;
  menuFrom = from;
  from.setAttribute('aria-expanded', 'true');
  const r = from.getBoundingClientRect(), m = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(r.right - m.width, innerWidth - m.width - 8)) + 'px';
  menu.style.top = Math.max(8, r.bottom + m.height + 8 > innerHeight ? Math.min(r.top - m.height - 2, innerHeight - m.height - 8) : r.bottom + 2) + 'px';
  $('button', menu).focus();
}
function closeMenu() {
  if (menu.hidden) return;
  menu.hidden = true;
  menuFrom?.setAttribute('aria-expanded', 'false');
  if (menu.contains(document.activeElement) && menuFrom?.isConnected) menuFrom.focus();
}
document.addEventListener('pointerdown', (e) => { if (!menu.contains(e.target)) closeMenu(); });
menu.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); closeMenu(); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const b = [...menu.querySelectorAll('button')];
    b[(b.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length].focus();
  }
});
addEventListener('blur', closeMenu);

let toastTimer;
function showToast(text, undo) {
  $('span', toast).textContent = text;
  $('button', toast).onclick = () => { toast.hidden = true; undo(); };
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 7000);
}

// 灯靠打开着的 Claude 页面更新：没有页面，或者页面里没有 Code 列表，就提醒
async function checkSources() {
  const [open, { tabs = {} }] = await Promise.all([chrome.tabs.query({ url: 'https://claude.ai/*' }), chrome.storage.session.get('tabs')]);
  const active = (await chrome.tabs.query({ active: true, windowId }))[0];
  const id = PageRules.parseUrl(active?.url ?? '')?.id ?? null;
  if (id !== currentId) { currentId = id; render(); }

  const kinds = open.map((tab) => tabs[tab.id] ?? '').join();
  const [text, label] = !open.length ? [t('noPage'), t('open')]
    : !kinds.includes('code') ? [t('onlyChat'), t('openCode')] : [];
  notice.hidden = !text;
  if (text) {
    $('span', notice).textContent = text;
    $('button', notice).textContent = label;
  }
}
$('button', notice).onclick = () => chrome.tabs.create({ url: 'https://claude.ai/code', windowId });

// ---------- 字号和语言 ----------

function applyScale() {
  document.documentElement.style.setProperty('--scale', ui.scale);
  $('#scale').textContent = Math.round(ui.scale * 100) + '%';
  $('#smaller').disabled = ui.scale <= SCALES[0];
  $('#larger').disabled = ui.scale >= SCALES.at(-1);
}
function stepScale(d) {
  const i = SCALES.findIndex((x) => x >= ui.scale - 0.001);
  ui.scale = SCALES[Math.max(0, Math.min(SCALES.length - 1, i + d))];
  closeMenu(); saveUi(); applyScale();
}
function applyLang() {
  I18n.setLang(ui.lang);
  document.title = t('name');
  chrome.action.setTitle({ title: t('name') }); // 工具栏提示能跟着面板语言走；面板顶栏的名字由 Chrome 决定
  for (const n of document.querySelectorAll('[data-i18n]')) { n.textContent = t(n.dataset.i18n); if (n.closest('.signal')) n.title = n.textContent; }
  for (const n of document.querySelectorAll('[data-i18n-label]')) { n.setAttribute('aria-label', t(n.dataset.i18nLabel)); if (n.matches('button')) n.title = t(n.dataset.i18nLabel); }
  $('#lang').replaceChildren(el('option', { value: 'auto' }, t('auto')), ...Object.entries(I18n.LANGS).map(([v, name]) => el('option', { value: v, lang: v }, name)));
  $('#lang').value = ui.lang;
}
$('#smaller').onclick = () => stepScale(-1);
$('#larger').onclick = () => stepScale(1);
$('#lang').onchange = (e) => { ui.lang = e.target.value; toast.hidden = true; closeMenu(); saveUi(); applyLang(); render(); checkSources(); };
$('#settings-toggle').onclick = (e) => {
  const box = $('#settings');
  box.hidden = !box.hidden;
  e.currentTarget.setAttribute('aria-expanded', String(!box.hidden));
};

// ---------- 启动 ----------

for (const b of document.querySelectorAll('.signal')) b.onclick = () => { filter = filter === b.dataset.filter ? null : b.dataset.filter; if (filter) delete ui.folded[filter]; render(); };
for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => { ui.view = b.dataset.view; saveUi(); render(); };
$('#new-group').onclick = () => askName();

chrome.storage.onChanged.addListener((c, area) => {
  if (area === 'session') return void checkSources();
  if (c.items) items = c.items.newValue ?? {};
  if (c.groups) groups = { list: [], assign: {}, order: [], ...c.groups.newValue };
  if (c.items && ready) ensureOrder();
  if (c.items || c.groups) render();
});
for (const ev of [chrome.tabs.onActivated, chrome.tabs.onUpdated, chrome.tabs.onRemoved]) ev.addListener(() => checkSources());

(async () => {
  const saved = await chrome.storage.local.get(['items', 'groups', 'ui']);
  items = saved.items ?? items;
  groups = { ...groups, ...saved.groups };
  ready = true;
  ensureOrder();
  // 旧版默认折叠了“更早的”，升级时统一重置一次：全部展开，只收起归档
  ui = saved.ui?.v === ui.v ? { ...ui, ...saved.ui } : { ...ui, ...saved.ui, folded: ui.folded, v: ui.v };
  if (!saved.ui?.lang && saved.items) ui.lang = 'zh-CN'; // 从只有中文的旧版升级上来，保持中文
  applyScale();
  applyLang();
  windowId = (await chrome.windows.getCurrent()).id;
  render();
  checkSources();
})();

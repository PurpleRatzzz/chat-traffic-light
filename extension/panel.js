'use strict';
const $ = (s, r = document) => r.querySelector(s);
const list = $('#list'), menu = $('#menu'), toast = $('#toast'), notice = $('#notice');

const LIGHTS = ['attention', 'failed', 'running', 'done', 'idle'];
const { t } = I18n;
const KIND = { chat: 'Chat', cowork: 'Cowork', code: 'Code' };
const SCALES = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

let items = {};
let groups = { list: [], assign: {} };          // list: {id, name, parent}，parent 为空是一级
let ui = { view: 'status', scale: 1, lang: 'auto', folded: { idle: true, archive: true } };
let query = '';                                 // 归档里的搜索
let hoverId = null;
let filter = null, currentId = null, windowId = null;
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

const bySort = (a, b) => LIGHTS.indexOf(a.status) - LIGHTS.indexOf(b.status) || b.changedAt - a.changedAt || a.order - b.order;
const visible = () => Object.values(items).filter((i) => !i.archived).sort(bySort);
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
      ...(ui.folded[s] ? [] : mine.map((i) => row(i, true))))];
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
    const sec = el('section', {}, head({ key: g.id, name: g.name, tally: everything, group: g, sweep: everything }));
    if (!ui.folded[g.id]) {
      sec.append(...own.map((i) => row(i)));
      for (const s of subs) {
        const mine = inGroup(s.id);
        if (filter && !mine.length) continue;
        const box = el('div', { class: 'sub' }, head({ key: s.id, name: s.name, tally: mine, group: s, sweep: mine }));
        if (!ui.folded[s.id]) box.append(...(mine.length ? mine.map((i) => row(i)) : [hint(t('dropHere'))]));
        sec.append(box);
      }
      if (!everything.length && !subs.length) sec.append(hint(t('dropHere')));
    }
    out.push(sec);
  }
  const loose = inGroup(null);
  if (!groups.list.length && loose.length) out.push(hint(t('noGroups')));
  if (loose.length || (groups.list.length && !filter)) {
    out.push(el('section', {}, head({ key: 'loose', name: t('ungrouped'), tally: loose, drop: true, sweep: loose }),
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
  const rows = all.map((i) => row(i, true));
  const match = () => {
    const q = query.trim().toLowerCase();
    for (const r of rows) r.hidden = !!q && !r.textContent.toLowerCase().includes(q);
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

function head({ key, name, count, tally, group, drop, sweep }) {
  const h = el('div', { class: 'head' },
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
  if (group || drop) dropTarget(h, group?.id ?? null);
  return h;
}

function row(i, showGroup) {
  const g = byId(groupOf(i.id));
  const path = showGroup && g ? [byId(g.parent)?.name, g.name].filter(Boolean).join(' / ') : '';
  const meta = KIND[i.kind] + (i.env ? ' · ' + t(i.env) : '') + (path ? '  ·  ' + path : '');
  const r = el('div', { class: `row ${i.status}${i.seen ? ' seen' : ''}${i.id === currentId ? ' current' : ''}`, draggable: 'true', 'data-id': i.id },
    el('button', { type: 'button', class: 'open', title: i.title, 'data-key': 'r:' + i.id, 'aria-current': i.id === currentId ? 'page' : null,
      onclick: (e) => open(i.id, e.metaKey || e.ctrlKey) },
      el('i', { class: 'light ' + i.status, role: 'img', 'aria-label': t(i.status) }),
      el('span', { class: 'what' }, el('span', { class: 'title' }, i.title), el('span', { class: 'meta' }, meta))),
    el('button', { type: 'button', class: 'icon', title: `${t(i.archived ? 'unarchive' : 'archive')} (E)`, 'aria-label': `${t(i.archived ? 'unarchive' : 'archive')}: ${i.title}`, onclick: () => archive([i.id], !i.archived) }, boxIcon(i.archived)),
    el('button', { type: 'button', class: 'icon more', 'aria-label': t('more', { t: i.title }), 'aria-haspopup': 'menu', onclick: (e) => openMenu(i.id, e.currentTarget) }, '⋯'));
  r.addEventListener('pointerenter', () => { hoverId = i.id; });
  r.addEventListener('pointerleave', () => { if (hoverId === i.id) hoverId = null; });
  r.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', i.id);
    e.dataTransfer.effectAllowed = 'move';
    dragId = i.id;
    busy = true;
    r.classList.add('dragging');
  });
  r.addEventListener('dragend', () => { dragId = null; r.classList.remove('dragging'); release(); });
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

let dragId = null;
function dropTarget(node, gid) {
  node.addEventListener('dragover', (e) => { if (dragId) { e.preventDefault(); node.classList.add('drop'); } });
  node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('drop'); });
  node.addEventListener('drop', (e) => {
    e.preventDefault();
    node.classList.remove('drop');
    if (dragId) { pending = true; assign(dragId, gid); }
  });
}

function assign(id, gid) {
  if (gid) { groups.assign[id] = gid; delete ui.folded[gid]; saveUi(); } else delete groups.assign[id];
  saveGroups();
  render();
}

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
      if (moveId) groups.assign[moveId] = g.id;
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
  if (c.groups) groups = c.groups.newValue ?? { list: [], assign: {} };
  if (c.items || c.groups) render();
});
for (const ev of [chrome.tabs.onActivated, chrome.tabs.onUpdated, chrome.tabs.onRemoved]) ev.addListener(() => checkSources());

(async () => {
  const saved = await chrome.storage.local.get(['items', 'groups', 'ui']);
  items = saved.items ?? items;
  groups = saved.groups ?? groups;
  ui = { ...ui, ...saved.ui, folded: { ...ui.folded, ...saved.ui?.folded } };
  if (!saved.ui?.lang && saved.items) ui.lang = 'zh-CN'; // 从只有中文的旧版升级上来，保持中文
  applyScale();
  applyLang();
  windowId = (await chrome.windows.getCurrent()).id;
  render();
  checkSources();
})();

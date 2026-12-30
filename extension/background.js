'use strict';
importScripts('page-rules.js', 'state.js');

const CLAUDE = 'https://claude.ai/*';

// 多个标签页可能同时上报，排队写，避免互相覆盖。
let queue = Promise.resolve();
function mutate(fn) {
  const run = queue.then(async () => {
    const { items = {}, groups } = await chrome.storage.local.get(['items', 'groups']);
    const dirty = fn(items, groups?.assign ?? {});
    if (dirty) await chrome.storage.local.set({ items });
    await badge(items);
  });
  queue = run.catch((e) => console.error(e));
  return run;
}

async function badge(items) {
  const n = { attention: 0, failed: 0, done: 0 };
  for (const it of Object.values(items)) if (!it.archived && !it.seen && it.status in n) n[it.status]++; // 绿色只数还没看的
  const [count, color, ink] = n.attention ? [n.attention, '#f0b429', '#1d1d1b']
    : n.failed ? [n.failed, '#c8372d', '#ffffff'] : [n.done, '#2b8a4b', '#ffffff'];
  await chrome.action.setBadgeText({ text: count ? String(count) : '' });
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeTextColor({ color: ink });
}

async function noteTab(tabId, kinds) {
  const { tabs = {} } = await chrome.storage.session.get('tabs');
  if (tabs[tabId] === kinds) return;
  tabs[tabId] = kinds;
  await chrome.storage.session.set({ tabs });
}

let opening = Promise.resolve(); // 一个一个来，免得连点时重复打开

// 已经开着就跳过去（不刷新、不改动那个页面）；没开着就新开标签页。绝不占用现有的页面。
async function openConversation({ id, newTab, windowId }) {
  const { items = {} } = await chrome.storage.local.get('items');
  const url = PageRules.parseUrl(items[id]?.url)?.url;
  if (!url) return;
  const here = (t) => t.windowId === windowId;
  // pendingUrl：刚点开还没加载完的也算开着，连点两下不会开出两个
  const open = (await chrome.tabs.query({}))
    .filter((t) => PageRules.parseUrl(t.pendingUrl || t.url)?.id === id)
    .sort((a, b) => here(b) - here(a) || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];

  if (open && !newTab) {
    await chrome.tabs.update(open.id, { active: true });
    if (!here(open)) await chrome.windows.update(open.windowId, { focused: true });
  } else {
    const [current] = await chrome.tabs.query({ active: true, windowId });
    await chrome.tabs.create({ url, windowId, ...(current && { index: current.index + 1 }) });
  }
  await mutate((all) => State.markViewed(all, id));
}

const handlers = {
  async report(msg, sender) {
    if (sender.tab) await noteTab(sender.tab.id, msg.kinds);
    await mutate((items) => State.applyReport(items, msg, Date.now()));
  },
  open: (msg) => (opening = opening.then(() => openConversation(msg)).catch((e) => console.error(e))),
  ack: ({ id }) => mutate((items) => State.acknowledge(items, id, Date.now())),
  archive: ({ ids, on }) => mutate((items) => State.setArchived(items, ids, on)),
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const h = handlers[msg.t];
  if (!h) return;
  Promise.resolve(h(msg, sender)).then(() => reply(true), (e) => { console.error(e); reply(false); });
  return true;
});

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  // 0.1 的“隐藏”改成归档
  await mutate((items) => {
    let dirty = false;
    for (const it of Object.values(items)) if (it.hidden) { delete it.hidden; it.archived = true; dirty = true; }
    return dirty;
  });
  // 装好就能用，不用手动刷新已经打开的 Claude 页面
  for (const t of await chrome.tabs.query({ url: CLAUDE })) {
    chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['page-rules.js', 'content.js'] }).catch(() => {});
  }
});
chrome.runtime.onStartup.addListener(() => mutate((items, assign) => State.prune(items, assign, Date.now())));

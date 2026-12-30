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

async function openConversation({ id, newTab, windowId }) {
  const { items = {} } = await chrome.storage.local.get('items');
  const url = PageRules.parseUrl(items[id]?.url)?.url;
  if (!url) return;
  const tabs = await chrome.tabs.query({ url: CLAUDE });
  const here = (t) => t.windowId === windowId;
  const byRecent = (a, b) => here(b) - here(a) || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0);

  const already = tabs.filter((t) => PageRules.parseUrl(t.url)?.id === id).sort(byRecent)[0];
  const target = already ?? tabs.find((t) => t.active && here(t)) ?? tabs.sort(byRecent)[0];

  if (newTab || !target) {
    await chrome.tabs.create({ url, windowId });
  } else {
    await chrome.tabs.update(target.id, { active: true });
    if (!here(target)) await chrome.windows.update(target.windowId, { focused: true });
    if (!already) {
      const ok = await chrome.tabs.sendMessage(target.id, { t: 'go', id, url }).catch(() => false);
      if (!ok) await chrome.tabs.update(target.id, { url });
    }
  }
  await mutate((all) => State.markViewed(all, id));
}

const handlers = {
  async report(msg, sender) {
    if (sender.tab) await noteTab(sender.tab.id, msg.kinds);
    await mutate((items) => State.applyReport(items, msg, Date.now()));
  },
  open: openConversation,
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

// 运行在 claude.ai 页面里：看侧边栏的变化，只把“变了什么”告诉后台。
(() => {
  'use strict';
  globalThis.__lightsStop?.(); // 扩展更新后重新注入时，先停掉旧的

  const { parseUrl, readPage, linkTo } = PageRules;
  const last = new Map(); // id -> {signal, title, env}
  let lastViewed = null, lastKinds = '', timer = 0, heartbeatAt = 0;

  const viewingId = () =>
    document.visibilityState === 'visible' && document.hasFocus() ? parseUrl(location.href)?.id ?? null : null;

  function send(msg) {
    if (!chrome.runtime?.id) return stop();
    chrome.runtime.sendMessage(msg).catch(() => {});
  }

  function scan() {
    timer = 0;
    if (!chrome.runtime?.id) return stop();
    const page = readPage();
    const now = Date.now();
    const heartbeat = now - heartbeatAt > 10 * 60e3;
    if (heartbeat) heartbeatAt = now;

    const items = [];
    for (const it of page.values()) {
      const old = last.get(it.id);
      const changed = !old || old.signal !== it.signal;
      if (changed || heartbeat || old.title !== it.title || old.env !== it.env) {
        items.push({ id: it.id, kind: it.kind, url: it.url, title: it.title, env: it.env, order: it.order,
          signal: it.signal, was: old?.signal ?? null, changed });
      }
      last.set(it.id, { signal: it.signal, title: it.title, env: it.env });
    }
    const viewing = viewingId();
    const kinds = [...new Set([...page.values()].map((i) => i.kind))].sort().join();
    if (items.length || kinds !== lastKinds || (viewing && viewing !== lastViewed)) {
      send({ t: 'report', items, viewing, kinds });
    }
    lastKinds = kinds;
    lastViewed = viewing;
  }
  const soon = () => { timer ||= setTimeout(scan, 400); };

  const observer = new MutationObserver(soon);
  observer.observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-label', 'href'],
  });
  const poll = setInterval(soon, 5000);
  addEventListener('focus', soon);
  addEventListener('blur', soon);
  document.addEventListener('visibilitychange', soon);

  function onMessage(msg, _sender, reply) {
    if (msg.t !== 'go') return;
    // 优先点页面自己的链接（不用整页重载），没成功再直接跳转。
    linkTo(msg.id)?.click();
    setTimeout(() => { if (parseUrl(location.href)?.id !== msg.id) location.assign(msg.url); }, 700);
    reply(true);
  }
  chrome.runtime.onMessage.addListener(onMessage);

  function stop() {
    observer.disconnect();
    clearInterval(poll);
    clearTimeout(timer);
    removeEventListener('focus', soon);
    removeEventListener('blur', soon);
    document.removeEventListener('visibilitychange', soon);
    try { chrome.runtime.onMessage.removeListener(onMessage); } catch { /* 旧版本已失效 */ }
  }
  globalThis.__lightsStop = stop;
  scan();
})();

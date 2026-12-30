// 灯的规则（纯逻辑，不碰页面）。
// 灯：attention 黄 / failed 红 / running 蓝 / done 绿 / idle 灰（装扩展之前就有、之后没动过的旧对话）
// 原则：对话一旦进了列表就不会自己消失。点开看过只记一个 seen，不改状态；
// 只有“又跑起来了”或用户主动归档才会离开原来的位置。
// archived 只是“在面板里收起来”，跟 claude.ai 自己的归档无关。
(() => {
  'use strict';

  const STICKY = ['attention', 'failed'];

  function nextStatus(item, obs) {
    const cur = item?.status ?? 'idle';
    switch (obs.signal) {
      case 'attention':
      case 'failed': return item?.ack ? cur : obs.signal;
      case 'running': return 'running';
      case 'unread': return 'done';
    }
    return cur === 'running' ? 'done' : cur; // 页面上没标记：跑完了就算完成，其他保持原样
  }

  function applyReport(items, { items: list, viewing }, now) {
    let dirty = false;
    for (const o of list) {
      const old = items[o.id];
      const it = old ?? (items[o.id] = { id: o.id, status: 'idle', changedAt: now });
      Object.assign(it, { kind: o.kind, url: o.url, title: o.title, env: o.env || it.env || '', order: o.order, seenAt: now });
      dirty = true;
      if (!o.changed) continue; // 心跳/改名，不影响灯
      const s = nextStatus(old, o);
      // 刚打开的页面可能先没标记、过一会才补上，所以第一眼看到“没标记”不算数
      if (!STICKY.includes(o.signal) && (o.was || o.signal !== 'idle')) delete it.ack;
      const newReply = o.signal === 'unread' && it.seen && o.was; // 看过之后又来了新回复
      if (s !== it.status || newReply) {
        it.status = s;
        it.changedAt = now;
        delete it.seen;
        delete it.archived; // 有新动静，自动回到原来的分组
      }
      if (s === 'done' && o.was === 'unread' && o.signal === 'idle') it.seen = true; // 在别处看过了
    }
    if (viewing) dirty = markViewed(items, viewing) || dirty;
    return dirty;
  }

  function markViewed(items, id) {
    const it = items[id];
    if (it?.status !== 'done' || it.seen) return false;
    it.seen = true;
    return true;
  }

  // 手动“标为已处理”：不再催你，归到已完成
  function acknowledge(items, id, now) {
    const it = items[id];
    if (!it) return false;
    Object.assign(it, { status: 'done', seen: true, ack: true, changedAt: now });
    return true;
  }

  function setArchived(items, ids, on) {
    let dirty = false;
    for (const id of ids) {
      if (!items[id] || !!items[id].archived === on) continue;
      if (on) items[id].archived = true; else delete items[id].archived;
      dirty = true;
    }
    return dirty;
  }

  // 两周没再出现、没分组也没归档的旧对话（只限灰色的），清掉
  function prune(items, assign, now) {
    let dirty = false;
    for (const it of Object.values(items)) {
      if (it.status === 'idle' && !it.archived && !assign[it.id] && now - it.seenAt > 14 * 864e5) { delete items[it.id]; dirty = true; }
    }
    return dirty;
  }

  globalThis.State = { nextStatus, applyReport, markViewed, acknowledge, setArchived, prune };
})();

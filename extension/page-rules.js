// 所有对 claude.ai 页面的假设都在这个文件里。
// Claude 改版后灯不准了，通常只需要改这里。
(() => {
  'use strict';

  // 网址 -> 对话。只认这三类，其他链接（artifact、项目、定时任务）忽略。
  const ROUTES = [
    { kind: 'chat', re: /^\/chat\/([0-9a-f-]{36})(?:\/|$)/i },
    { kind: 'cowork', re: /^\/cowork\/(cse_\w+)(?:\/|$)/ },
    { kind: 'code', re: /^\/code\/((?:session|cse)_\w+)(?:\/|$)/ },
  ];

  // 页面上（主要给读屏软件用的）状态文字 -> 信号。
  const SIGNALS = [
    ['attention', /^(awaiting (your )?input|needs (your )?(input|approval|attention)|waiting( (for|on) you)?|asked a question)$/i],
    ['failed', /^(failed|error|errored|session failed|something went wrong)$/i],
    ['running', /^(running|working|thinking)$/i],
    ['unread', /^(unread( response)?|new (reply|response)|ready for review|completed)$/i],
  ];
  // 同样的词，用于“标题 + 状态 + 其他”连成一串的 aria-label（已去掉标题）。
  const SIGNALS_PREFIX = SIGNALS.map(([s, re]) => [s, new RegExp(re.source.replace(/\$$/, '(?=$|[\\s,.;·])'), 'i')]);

  const MORE_LABEL = /^More options for (.+)$/s;
  const RANK = { failed: 4, attention: 3, running: 2, unread: 1, idle: 0 };

  function parseUrl(href) {
    let u;
    try { u = new URL(href, 'https://claude.ai'); } catch { return null; }
    if (u.origin !== 'https://claude.ai') return null;
    for (const { kind, re } of ROUTES) {
      const m = re.exec(u.pathname);
      if (m) return { id: m[1], kind, url: u.origin + u.pathname };
    }
    return null;
  }

  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

  // 一条对话所在的那一行：最近的列表项；没有就往上找，直到会碰到别的对话为止。
  function rowOf(link, id) {
    const li = link.closest('li, [role="listitem"], tr, [role="row"]');
    if (li && onlyHas(li, id)) return li;
    let row = link;
    for (let i = 0; i < 3 && row.parentElement && onlyHas(row.parentElement, id); i++) row = row.parentElement;
    return row;
  }
  function onlyHas(el, id) {
    for (const a of el.querySelectorAll('a[href]')) {
      const p = parseUrl(a.getAttribute('href'));
      if (p && p.id !== id) return false;
    }
    return true;
  }

  function textsIn(el) {
    const out = [];
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const t = clean(w.currentNode.data);
      if (t && !w.currentNode.parentElement.closest('button, script, style')) out.push(t);
    }
    return out;
  }

  function readRow(link, parsed) {
    const row = rowOf(link, parsed.id);
    const texts = textsIn(row);
    let title = '';
    for (const b of row.querySelectorAll('button[aria-label]')) {
      const m = MORE_LABEL.exec(b.getAttribute('aria-label'));
      if (m) { title = clean(m[1]); break; }
    }
    const isSignal = (t) => SIGNALS.some(([, re]) => re.test(t));
    if (!title) title = textsIn(link).find((t) => !isSignal(t)) || '';

    // 去掉标题本身，免得一个叫 “Running” 的对话永远亮蓝灯。
    const i = texts.indexOf(title);
    if (i >= 0) texts.splice(i, 1);

    let signal = 'idle';
    const raise = (s) => { if (RANK[s] > RANK[signal]) signal = s; };
    const labels = [...row.querySelectorAll('[aria-label]')]
      .filter((e) => e !== link && !e.closest('button'))
      .map((e) => clean(e.getAttribute('aria-label')));
    for (const t of [...texts, ...labels]) for (const [s, re] of SIGNALS) if (re.test(t)) raise(s);

    let own = clean(link.getAttribute('aria-label'));
    if (own) {
      if (title && own.startsWith(title)) own = clean(own.slice(title.length).replace(/^[\s,.;·]+/, ''));
      for (const [s, re] of SIGNALS_PREFIX) if (re.test(own)) raise(s);
    }

    let env = '';
    if (parsed.kind === 'code') {
      const all = [...texts, ...labels];
      if (all.some((t) => /^Remote Control\b/i.test(t))) env = 'local';
      else if (all.some((t) => /^Cloud$/i.test(t))) env = 'cloud';
    }
    return { ...parsed, title, signal, env };
  }

  const shown = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });

  // 扫一遍页面，返回 Map(id -> {id, kind, url, title, signal, env, order})
  function readPage() {
    const found = new Map();
    let order = 0;
    for (const link of document.querySelectorAll('a[href]')) {
      const p = parseUrl(link.getAttribute('href'));
      // 对话正文里别人贴的链接不算
      if (!p || link.closest('[data-testid="user-message"], .font-claude-response, .font-claude-message, [data-is-streaming]')) continue;
      const r = { ...readRow(link, p), visible: shown(link), order: order++ };
      if (!r.title) continue;
      const old = found.get(p.id);
      // 同一对话出现多次时，看得见的那份更新更及时，优先；都一样则取更急的状态。
      const better = !old || (r.visible !== old.visible ? r.visible : RANK[r.signal] > RANK[old.signal]);
      if (better) found.set(p.id, old ? { ...r, order: old.order, env: r.env || old.env } : r);
    }
    return found;
  }

  function linkTo(id) {
    let hidden = null;
    for (const a of document.querySelectorAll('a[href]')) {
      if (parseUrl(a.getAttribute('href'))?.id !== id) continue;
      if (shown(a)) return a;
      hidden ||= a;
    }
    return hidden;
  }

  globalThis.PageRules = { parseUrl, readPage, linkTo };
})();

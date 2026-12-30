// 生成 README 里的英文截图 docs/screenshot.png（数据都是编的）
import path from 'path';
import { launch, here } from './browser.mjs';

const chat = (n) => `/chat/00000000-0000-4000-8000-00000000000${n}`;
const initData = [
  { k: 'chat', h: chat(1), t: 'Weekend menu', s: 'Unread response' },
  { k: 'chat', h: chat(2), t: 'Compare standing desks', s: 'Running' },
  { k: 'chat', h: chat(3), t: 'Kyoto itinerary', s: '' },
  { k: 'chat', h: '/cowork/cse_01DEMO', t: 'Reading notes digest', s: 'Unread response' },
  { k: 'code', h: '/code/session_01AAA', t: 'Login page redesign', s: 'Awaiting input', e: 'Remote Control · Connected' },
  { k: 'code', h: '/code/session_01BBB', t: 'API docs cleanup', s: 'Failed', e: 'Remote Control · Connected' },
  { k: 'code', h: '/code/session_01CCC', t: 'Image compression script', s: 'Running', e: 'Cloud' },
];
const groups = {
  list: [{ id: 'web', name: 'Website', parent: null }, { id: 'fe', name: 'Front end', parent: 'web' }, { id: 'docs', name: 'Docs', parent: 'web' }, { id: 'home', name: 'Home', parent: null }],
  assign: { session_01AAA: 'fe', session_01CCC: 'fe', session_01BBB: 'docs', [chat(1).slice(6)]: 'home', [chat(2).slice(6)]: 'home' },
};

const { ctx, sw, panelUrl, close } = await launch({ initData, viewport: { width: 340, height: 440 }, deviceScaleFactor: 2 });
await sw.evaluate((g) => chrome.storage.local.set({ groups: g, ui: { lang: 'en' } }), groups);
const page = await ctx.newPage();
await page.goto('https://claude.ai/code');
await page.waitForTimeout(1200);
const panel = await ctx.newPage();
await panel.goto(panelUrl);
await panel.waitForTimeout(500);
const shots = [];
const shoot = async () => shots.push((await panel.screenshot()).toString('base64'));
await shoot();
await panel.locator('[data-view=groups]').click();
await panel.locator('.row', { hasText: 'Weekend menu' }).hover();
await shoot();
await panel.mouse.move(5, 435);
await panel.locator('#settings-toggle').click();
await shoot();

const sheet = await ctx.newPage();
await sheet.setViewportSize({ width: 340 * 3 + 20 * 4, height: 480 });
await sheet.setContent(`<body style="margin:0;padding:20px;display:flex;gap:20px;background:#d6d6d2">${shots.map((s) => `<img width=340 height=440 src="data:image/png;base64,${s}">`).join('')}`);
await sheet.waitForTimeout(300);
await sheet.screenshot({ path: path.join(here, '../docs/screenshot.png') });
await close();

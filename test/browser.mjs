// 起一个装了扩展的 Chromium，并用本地服务器冒充 claude.ai（不会访问真实网站）
import { chromium } from 'playwright';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import fs from 'fs'; import https from 'https'; import os from 'os'; import path from 'path';

export const here = path.dirname(fileURLToPath(import.meta.url));

export async function launch({ initData, ...options } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ctl-'));
  const [key, cert] = ['key.pem', 'cert.pem'].map((f) => path.join(tmp, f));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=claude.ai', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  let html = fs.readFileSync(path.join(here, 'fixture.html'), 'utf8');
  if (initData) html = html.replace('<script>', () => `<script>localStorage.d ||= ${JSON.stringify(JSON.stringify(initData))};`);
  const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (_, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(html);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  const ext = path.join(here, '../extension');
  const ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    channel: 'chromium', headless: true, ...options,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-proxy-server', '--ignore-certificate-errors',
      `--host-resolver-rules=MAP claude.ai:443 127.0.0.1:${server.address().port}`],
  });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const close = async () => { await ctx.close(); server.close(); server.closeAllConnections(); fs.rmSync(tmp, { recursive: true, force: true }); };
  return { ctx, sw, panelUrl: `chrome-extension://${sw.url().split('/')[2]}/panel.html`, close };
}

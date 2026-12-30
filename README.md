# Chat Traffic Light

A Chrome side panel that lists your claude.ai Chat, Cowork and Code conversations together, with a light for each one, so you can see what is running, what is done and what is waiting for you.

[中文说明](#对话红绿灯中文说明)

![Three views of the panel: sorted by status, sorted by group with a row's archive button showing, and the text size and language settings](docs/screenshot.png)

> Unofficial. Works with claude.ai, but is not affiliated with or endorsed by Anthropic.

## Lights

| Light | Meaning |
| --- | --- |
| Green | Done. Stays listed until it runs again or you archive it. A bold title means you haven't opened it yet |
| Blue | Running |
| Yellow | Waiting for your input. Opening it doesn't clear it; replying does |
| Red | Failed |
| Grey | Older conversations from before you installed the extension |

## What it does

- Click a conversation to go to it. If it's already open in a tab, you're taken to that tab exactly as you left it; if not, it opens in a new tab. Your current page is never replaced
- Two levels of groups you can rename. Drag conversations in, or use the ⋯ menu
- Drag groups, subgroups and conversations into any order, or press Alt+↑/↓. The order is yours: a status change never moves anything within a group
- Archive with the button or <kbd>E</kbd>. This only tidies the panel; nothing changes on claude.ai
- Text size from 80% to 200%

## Languages

The panel follows your browser's language, or you can pick one under **Aa**:

English · 简体中文 · 繁體中文 · 日本語 · 한국어 · Español · Português (Brasil) · Français · Deutsch · Italiano · Bahasa Indonesia · हिन्दी

Translations other than Simplified Chinese haven't been reviewed by native speakers yet. Corrections are welcome in `extension/i18n.js`.

The name in Chrome's own side panel header follows Chrome's language, not this setting.

This is the language of the panel only. claude.ai itself needs to be in English for statuses to be recognised.

## Install

1. Download this repository and unzip it somewhere permanent
2. Open `chrome://extensions` and turn on **Developer mode**
3. Choose **Load unpacked** and select the `extension` folder
4. Click the traffic light icon, then open `https://claude.ai/code` once so the panel can see both Chat and Code

Local Claude Code sessions show up when [Remote Control](https://code.claude.com/docs/en/remote-control) is on (`/remote-control`).

## Known limits

- Statuses are only recognised when claude.ai itself is in English
- Only conversations shown in the claude.ai sidebar are listed
- The wording for failed conversations is a guess and hasn't been checked against a real failure
- Tested against one account's layout. If claude.ai changes its page, fix `extension/page-rules.js` first

## Privacy

The extension reads conversation titles, links and statuses from claude.ai pages you have open. It doesn't read message text or make network requests. Titles and groups are stored in your browser and are deleted when you remove the extension.

## Development

No build step: `extension/` is the extension.

```
npm install
npx playwright install chromium
npm test
npm run screenshot   # rebuilds docs/screenshot.png
```

Tests need `openssl`. They run against a local stand-in for claude.ai, never the real site.

| File | Role |
| --- | --- |
| `page-rules.js` | Every assumption about claude.ai's page |
| `state.js` | Which light to show, as plain logic |
| `content.js`, `background.js` | Watch the page; store and switch |
| `panel.*`, `i18n.js` | The panel and its text |

## License

[MIT](LICENSE)

---

## 对话红绿灯（中文说明）

Chrome 侧边面板，把 claude.ai 的 Chat、Cowork 和 Code 对话列在一起，用灯标出哪些在跑、哪些做完了、哪些在等你。

> 非官方工具，适用于 claude.ai，与 Anthropic 无关。

**灯**：绿色已完成，蓝色运行中，黄色等你回复，红色失败，灰色是装扩展前的旧对话。完成的对话会一直留在列表里，直到你继续聊或归档；标题加粗表示还没点开过。

**功能**
- 点击切换：对话已经开着就跳到那个标签页，页面保持原样；没开着就新开标签页。不会占用你当前的页面
- 两级分组，可以重命名
- 分组、子分组和对话都能拖动排序（或按 Alt+↑/↓），顺序固定，状态变化不会让它们换位置
- 点按钮或按 <kbd>E</kbd> 归档，只影响面板，不影响 claude.ai
- 字号 80% 到 200%

**面板语言**：默认跟随浏览器，也可以在 **Aa** 里选。支持英语、简体中文、繁体中文、日语、韩语、西班牙语、葡萄牙语（巴西）、法语、德语、意大利语、印尼语、印地语。除简体中文外，译文还没有母语者审过。

**安装**
1. 下载这个仓库，解压到固定位置
2. 打开 `chrome://extensions`，开启“开发者模式”
3. 点“加载已解压的扩展程序”，选 `extension` 文件夹
4. 点红绿灯图标，再打开一次 `https://claude.ai/code`

本地 Claude Code 对话需要开启 Remote Control（`/remote-control`）才会出现。

**已知限制**：只认英文界面的 claude.ai；只显示侧边栏里有的对话；红灯的识别还没用真实的失败对话验证过；只对照过一个账号的页面。

**隐私**：只读取你打开的 claude.ai 页面上的对话标题、链接和状态，不读正文，不联网。数据存在本机浏览器里，删除扩展会一起清空。

**许可证**：[MIT](LICENSE)，可以自由使用和修改，保留版权声明即可。

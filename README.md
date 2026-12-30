# Chat Traffic Light 对话红绿灯

A Chrome side panel that lists your claude.ai Chat, Cowork and Code conversations together, with a light for each one, so you can see what is running, what is done and what is waiting for you.

[中文说明](#中文说明)

![The panel sorted by status, sorted by group, and a row with its archive button](docs/screenshot.png)

> Unofficial. Works with claude.ai, but is not affiliated with or endorsed by Anthropic.

## Lights

| Light | Meaning |
| --- | --- |
| Yellow | Waiting for your input. Opening it doesn't clear it; replying does |
| Red | Failed |
| Blue | Running |
| Green | Done. Stays listed until it runs again or you archive it. A bold title means you haven't opened it yet |
| Grey | Older conversations from before you installed the extension |

## What it does

- Click a conversation to switch to it. Cmd/Ctrl-click opens a new tab
- Two levels of groups. Drag conversations in, or use the ⋯ menu
- Archive with the button or <kbd>E</kbd>. This only tidies the panel; nothing changes on claude.ai
- Text size from 80% to 200%, and 12 interface languages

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
```

| File | Role |
| --- | --- |
| `page-rules.js` | Every assumption about claude.ai's page |
| `state.js` | Which light to show, as plain logic |
| `content.js`, `background.js` | Watch the page; store and switch |
| `panel.*`, `i18n.js` | The panel and its text |

---

## 中文说明

Chrome 侧边面板，把 claude.ai 的 Chat、Cowork 和 Code 对话列在一起，用灯标出哪些在跑、哪些做完了、哪些在等你。

> 非官方工具，适用于 claude.ai，与 Anthropic 无关。

**灯**：黄色等你回复，红色失败，蓝色运行中，绿色已完成，灰色是装扩展前的旧对话。完成的对话会一直留在列表里，直到你继续聊或归档；标题加粗表示还没点开过。

**功能**：点击切换；两级分组，可以拖动；点按钮或按 <kbd>E</kbd> 归档，只影响面板，不影响 claude.ai；字号 80% 到 200%；12 种界面语言。

**安装**
1. 下载这个仓库，解压到固定位置
2. 打开 `chrome://extensions`，开启“开发者模式”
3. 点“加载已解压的扩展程序”，选 `extension` 文件夹
4. 点红绿灯图标，再打开一次 `https://claude.ai/code`

本地 Claude Code 对话需要开启 Remote Control（`/remote-control`）才会出现。

**已知限制**：只认英文界面的 claude.ai；只显示侧边栏里有的对话；红灯的识别还没用真实的失败对话验证过；只对照过一个账号的页面。

**隐私**：只读取你打开的 claude.ai 页面上的对话标题、链接和状态，不读正文，不联网。数据存在本机浏览器里，删除扩展会一起清空。

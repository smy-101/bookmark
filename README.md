# 书签新标签页

一个只读、纯本地的 Chrome 新标签页扩展：把 Chrome 原生**书签**按**文件夹**分组展示，支持不用切输入法的本地**拼音搜索**。书签照旧在 Chrome 里整理和同步，本**扩展**只负责显示和查找，永不修改书签、永不联网。

[![Release](https://img.shields.io/github/v/release/smy-101/bookmark)](https://github.com/smy-101/bookmark/releases/latest)

## 功能

- **浏览**：左侧**侧栏**列出 Chrome 的**文件夹**树（**书签栏**、**其他书签**，非空时还有「移动设备书签」）；**主视图**把**当前文件夹**的内容按**分组**排开——标题下先是直属书签（没有同名分组头），之后每个非空子文件夹各一组，分组头整行可点进入，更深一层子文件夹与空的子文件夹显示为带数量的**芯片**（空的写「空」）。每条**书签**是一张**卡片**（图标块、标题、域名），点击在新标签页打开，中键或 Ctrl/⌘ 点击**后台打开**；**不可打开书签**的卡片在域名后面直接写出原因。
- **搜索**：按 `/` 或点工具栏搜索入口打开**搜索面板**，输入即搜标题、域名（含端口），支持拼音搜索的三种写法：全拼（`xiaohongshu`）、首字母（`xhs`）、混输（`xiaohs`）；命中片段用焦点色标出，不可打开书签排在结果最后并写出原因。`↑` `↓` 只在可打开的结果里选择，Enter 打开，Ctrl/⌘+Enter 或中键后台打开；中文输入法选字时的 Enter / Esc 不会误触发。拼音库只在出现搜索意图时按需加载。
- **外观与偏好**：**主题**跟随系统 / 浅色 / 深色，**视图**网格 / 列表；主题、视图、侧栏是否收起在所有新标签页之间同步并在重启后保留；新标签页回到上次浏览的文件夹；第一帧就是正确主题，不闪白。
- **快捷键与说明**：按 `?`（Shift+/）或点侧栏底部「快捷键与说明」，查看全部快捷键和规则。
- **窄屏也用得了**：窗口 ≤ 900px 时侧栏收成抽屉（工具栏开关或 `[` 打开，Esc / 点遮罩关闭），320px 宽起不横向滚动；列表视图是紧凑的多列单行；空态、错误态和读取中的骨架都有对应界面。
- **只读、安静**：没有壁纸、资讯、推荐、广告和统计，界面全部为简体中文；只用系统字体，不加载任何远程资源。

## 安装

扩展还没有上架 Chrome Web Store，目前通过 GitHub Release 手动加载：

1. 到 [Releases](https://github.com/smy-101/bookmark/releases/latest) 下载最新版的 `bookmark-newtab-<版本>-chrome.zip`，解压到一个不会被删掉的目录。
2. 在 Chrome 地址栏打开 `chrome://extensions`，打开右上角的「开发者模式」。
3. 点「加载已解压的扩展程序」，选择第 1 步解压出来的目录（里面有 `manifest.json`）。
4. 打开新标签页（`Ctrl+T`），看到的就是本扩展。

说明：

- 更新到新版本：清空原目录，把新的 zip 解压进去，再到 `chrome://extensions` 点本扩展卡片上的「重新加载」按钮。
- Chrome 对 `bookmarks` 权限的提示是「读取和更改您的书签」，这是它对该权限的固定措辞，不区分读写；本扩展实际只读取、不写入，见下文「只读与隐私」。

## 技术栈

[WXT](https://wxt.dev/) 0.20 + React 19 + TypeScript（strict）+ 纯 CSS + `pinyin-pro` 3.x，Manifest V3。没有后台脚本、内容脚本，不引入 UI 库。

## 开发命令

先安装依赖：

```bash
npm install
```

| 命令 | 作用 |
|---|---|
| `npm run dev` | WXT 开发模式。WSL 下 WXT 不自动开浏览器：在 Windows 侧 Chrome 里手动加载 `.output/chrome-mv3-dev`，页面走 `http://localhost:3000` |
| `npm run build` | 生产构建，输出可直接加载的 `.output/chrome-mv3` |
| `npm run typecheck` | `wxt prepare && tsc --noEmit` |
| `npm run lint` | ESLint（含只读守卫），零警告 |
| `npm test` | Vitest 单测（Seam 1：Chrome 边界），测试在 `tests/` |
| `npm run smoke` | 先构建，再用 Edge headless 加载真实扩展并跑冒烟断言（Seam 2：扩展边界），截图写到 `.scratch/smoke/` |
| `npm run zip` | 生产构建并打成 `.output/bookmark-newtab-<版本>-chrome.zip`，zip 根目录即 `manifest.json`，可直接上传 Chrome Web Store |

## 从源码构建并加载

只想使用扩展的话看上面的「安装」；这一节面向要改代码的人。

1. 运行 `npm run build`（或开发模式 `npm run dev`）。
2. 在 Chrome 地址栏打开 `chrome://extensions`，打开右上角「开发者模式」。
3. 点「加载已解压的扩展程序」，选择 WSL 里的构建目录：

   ```text
   \\wsl.localhost\archlinux\home\shimy\workspace\bookmark\.output\chrome-mv3
   ```

   如果发行版、用户名或仓库路径不同，换成自己的 `.output/chrome-mv3` 对应的 UNC 路径（Windows 资源管理器地址栏可以直接粘贴）。开发模式则选择 `.output/chrome-mv3-dev`。
4. 打开新标签页（`Ctrl+T`）即可看到扩展接管后的页面。

> 说明：Windows 上的 Chrome 159 品牌版会忽略 `--load-extension`，所以自动冒烟只能用 Edge；手动「加载已解压的扩展程序」在 Chrome 里正常可用。

加载后可对照 [.scratch/newtab-core/acceptance.md](.scratch/newtab-core/acceptance.md) 逐条手动验收。

## 测试与冒烟

- **Seam 1（`npm test`）**：Vitest 在 node 环境测试 `src/domain`、`src/search`、`src/sync`、`src/preferences` 等纯逻辑（书签快照、同步协调器、网址策略、搜索引擎与拼音匹配、当前文件夹解析与回退、偏好存储），以及 ESLint 只读守卫本身。
- **Seam 2（`npm run smoke`）**：`scripts/smoke/run.ts` 在 Windows 临时目录建专用 profile 并预置固定书签夹具，用 Edge headless + Node 自带 WebSocket 直连 CDP，加载 `.output/chrome-mv3` 驱动真实新标签页，断言 manifest 权限 / CSP / 无后台脚本、DOM 与交互、快捷键、无控制台错误、无 CSP 违规、无网络请求，并截图到 `.scratch/smoke/`。需要 WSL2 + Windows 侧 Edge，可用环境变量 `EDGE_PATH` 覆盖 Edge 路径。脚本只按专用 `user-data-dir` 结束自己启动的浏览器进程并清理临时 profile，绝不碰用户自己的 Chrome / Edge。

## GitHub Actions 自动打包

工作流在 [`.github/workflows/package.yml`](.github/workflows/package.yml)，不需要任何 Secret：

| 触发 | 做什么 | 产物在哪 |
|---|---|---|
| 推送到 `main`、向 `main` 提 PR | `lint` → `typecheck` → `test` → `wxt zip` | 本次运行的构建产物（Actions 页面对应 run 的 Artifacts，保留 14 天） |
| 推送 `v<版本号>` 标签（须与 `package.json` 的 `version` 一致，否则失败） | 同上，并创建 GitHub Release | Release 页面的附件 `bookmark-newtab-<版本>-chrome.zip`，说明文字自动生成 |
| 在 Actions 页面手动触发 | 同上 | 构建产物 |

发一个版本的步骤：

1. 把 `package.json` 的 `version` 改成新版本并合并到 `main`。
2. 打标签并推送：`git tag v0.2.0 && git push origin v0.2.0`。
3. 等工作流跑完，Releases 页面就有带 zip 的新版本，用户按上面的「安装」加载；zip 也可以直接上传 Chrome Web Store。

冒烟（`npm run smoke`）需要 WSL2 + Windows 侧 Edge，不在 CI 里跑；发布前请在本地跑一次。

## 只读与隐私

- **永不写书签**（[ADR-0001](docs/adr/0001-只读书签.md)）：扩展只读取和监听 Chrome 原生书签，不创建、修改、移动或删除任何书签。全仓库只有 `src/platform/chrome/bookmarks.ts` 可以引用 `chrome.bookmarks`，ESLint 守卫由 `tests/readonly-guard.test.ts` 证明。
- **纯本地、零网络**（[ADR-0002](docs/adr/0002-纯本地禁网.md)）：没有后台脚本和内容脚本，扩展页 CSP 设置 `connect-src 'none'`，不加载任何远程资源；权限只有 `bookmarks`、`favicon`、`storage`。网站图标只从 Chrome 本机缓存读取，拼音库打包进扩展并按需加载。
- **不可打开书签**：地址不是 HTTP(S) 的书签（如 `chrome://` 内部页面、本地文件、`javascript:` 链接、带账号密码的地址）只会显示为禁用卡片，不能打开；`javascript:` 等危险地址无法被点开。

## 致谢

本项目参考了开源扩展 **Bookmark Native**（[github.com/zcp1997/chrome-nativemark](https://github.com/zcp1997/chrome-nativemark)，MIT 许可）的思路，包括按文件夹分组展示书签、拼音搜索、新标签页原生链接与外观菜单等取舍。仅借鉴设计思路与交互取舍，未复制其代码；本项目同样感谢开源社区。

# 书签新标签页（Bookmark Newtab）

一个只读的 Chrome 新标签页扩展：把 Chrome 原生书签按**文件夹**分组展示，支持不用切输入法的本地搜索（拼音全拼 / 首字母 / 混输、域名）。技术栈：WXT + React 19 + TypeScript（strict）+ 纯 CSS + `pinyin-pro`。术语见 `GLOSSARY.md`，决策见 `docs/adr/`，当前功能 spec 与票见 `.scratch/`。

## 硬约束

- **永不写入书签**（ADR-0001）：只有书签只读适配器（`src/platform/chrome/bookmarks.ts`，ESLint 守卫只对这个文件放行）可以引用 `chrome.bookmarks`，且只能调用 `getTree` 和只读事件；由 ESLint `no-restricted-properties` 守卫，守卫本身由 `tests/readonly-guard.test.ts` 证明。
- **纯本地、零网络**（ADR-0002）：没有后台脚本、没有内容脚本，CSP `connect-src 'none'`；权限只有 `bookmarks`、`favicon`、`storage`，不得新增。
- 非 HTTP(S) 的书签是**不可打开书签**：只能展示，不能打开。
- 界面只有简体中文；不引入 UI 库、不加壁纸和资讯。

## 命令

| 命令 | 作用 |
|---|---|
| `npm run dev` | WXT 开发模式（WSL 下 WXT 不自动开浏览器：在 Windows 侧 Chrome 里手动「加载已解压的扩展程序」`.output/chrome-mv3-dev`，走 `http://localhost:3000`） |
| `npm run build` | 生产构建，输出 `.output/chrome-mv3` |
| `npm run typecheck` | `wxt prepare && tsc --noEmit` |
| `npm run lint` | ESLint（含只读守卫），零警告 |
| `npm test` | Vitest 单测（Seam 1：Chrome 边界），测试在 `tests/` |
| `npm run smoke` | 先 `build`，再跑 Edge headless 冒烟（Seam 2：扩展边界），脚本在 `scripts/smoke/`，截图到 `.scratch/smoke/`；需要 WSL2 + Windows 侧 Edge，`EDGE_PATH` 可覆盖 Edge 路径 |
| `npm run zip` | 生产构建并打成 `.output/bookmark-newtab-<版本>-chrome.zip`（zip 根目录即 `manifest.json`，可直接上传商店）；GitHub Actions 在推送 `main` / PR 时自动执行并上传产物，推送 `v<版本>` 标签时另建 Release（`.github/workflows/package.yml`） |

## 编码标准

- TypeScript strict；禁止 `any`，用类型收窄代替非空断言；数据结构 `readonly` 优先。
- `domain`、`search`、`sync` 是纯逻辑：不碰 DOM、不引用 `chrome`。Chrome 相关一律走 `platform/chrome/*` 的小适配器，签名是普通函数，便于在测试里注入假实现。
- 书签快照不可变：每次提交整体重建，不做增量修改。
- React 组件用 `memo` 包裹列表项和行；高频状态走外部 store 或局部 state，避免整页重渲染。
- 纯 CSS + CSS 变量做主题（根元素 `data-theme`）；不用 CSS-in-JS，不用内联样式做布局。
- 测试只测外部行为，不测实现细节：逻辑在 Seam 1（假书签树进、结果出），界面在 Seam 2（真实扩展 + CDP）；不写 jsdom 组件测试。Seam 1 测试放 `tests/`；Seam 2 在 `scripts/smoke/run.ts` 里按票追加断言，书签夹具与期望值只在 `scripts/smoke/fixture.ts` 改。
- 用户可见文案用 `GLOSSARY.md` 的术语，全部简体中文。
- 冒烟脚本只结束自己启动的浏览器进程（按专用 user-data-dir 匹配），绝不碰用户自己的 Chrome / Edge。

## Agent skills

### Issue tracker

Issues and specs live as markdown files under `.scratch/` (local-markdown tracker). See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles are used verbatim (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

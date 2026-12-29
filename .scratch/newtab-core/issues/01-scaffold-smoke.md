# 01: 脚手架与冒烟骨架

Spec: `.scratch/newtab-core/spec.md`（技术栈与构建、只读边界、Testing Decisions）。术语见 `GLOSSARY.md`，硬约束见 `AGENTS.md`。

**What to build:** 一个可开发、可构建、可测试、可冒烟的**扩展**骨架。新标签页先只显示「书签新标签页」占位标题；`npm run dev / build / typecheck / lint / test / smoke` 全部可用；manifest 的约定（三项权限、CSP、新标签页覆盖、无后台脚本）到位并由冒烟脚本校验；只读守卫生效。后续每张票都在这套骨架上加功能、加断言。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `npm install` 后 `npm run build` 产出可直接「加载已解压的扩展程序」的目录（`.output/chrome-mv3`），在 Edge / Chrome 里新标签页显示「书签新标签页」占位标题，控制台无错误
- [ ] manifest：MV3；名称「书签新标签页」；版本 0.1.0；简体中文描述；权限恰好是 `bookmarks`、`favicon`、`storage`；`chrome_url_overrides.newtab`；没有 background、content_scripts、host_permissions、web_accessible_resources；CSP 与 spec 一致（`connect-src 'none'` 等）；图标 16 / 32 / 48 / 128 为占位 PNG（由一张书签形状的 SVG 生成）
- [ ] ESLint `no-restricted-properties`：书签只读适配器以外引用 `chrome.bookmarks` 报错；适配器内引用 create / update / move / remove / removeTree / import 报错；用一个 lint 测试（对临时违规源码跑 lint）证明守卫有效
- [ ] Vitest（node 环境）配置好，`npm test` 跑通；`npm run typecheck`、`npm run lint` 跑通
- [ ] `npm run smoke`：在 Windows 临时目录建专用 profile 并预置固定书签夹具（中文标题、多级文件夹、带端口地址、不可打开书签）；headless 启动 Edge，`--load-extension` 指向构建产物的 UNC 路径；CDP 打开新标签页后断言：manifest 上述约定、页面标题为占位标题、无控制台错误 / CSP 违规 / 网络请求；截图到 `.scratch/smoke/`；结束时只结束自己启动的进程（按专用 user-data-dir 匹配）并清理临时 profile；失败时退出码非 0
- [ ] Edge 路径可用环境变量覆盖（默认 `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`）；WSL 发行版名自动获取（`WSL_DISTRO_NAME`），不写死
- [ ] `.gitignore` 覆盖 `node_modules`、`.output`、`.wxt`、`.scratch/smoke/`
- [ ] `AGENTS.md` 命令表与 `package.json` scripts 一致

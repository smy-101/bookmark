# 01: 脚手架与冒烟骨架

Spec: `.scratch/newtab-core/spec.md`（技术栈与构建、只读边界、Testing Decisions）。术语见 `GLOSSARY.md`，硬约束见 `AGENTS.md`。

**What to build:** 一个可开发、可构建、可测试、可冒烟的**扩展**骨架。新标签页先只显示「书签新标签页」占位标题；`npm run dev / build / typecheck / lint / test / smoke` 全部可用；manifest 的约定（三项权限、CSP、新标签页覆盖、无后台脚本）到位并由冒烟脚本校验；只读守卫生效。后续每张票都在这套骨架上加功能、加断言。

**Blocked by:** None (can start immediately)

**Status:** done

- [x] `npm install` 后 `npm run build` 产出可直接「加载已解压的扩展程序」的目录（`.output/chrome-mv3`），在 Edge / Chrome 里新标签页显示「书签新标签页」占位标题，控制台无错误
- [x] manifest：MV3；名称「书签新标签页」；版本 0.1.0；简体中文描述；权限恰好是 `bookmarks`、`favicon`、`storage`；`chrome_url_overrides.newtab`；没有 background、content_scripts、host_permissions、web_accessible_resources；CSP 与 spec 一致（`connect-src 'none'` 等）；图标 16 / 32 / 48 / 128 为占位 PNG（由一张书签形状的 SVG 生成）
- [x] ESLint `no-restricted-properties`：书签只读适配器以外引用 `chrome.bookmarks` 报错；适配器内引用 create / update / move / remove / removeTree / import 报错；用一个 lint 测试（对临时违规源码跑 lint）证明守卫有效
- [x] Vitest（node 环境）配置好，`npm test` 跑通；`npm run typecheck`、`npm run lint` 跑通
- [x] `npm run smoke`：在 Windows 临时目录建专用 profile 并预置固定书签夹具（中文标题、多级文件夹、带端口地址、不可打开书签）；headless 启动 Edge，`--load-extension` 指向构建产物的 UNC 路径；CDP 打开新标签页后断言：manifest 上述约定、页面标题为占位标题、无控制台错误 / CSP 违规 / 网络请求；截图到 `.scratch/smoke/`；结束时只结束自己启动的进程（按专用 user-data-dir 匹配）并清理临时 profile；失败时退出码非 0
- [x] Edge 路径可用环境变量覆盖（默认 `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`）；WSL 发行版名自动获取（`WSL_DISTRO_NAME`），不写死
- [x] `.gitignore` 覆盖 `node_modules`、`.output`、`.wxt`、`.scratch/smoke/`
- [x] `AGENTS.md` 命令表与 `package.json` scripts 一致

## Comments

**2026-12-29 实现完成。** 版本取舍：WXT `^0.20.27`（按 spec 取 0.20 线，不用 0.21）、TypeScript 5.9（typescript-eslint 还不支持 TS 7）、ESLint 10、Vitest 5、React 19.3。`chrome_url_overrides.newtab` 由 WXT 根据 `entrypoints/newtab` 自动生成，不手写。

验证：`typecheck` / `lint` / `test`（15 项守卫用例）/ `smoke`（25 项断言）全绿；并故意做过三种破坏确认冒烟会红、退出码非 0：manifest 多出权限 + background + CSP 改宽、页面里 `console.error`、页面里 `fetch()` 触发 CSP 违规。临时 profile 与 Edge 进程结束后无残留。

给后续票的事实（Edge 159 headless 实测，写在冒烟脚本注释里）：

- `chrome.bookmarks.getTree()` 返回的节点**没有 `type` 字段**（Edge 实测：网址节点和文件夹节点都不写 `type`，`BookmarkTreeNode.type` 本来就是可选的）：书签看 `url`，文件夹看 `children`。Edge 只在根文件夹上多给一个 `folderType`（Edge 私有），不要依赖。
- Edge 把根文件夹标题本地化为「收藏夹栏 / 其他收藏夹」，且「移动设备书签」为空时**不返回第三个根**（根 id 仍是 0 / 1 / 2）：根文件夹识别不能靠标题，也不能假设恰好三个根。
- 夹具文件 `Default/Bookmarks` 的 `checksum` 留空即可，Edge 照常读取；`npm run dev` 在 WSL 下不会自动开浏览器，要手动加载 `.output/chrome-mv3-dev`（开发构建里 WXT 自带 reload 用的 background 和放宽的 CSP，只在 dev 存在）。

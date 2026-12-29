# 03: 网址策略、卡片与网站图标

Spec: `.scratch/newtab-core/spec.md`（网址策略、卡片、网站图标、Testing Decisions）。

**What to build:** 主视图里的每条**书签**变成一张可点击的**卡片**：32 px 网站图标、标题、域名。可打开的书签是原生链接，普通点击在新标签页打开、中键或 Ctrl/⌘ 点击后台打开；**不可打开书签**（`chrome://`、本地文件、`javascript:`、带账号密码等）显示为禁用卡片并说明原因；图标缺失时显示首字母占位。

**Blocked by:** 02 书签快照与只读同步

**Status:** done

- [x] Seam 1 网址分类测试：http / https 可打开；显示域名去掉前导 `www.`、非默认端口追加 `:端口`；带账号密码、`chrome://`、`file://`、`javascript:`、`data:`、`about:`、无法解析的地址都是不可打开书签，各有原因文案
- [x] 网址分类在构建快照时对每条书签做一次，结果存在快照里
- [x] 卡片：可打开书签渲染为原生链接（`target="_blank"`、`rel="noopener noreferrer"`），普通点击新标签页打开，中键 / Ctrl / ⌘ 点击后台打开（浏览器默认行为，不写自定义处理）
- [x] 不可打开书签：不可点击、不可聚焦成链接，禁用样式，悬停显示原因，使用通用图标
- [x] 网站图标通过 `favicon` 权限从 Chrome 本机缓存读取（`_favicon` 地址），只对可打开书签请求；加载失败显示首字母占位，底色由主机名哈希到一组柔和色；占位在深浅主题下都可读
- [x] 无标题书签显示「无标题」，副标题显示域名
- [x] 卡片组件用 `memo` 包裹；列表更新不导致无关卡片重渲染
- [x] 冒烟：卡片数等于直属书签数；夹具里的不可打开书签带禁用样式和原因；可打开书签是 `<a>` 且 `target="_blank"`；无 CSP 违规、无网络请求（图标请求是扩展自身地址）；截图
- [x] `npm test`、`npm run typecheck`、`npm run lint`、`npm run smoke` 全绿

## Comments

**2026-12-29 实现完成。** 模块：`src/domain/url.ts`（`classifyUrl` + `UNOPENABLE_REASON`）、`src/domain/snapshot.ts`（`SnapshotBookmark.classification`）、`src/platform/chrome/favicon.ts`（`faviconUrl`）、`src/ui/favicon.ts`（`hasCachedFavicon`）、`src/ui/avatar.ts`（`firstLetter` / `hueIndex`）、`src/ui/bookmark-card.tsx`、`src/ui/bookmark-list.tsx`、`entrypoints/newtab/style.css`。

验证：`typecheck` / `lint` / `test`（51 项：网址分类 9、快照 14、当前文件夹 5、同步协调器 8、只读守卫 15）/ `smoke`（36 项）全绿；浅色占位对比度 5.06、深色 5.16。

给后续票的事实：

- **`_favicon` 的真实行为（与 spec 的假设不同）**：扩展的 `_favicon` 端点走 Chromium `extensions::favicon_util::GetFaviconForExtensionRequest`（`chrome/browser/extensions/favicon/favicon_util.cc`），用 favicon2 解析器（只认 `pageUrl`、`size`、`fallbackToHost` 等），**但 `forceEmptyDefaultFavicon` / `showFallbackMonogram` 在这条路径上不生效**；缓存里没有图标时它**不报错**，而是返回 Chrome 默认地球图标（200，按 NativeTheme 分深浅、按 size 选 16/32/64 资源）。`onError` 因此永远不会因图标缺失而触发。
- **缺失判断的实现**：`src/ui/favicon.ts` 用一次必然缺失的地址（`FAVICON_PROBE_PAGE_URL = 'https://bookmark-newtab.invalid/'`）取默认图标的 32×32 canvas 像素指纹（模块级缓存一次），再把每条书签的图标画到 32×32 画布比指纹：相同 / 加载失败 → 当缺失。`Favicon` 组件先渲染首字母占位，确认有真图标才换成 `<img>`（不会有地球图标闪现，也不会有破图）。探针 URL 是与冒烟夹具共享的契约（`scripts/smoke/fixture.ts` 的 `FAVICON_PROBE_PAGE_URL`），改一处要改两处；冒烟断言它恰好出现 1 次、其余图标请求都只针对可打开书签。搜面板里要图标可直接复用 `faviconUrl`。
- **卡片 DOM 契约（票 04 / 05 改界面时用）**：`ul.cards[role="list"] > li.card`；可打开：`li.card > a.card__body[href][target="_blank"][rel="noopener noreferrer"]`，禁用：`li.card.card--disabled[title=原因] > div.card__body`；内部是 `.card__favicon`（真图标）或 `.card__avatar[data-hue=0..7]`（首字母占位）或 `.card__generic`（不可打开书签的断链通用图标）、`.card__text > .card__title + .card__host`，禁用卡片额外有一个 `.card__reason.visually-hidden`（给辅助技术读原因）。冒烟探测表达式是 `scripts/smoke/run.ts` 的 `CARD_EXPRESSION`。
- **快照上的网址分类**：`SnapshotBookmark.classification: UrlClassification`，形状 `{ openable: true, displayHost }` 或 `{ openable: false, displayHost, reason }`。原因文案常量在 `src/domain/url.ts`（`UNOPENABLE_REASON`：地址无效 / 带账号密码的地址 / 内部页面暂不支持打开（chrome:、edge:、about:）/ 本地文件暂不支持打开 / 出于安全限制不可打开（含 javascript:、data:、其他非 HTTP(S)））。非 HTTP(S) 的 `displayHost` 是原始地址（原样显示）；带账号密码的 HTTP(S) 只显示主机名，不把账号密码上屏。卡片与搜索都读 `classification`，不要再解析地址。
- **占位调色板**：`style.css` 的 `.card__avatar[data-hue='0'..'7']` 设 `--avatar-hue`（8 个色相），底色/字色用 `light-dark(hsl(...))`，跟随 `color-scheme`（票 07 设 `data-theme` 时记得把 `color-scheme` 也切过去，占位会自动跟着变）。`firstLetter` 取标题里第一个字母或数字（跳过 emoji/标点，拉丁转大写），`hueIndex` 是主机名（去端口）的 FNV-1a 模 8。冒烟用 `Emulation.setEmulatedMedia` 切深浅各验一次对比度 ≥ 4.5（浅色 5.06、深色 5.16）。
- **冒烟夹具改动**：把「书签管理器」（`chrome://bookmarks/`，内部页面）从「工作」移到「书签栏」，并在「书签栏」加一条无标题书签（`https://example.com/`），好让票 03 在初始页就能断言禁用卡片与无标题卡片；「工作」现在是 GitLab、Jenkins、本地说明。`EXPECTED_BAR_ROWS` 换成 `EXPECTED_BAR_CARDS`（`title / host / openable / url / reason? / placeholder?`），票 02 的断言改成 `sameRows` 比 `title + host`。
- **冒烟新增断言**：卡片细节（链接属性 / 禁用态 / 悬停原因 / 通用图标 / 无图标请求）、首字母占位与色相档、图标请求集合（4 个可打开书签 + 1 个探针，不请求不可打开书签）、深浅对比度、`newtab-dark.png` 截图。实时跟随（票 02）的创建用例在图标探针之后跑，不影响图标请求集合断言。
- **`memo`**：`BookmarkCard` 只收原始类型 props（`displayName / url / displayHost / openable / reason`），快照整体重建时内容没变的卡片不重渲染。
- **spec 原文未改**：spec「网站图标」写的是「加载失败显示首字母占位」，实际是「默认地球图标可由像素指纹识别为缺失」，行为对齐用户故事 14「没有图标或图标加载失败时显示首字母占位」，是否回写 spec 由用户定。

**2026-12-29 code-review 修复（`2f6a0fd` 之后）。** 两轴审查无硬性违规，以下判断性意见已改：

- `classifyUrl`：带账号密码的判断提到协议分支之前（`ssh://user:pw@host/` 以前会归成「出于安全限制」并把密码上屏，现在是「带账号密码的地址」+ 只显示主机名）；`www.` 整串时原样保留，副标题不留空；可打开书签的分类多了 `hostname`（去掉 `www.`、不带端口），`src/ui/bookmark-card.tsx` 不再用正则从 `displayHost` 反解析主机名。
- `UrlClassification` 的 `hostname` 在可打开分支上（不可打开没有真正的主机名）；`BookmarkCard` 的 `reason` 改回 `UnopenableReason | null`；`BookmarkList` 用 `cardPropsOf` 拆原始类型 props。
- `src/ui/hash.ts` 抽出 `fnv1a`：`hueIndex` 与 favicon 像素指纹共用。`faviconUrl(pageUrl)` 去掉没人传的 `size` 参数（固定 32）；`AVATAR_HUES`、探针地址不再导出。
- `src/ui/favicon.ts`：`hasCachedFavicon` 按 URL 缓存结果；默认图标指纹按当前 `prefers-color-scheme` 分档缓存（主题切换后不会失配把缺失判成有图标）。
- 禁用卡片不再整块 `opacity: 0.6`（叠在 60% 副标题上对比度约 2.5:1），改为虚线边 + 弱化标题（68%）+ `cursor: not-allowed`；冒烟断言禁用光标，并把对比度检查扩展到卡片文字（`.card__title` / `.card__host`）+ 首字母占位，半透明颜色先叠到实际背景再算（浅色 5.06 / 深色 5.16）。
- 没改的：`edge:` 归为内部页面（冒烟用 Edge，无害）；spec 里「加载失败显示首字母占位」的措辞漂移仍留给用户定。

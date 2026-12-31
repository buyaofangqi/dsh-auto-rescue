# 更新日志 / Changelog

本文件记录 `dsh-auto-rescue`（原名 `dsh-auto-continue`，v2.2.0 起改名）的所有重要版本变更，**每个版本均提供中文与英文说明**。格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与[语义化版本](https://semver.org/lang/zh-CN/)。
All notable changes to `dsh-auto-rescue` (renamed from `dsh-auto-continue` in v2.2.0) are documented here in **Chinese and English**, following Keep a Changelog and Semantic Versioning.

## [2.2.0] - 2026-12-31

### 中文更新说明

- **全栈改名（避免同名冲突）**：原名称 `dsh-auto-continue` 在 npm 与插件市场详情页已被他人同名项目占用，因此统一改名为不带任何用户名后缀的独立名称 **`dsh-auto-rescue`**（中文名「模型自动救援」，英文名「Model auto rescue」）。已确认该名称在 npm、GitHub 全站、dsh.so 三处均无占用。
- **同步改名的所有位置**：
  - 包名（`package.json` / `package-lock.json`）与 GitHub 仓库名（`buyaofangqi/dsh-auto-rescue`，保留原 stars 与提交历史）；
  - Cordis 插件入口 ID 与 Bundle 名称（`cordis.patch.yml` 中的 `id: dsh-auto-rescue`）、设置面板插槽 ID；
  - 本地状态与配置接口路由：由 `/api/dsh-auto-continue/status` 改为 `/api/dsh-auto-rescue/status`（仍走宿主鉴权通道）；
  - 前端 i18n 命名空间（`dshAutoRescue`）、界面中文标题「模型自动救援」、插件市场多语言标题（`locale/zh.json` 的「模型自动救援」与 `locale/en.json` 的「Model auto rescue」）。
- **文档与说明中英双语化及勘误**：
  - `README.md` 改为打开即见的**中英双语完整全文**（上半部分中文、下半部分英文），并保留纯中文 `README.zh.md`；
  - `CHANGELOG.md` 改为**中英双语**，补全 2.2.0 与 2.1.0 的中文更新细节；
  - 修正 README 中残留的 `2.1.0` 版本徽章和错误的 `dsh-auto-rescue-2.1.0.tgz` 链接，统一指向真实存在的 `v2.2.0` Release 附件；
  - 修正 `locale/zh.json` 中文标题仍为「模型自动继续」以及描述版本号滞后的问题；修正历史 CHANGELOG 中旧包名被批量替换污染的问题；
  - Release 发布流水线改为**必须写入具体更新正文**（从本 CHANGELOG 提取对应版本的中英文段落），不再只生成一行链接。
- **升级注意事项（重要）**：由于包名与插件 ID 已改变，**从 v2.1.0 或更早的 `dsh-auto-continue` 升级时，请先卸载旧插件 `dsh-auto-continue`，再安装新插件 `dsh-auto-rescue`**（在 `cordis.patch.yml` 中把原配置段落的 `id` 和 `name` 改为 `dsh-auto-rescue` 即可保留 `autoContinueMaxTokens` 等自定义配置）。v2.1.0 的功能与预设均完整保留。
- **质量验证**：38 项离线自动化测试全部通过（含市场 schema、dsh.so 静态安全扫描 0 critical / 0 warning、宿主接口与配置持久化、恢复状态机等）；GitHub Actions CI 与 Release 流水线均通过。

### English Release Notes

- **Full-stack rename to avoid collisions**: renamed from `dsh-auto-continue` to **`dsh-auto-rescue`** (display name: Model auto rescue / 模型自动救援) across the package manifest, GitHub repository, Cordis bundle entry id, settings slot, API route (`/api/dsh-auto-rescue/status`), i18n namespace (`dshAutoRescue`), and UI/locale titles. No username suffix added. Verified unused on npm, GitHub, and dsh.so.
- **Bilingual documentation & fixes**: `README.md` now contains both the full Chinese and full English documentation on one page; `CHANGELOG.md` is bilingual with detailed notes; fixed stale 2.1.0 badges and broken `dsh-auto-rescue-2.1.0.tgz` links (now pinned to `v2.2.0`); fixed `locale/zh.json` title which still read the legacy name; fixed pre-rename package-name references in historical changelog entries; release workflow now writes detailed release bodies from this changelog instead of a bare compare link.
- **Upgrade note**: because the package and plugin IDs changed, **uninstall `dsh-auto-continue` before installing `dsh-auto-rescue`**. To keep custom settings such as `autoContinueMaxTokens: false`, update your `cordis.patch.yml` entry's `id` and `name` to `dsh-auto-rescue`. All v2.1.0 features and presets are unchanged.
- **Quality**: all 38 offline tests pass (including manifest/schema, offline dsh.so security scan, host/configEditor HTTP integration, and recovery state machine).

## [2.1.0] - 2026-12-31

### 中文更新说明

- **三档一键策略预设**：新增均衡守护（`balanced`，默认）、保守安静（`conservative`，只做轮内重试、不自动发整轮续跑）、持久攻坚（`persistent`，更高轮内重试预算与更长 Retry-After 容忍）。单独调整字段会自动识别为「自定义」（`custom`）；**切换预设绝不覆盖你的自定义提示词 `messageText`，也不会擅自开启未知错误重试、其他错误续跑或子代理守护**。
- **全新双标签面板**：替代原先一屏到底的长表单。
  - 「守护策略」页：Hero 总览卡（实时状态徽标 + 总开关 + 三层恢复管线计数图）+ 按三层职责分组的策略卡片（第 2 层轮内重试、第 3 层整轮续跑、频率与退避节奏），高级选项折叠收纳，底部常驻安全红线提示。
  - 「运行实况」页：4 张 KPI 大数字卡片（轮内补位、成功救回、已发续跑、安全跳过）+ 近期活跃会话卡片（只显示短会话 ID、本地化动作与时间，**不展示原始报错正文**）+ 可按类型筛选的实时恢复事件流。
- **输入框下方一键暂停胶囊（`conversation.composer.dock`）**：在消息输入框下方常驻轻量胶囊，实时显示守护开关状态和待发续跑数量（`· N`），支持一键暂停/恢复、保存失败红色提示，组件卸载自动取消请求。
- **更精准的错误识别与计时器清理**：裸 nginx HTML 403 页面正确归类为网关拦截 `cf-block` 而不是误判为鉴权失败，真正的 401 `invalid_api_key` 仍坚决不重试；关闭任一开关会立即、精准地取消对应的待发计时器。
- **中英文档与质量工程**：全面重写 `README.zh.md`（作用一句话总结、7 类真实故障对照表、安全红线、能力边界、流程图与 4 道防死循环保险栓、安装与参数说明）；测试扩充至 38 项并加入 GitHub Actions CI 与 tag 触发的 Release 自动打包。

### English Release Notes

### Added (new UI, presets and ergonomics)

- **Redesigned settings dashboard (`settings.section`) and bundle config view (`plugins.bundle.config`)**:
  - **Hero overview card**: pulsing live/paused status dot with a dedicated badge (connection/save errors no longer reuse the run-status badge), one-click master toggle, and a live **three-layer pipeline diagram** showing official-handled count → in-turn retries and recoveries → followups sent and currently pending.
  - **Three one-click strategy presets**: `balanced` (均衡守护), `conservative` (保守安静 — in-turn recovery only, post-turn continuations off), and `persistent` (持久攻坚 — higher in-turn budget and longer Retry-After tolerance). `detectPreset(settings)` automatically reports `custom` when fields are individually tuned, and applying a preset **never overwrites `messageText`** or enables `retryUnknownErrors` / `followupOnOtherErrors` / `includeSubagents`.
  - **Two clean tabs** instead of one long settings form:
    - `守护策略` (Policy): three role-grouped cards for Layer 2 in-turn retry, Layer 3 post-turn continuation, and rate-limit/backoff pacing, plus a collapsible `Advanced` disclosure for subagent guarding, unknown-error switches and `messageText`, and a persistent safety red-line notice.
    - `运行实况` (Monitor): 4 KPI stat cards (in-turn retries, recoveries, followups sent, permanent skips), a **Recent active sessions** card (short session ID, localized last action, local timestamp, pending badge — never raw failure message bodies), and a **filterable event stream** (`All / In-turn / Followup / Skip` chip filters).
  - **Ambient composer dock pill (`conversation.composer.dock`)**: an optional lightweight pill rendered below the message composer showing live guard status (active/paused) and pending continuation count, with a one-click pause/resume toggle that updates immediately via optimistic local state.
- **`POST /api/dsh-auto-rescue/status` accepts `{"preset": "balanced" | "conservative" | "persistent"}`** (combinable with explicit field overrides, validated and merged atomically through `configEditor`).
- **Richer status telemetry**: `getStatus()` now exposes `preset`, `pendingByKind` (`error` vs `max-tokens` pending timers), `activeSessions` (last 30 minutes of recovery activity, sorted by recency, capped by retention), and `stats.inTurnCancelled`.
- **Surgical timer cancellation**: turning off `autoFollowup`, `autoContinueMaxTokens`, or `enabled` immediately cancels only the matching pending continuation timers rather than leaving stale timers running until fire time.

### Fixed (additional core review findings)

- **Preset application isolated from text and advanced risk toggles**: `applyPreset` uses an explicit allowlist (`PRESET_KEYS`) of strategy fields, preventing preset changes from clobbering user prompt customization.
- **Structural UI rendering cleanup**: refactored deeply nested element construction into flat panel variables (`heroCard`, `tabBar`, `policyPanel`, `monitorPanel`) and verified DOM tree closure via `node --check` and UI structure tests (all `details` disclosures keep content outside `summary`).
- **Expanded offline test suite to 37 tests**: added preset round-trip/merge tests, `POST preset` HTTP integration tests, kind-specific timer cancellation tests, telemetry assertions, EN/ZH dictionary key & placeholder parity tests, and CSS token checks.

## [2.0.1] - 2026-12-31

### 中文更新说明

- **区分「读取失败」与「保存失败」**：保存被校验拒绝或写入异常时明确提示「本次修改未写入，旧配置仍然生效」，不再误导用户去重启或重装插件；非 JSON 错误响应不再抛出原始解析报错。
- **输入草稿保护**：数字输入框只在用户真正修改过（dirty）时才提交，后台定时刷新绝不会用旧草稿覆盖你正在改的值；未改动的失焦不会触发写回。
- **无障碍与状态提示**：所有开关补充 `aria-label`，保存成功给出短暂的「已保存并生效」提示，事件时间使用本地时区，空事件文案更准确。

### Improved (settings UX from independent review)

- Separated load/connectivity errors from save/validation errors: save failures now explicitly state that **the edit was not written and previous settings remain active**, and no longer suggest restarting/reinstalling the plugin. Non-JSON POST error bodies are handled gracefully instead of leaking a raw JSON parse error.
- Status badge now reflects only run/pause/loading state; connection or save errors display in their own `role="alert"` banner.
- Draft inputs track a `dirty` flag set only by user edits, so background polling updates never get overwritten by an untouched stale draft on blur, and a blur without edits never POSTs back old values.
- Added `aria-label` to all `role="switch"` toggles, `aria-live="polite"` status text with a brief localized "Saved and applied" confirmation, local-timezone event timestamps, and accurate empty-event wording.

## [2.0.0] - 2026-12-31

### 中文更新说明（重大重构与安全修复）

- **修复核心致命 bug：轮内恢复在生产环境从未触发**。旧代码把 DSH waterfall 中 `next()` 返回的 `undefined`（官方 llm-retry 放弃重试的信号）误判为「已处理」而提前 return，导致轮内补位形同虚设；现已按真实契约修复并用真实测试覆盖。
- **修复续跑消息来源错误**：空续跑消息改用官方 `source: { kind: 'retry' }`（显示为紧凑的「继续生成」标记），不再渲染成空白用户气泡；非空自定义文本用 `{ kind: 'user' }` 并深冻结。
- **严格安全红线不可被高级开关绕过**：真 401、欠费/配额耗尽、上下文超长、模型不存在、普通 4xx、手动停止、`blocked` / `interrupted` 明确归为 `never`；子代理与侧边会话默认不自动驱动（可显式开启 `includeSubagents`）。
- **`Retry-After` 与退避抖动修复**：遵守 `Retry-After` 的退避抖动改为严格正向（1.00x~1.08x，绝不提前硬闯）；连续整轮失败续跑间隔按 1x→2x→4x 退避升级，防止对异常网关高频轰炸。
- **中途关开关立即生效、互不连坐**：退避睡眠中关闭开关，醒来后先重读最新配置再决定是否重试；关闭「报错续跑」不再连坐关闭「max-tokens 续写」，反之亦然。
- **外部消息插队立即取消待发续跑**：监听 `agent/inbox/spliced`，一旦用户排队新消息、steering 或子代理唤醒进入收件箱，立即取消待发续跑计时器，绝不重复唤醒或抢跑；整轮续跑准入改用官方原子 `agent.runMaintenance`。
- **移除磁盘状态文件与配置原子写入**：不再向 `~/.dsh` 写运行时状态 JSON（零磁盘写入）；配置修改统一通过宿主官方 `configEditor` 原子合并，严格校验参数类型、长度和未知字段（400/405/413/415）。

### Fixed (critical)

- **In-turn recovery never ran in production.** `handle()` returned early whenever `next()` resolved `undefined`, treating `undefined` as "do not handle". In DSH's `agent/request-finish` waterfall, `undefined` is precisely how official `llm-retry` and the loop's terminal handler report **"declined / not retried"**. The old unit tests hid this by mocking `next()` with a non-existent `{ kind: 'continue' }` decision. Tests now use the real contract and verify in-turn gap-fill fires when `next()` resolves `undefined`.
- **Duplicate/ineffective retry state keys.** `llm/retry` `policyKey` included per-attempt jittered `delayMs`, so every retry produced a different policy key and broke `llmRetry` projection accounting. `policyKey` is now a stable function of policy parameters only, and `retryId` is a fresh `randomUUID()` per chain.
- **Wrong continuation message source.** Empty continuation messages were sent as `source: { kind: 'user' }` with `content: []`, which rendered like a blank user bubble and failed `conversationContinuation` admission. Empty error continuations now use official `{ kind: 'retry', rpcId }` (rendered as the compact "continue generation" marker), and non-empty prompts use `{ kind: 'user', rpcId }`, deep-frozen like `createUserMessage`.
- **`retryUnknownErrors` was a dead switch.** `handle()` short-circuited on `cls.retryAllowed === false` before evaluating `retryUnknownErrors`, so unclassified errors could never be retried in-turn. Group permissions are now evaluated explicitly per stage (`inTurnGroupEnabled` / `followupGroupEnabled`).
- **`jitterRatio` was ignored and missing from `Config`.** `sanitizeSettings()` never read `jitterRatio` and `Config` did not declare it. Both are fixed and bounds-checked (`0..1`).
- **`Number(null)` turned cleared numeric config into `0`.** `sanitizeSettings()` coerced `null`/`""` to numbers; it now requires `typeof value === 'number'` and `Number.isFinite` strictly.

### Fixed (safety and concurrency)

- **Post-turn followups could race or pile up behind queued work.** Followup admission now uses official `agent.runMaintenance(...)` (atomic idle-phase claim) plus `agent.inbox` checks (`nextTurn` empty and no user messages in `nextStep`), matching `session-controller`.
- **Subagent failure notifications collided with auto-followup.** The plugin now observes `agent/inbox/spliced` with inserted items and cancels any pending followup timer immediately when external work (queued user prompt, steering, `subagent-settled` wake-up) enters the inbox, so a plugin timer never bundles behind or stacks on top of other wake-ups.
- **Repeated failures were retried too aggressively in followup.** Consecutive post-turn continuations inside the 15-minute window now escalate their delay (`1x -> 2x -> 4x ...`, capped at `maxDelayMs`) instead of hammering an unhealthy gateway every 5–12 seconds.
- **`Retry-After` cooldowns were violated.**
  - In-turn `Retry-After` jitter could be **negative** (`0.92x`), retrying a `120s` cooldown after `110.4s`. Jitter on honored cooldowns is now strictly positive (`1.00x` to `1.08x`, capped only by explicit user `retryAfterCapMs`).
  - Followup delays previously ignored `providerRetryAfterMs` entirely (so `521 Retry-After: 120` that reached `turn/end` was retried after 5–12s). Followup delays now never fire before the honored `Retry-After` cooldown.
- **Mid-backoff switch-off still retried.** If `enabled` or a category switch was turned off while an in-turn retry was sleeping, the retry still fired after the sleep. Live settings are now re-read after the wait.
- **Independent switches interfered with each other.**
  - Previously disabling `autoFollowup` also disabled `autoContinueMaxTokens`. They are now independent (`max-tokens` respects `enabled && autoContinueMaxTokens`; failed errors respect `enabled && autoFollowup`).
  - `retryNonOfficial` and `retryAfterOfficialExhausted` no longer cross-match official default codes (e.g. `TRANSPORT` socket cuts now stay in `officialFallback` while `UNKNOWN` `terminated` cuts go to `nonOfficial`).
  - Pending `max-tokens` timers check `autoContinueMaxTokens` at fire time instead of only `autoFollowup`.
- **Deterministic non-recoverable errors were only gated by soft defaults.** Context-window overflow, HTTP 401, non-Cloudflare HTTP 403, HTTP 402 / billing quota, unknown model, plain 4xx request rejections, explicit cancellation, and `turn/end` `blocked` / `interrupted` are now explicitly classified `never` and cannot be re-enabled by advanced switches. `QUOTA` with HTTP 429 or `Retry-After` is treated as rate limit, not billing.
- **Subagent and side sessions were auto-driven.** Sessions with `header.origin` `subagent` or `side` (or `delegationDepth > 0`) are no longer auto-retried or followed up by default. Opt-in setting `includeSubagents` added.
- **Per-turn retry counters and followup history maps could grow unbounded or linger after failed turns.** In-turn attempt state is now cleared on any `turn/end` with TTL/size pruning, and followup history/epoch maps are bounded.

### Improved (host integration, UI and packaging)

- **Safer config persistence.** `persistSettings` validates patches strictly (`400` on wrong types/unknown keys/overlong strings, `413` on bodies over 16 KiB, `415` on non-JSON content types, `405` with `Allow` header), picks entries from `configEditor.entries()` so `ConfigEditor.synchronize()` reference checks always pass, resolves `configEditor` dynamically, and writes inside `editor.edit` with an atomic per-key merge (preserving unrelated user config fields).
- **Removed runtime status file writes.** The plugin no longer writes `~/.dsh/dsh-auto-continue/runtime-status.json`, needs no filesystem permissions, and leaves no stale PID/version beacon behind.
- **Internationalized settings UI and manifest metadata.**
  - Added `locale/en.json` and `locale/zh.json` with plain-text `meta.title`, `meta.description`, `meta.detail`, exported via `./locale/*.json`.
  - Added single-image detail guides `docs/DETAIL.md` and `docs/DETAIL.zh.md` plus a self-contained 640×360 text-free `docs/preview.svg`.
  - Settings panel and bundle config view now localize all visible strings through `ctx.locale` + slot `locale` namespace (`zh` / `en` with English fallback), including structured recovery events.
  - Fixed invalid CSS variables: only official theme tokens verified from `Theme.listTokens` are used (old code referenced non-existent `--dsw-alias-card-fill` and `--dsw-alias-state-business-primary`).
  - Fixed number inputs committing on every keystroke (typing `20` wrote `2` then `20`): inputs now keep local draft state and commit validated/clamped values on blur or Enter.
  - Polling pauses while the page is hidden and aborts in-flight requests on unmount.
  - Added missing controls for `includeSubagents`, `retryUnknownErrors`, `followupOnOtherErrors`, backoff timings and `jitterRatio`.
- **Icon.** Replaced the 64×64 blue tile with an original 36×36 transparent-background glyph following `artwork.md` (no embedded background tile, no scripts/styles/text).
- **Supply-chain safety in docs.** Removed instructions suggesting installation from the bare npm package name `dsh-auto-continue`, which is **already owned by an unrelated third party on npm**. All documented installs pin GitHub Releases (`github:buyaofangqi/dsh-auto-continue#v2.0.0` or the release `.tgz` URL).
- **Engineering and CI.** Replaced script-only tests with `node:test` suites covering recovery contracts, host `Config`/HTTP/configEditor integration, manifest/display rules, theme-token usage, and an offline port of `dsh.so`'s static scanner rules. Added GitHub Actions CI (Node 22.19 and 24) and tag-triggered Release packaging.

## [1.1.0] - 2026-12-30

Initial local-only version (baseline imported into Git history as `chore: import local dsh-auto-continue v1.1.0 baseline`).


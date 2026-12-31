# dsh-auto-continue（DeepSeek Harness 模型中断自动继续插件）

[English](README.md) | 简体中文

一个遵循官方插件规范的独立第三方外挂插件：当 DeepSeek Harness 里的模型任务因**网关拦截、上游 5xx、流式断连、适配器重载竞态或输出截断**中断时，自动接管恢复，让长任务顺畅跑下去。

- **零源码修改**：不改 Harness 官方文件，也不改 OpenDesign Hub 等任何第三方插件文件，只使用官方公开的扩展点与生命周期接口。
- **不与官方重复**：严格遵循「**官方先处理 → 官方不管或放弃时本插件补位 → 整轮仍失败结束后再兜底续跑**」的顺序。
- **干净对话上下文**：优先使用轮内无感重试（不往对话里插任何消息）；整轮结束后的兜底续跑默认使用**官方「继续生成」按钮同款的空内容续跑消息（`content: []`）**，对话气泡里不会多出一条「继续」文字。

---

## 一、为什么做这个插件？（来自真实会话日志的故障分类）

对一组真实 DeepSeek Harness 会话记录（14 个会话文件）做全量回放统计，共出现 **36 次未正常完成（非 `completed`）的轮次结束**。它们并不是一种错误，而是 7 类不同根因：

| 原始现象（界面表现 / 日志 code） | 实测次数 | 真实根因 | 官方 `dsh-llm-retry` 行为 | 本插件策略（默认） |
| --- | ---: | --- | --- | --- |
| **「API 密钥无效」403 Cloudflare HTML**（`Attention Required! \| Cloudflare` / `Sorry, you have been blocked`） | 7 | 网关链路中个别中转出口 IP 被 Cloudflare WAF 拦截，403 HTML 被透传；客户端把 `401/403` 一律归类成 `AUTH` 显示「密钥无效」。**密钥本身没坏** | `AUTH` 不在默认 `retryableCodes` 中，**完全不重试** | 识别 HTML 拦截特征，轮内指数退避+抖动补位重试；耗尽后整轮兜底续跑 |
| **521 Web server is down / 504 Gateway time-out**（code=`SERVER`，带 `providerRetryAfterMs: 120000`） | 9 | 源站短暂过载/不可达。服务端返回 `Retry-After: 120`（120 秒），超过官方 `maxDelayMs` | 源码规定 `providerRetryAfterMs > maxDelayMs` 时 `normal` 模式**直接放弃（一次都不重试）** | 尊重 `Retry-After` 冷却建议（上限可配，默认 150 秒封顶并加 ±8% 抖动）后**轮内补位重试** |
| **Connect Timeout 连接超时**（`UND_ERR_CONNECT_TIMEOUT` / `OpenDesign transport failure`） | 4+ | 到网关的 TCP 连接在 10 秒内未建立（网络抖动或出口节点拥塞） | 官方会重试 5 次，**5 次全失败后放弃**，整轮报错终止 | 先让官方重试；官方耗尽放弃后若整轮失败，自动断点续跑兜底 |
| **流式中途断流 `terminated` / `ECONNRESET` / socket 断开**（code=`UNKNOWN` 等） | 1+（多步任务第 166 步等） | 流式响应传输途中 socket 被上游或中间链路掐断，undici 抛出 `terminated`，客户端归为 `UNKNOWN` | `UNKNOWN` 不在默认 `retryableCodes` 中，**不重试** | 识别断流关键词，轮内退避后重跑当前 step |
| **适配器未注册 `NO_ADAPTER`**（`no adapter registered for provider "..."`） | 4 | 插件热重载、配置切换或启动初始化瞬间，provider 适配器尚未完成注册的竞态；通常几秒后自动注册完成 | `NO_ADAPTER` 不在默认 `retryableCodes` 中，**不重试** | 短暂退避（上限 12 秒内）轮内重试，避开重载窗口 |
| **输出截断 `max-tokens`**（模型话没说完突然停住） | 2 | 单次回复达到 `maxTokens` 上限，轮次以 `kind: "max-tokens"` 结束 | 不属于 error，`llm-retry` 不处理 | 开启 `autoContinueMaxTokens` 时，轮次结束后自动发续跑消息接着写 |
| **用户手动停止 / 会话分叉 / 真密钥失效 / 欠费 / 模型名配错**（`aborted` 4 次、`forked` 1 次、`401 invalid_api_key` 2 次、`UNKNOWN_MODEL` 2 次、欠费若干） | — | 用户主动行为或**永久性配置/账务错误**，盲目重试只会空耗请求、死循环或刷屏 | 官方同样不重试 `aborted`/欠费类错误 | **绝不自动重试、绝不自动续跑**（安全红线） |

> 附带排查说明：日志里另有大量 `plugin:timeline/failure`（如 620 次 `Timeline summary failed with ACCOUNT_QUOTA: Insufficient Balance`），那是时间线（timeline）插件调用内置 DeepSeek 账号做后台摘要时**官方账号余额不足**，不会中断你的主任务。如需消除可在时间线插件设置中更换有余额的模型或关闭摘要，不属于本插件职责。

---

## 二、与官方已有功能的关系（不重复造轮子）

| 官方能力 | 覆盖范围 | 本插件的定位 |
| --- | --- | --- |
| `@deepseek-ai/dsh-llm-retry`（默认已挂载） | 仅按 provider `retryPolicy.retryableCodes`（默认 `EMPTY_RESPONSE`、`INVALID_TOOL_ARGUMENTS`、`RATE_LIMIT`、`SERVER`、`TIMEOUT`、`TRANSPORT`）重试，默认最多 5 次；遇到 `Retry-After > maxDelayMs` 直接放弃 | **不重复**：本插件在 `agent/request-finish` 瀑布里**先 `await next()`**，只要官方返回 `{ kind: "retry" }` 就原样交还官方执行（界面统计里的 `officialHandled` 专门记录这类次数）。官方返回 `continue`（不管或放弃）后才补位 |
| `@deepseek-ai/dsh-session-auto-resume`（可选实验 bundle） | 只负责 **Host 进程崩溃/重启后**的会话恢复，与模型 API 报错无关 | 场景完全不同，互不冲突 |
| 官方「失败后继续生成」按钮（session-controller `prompt` 空内容分支） | 手动点击后发送 `content: []` 的 user 消息触发 `agent.followup` 断点续跑 | 本插件在整轮失败结束后**自动调用同一个官方 `agent.followup` 接口与同款消息格式**，把“人盯着点按钮”变成自动完成 |
| `@deepseek-ai/dsh-llm` `retryPolicy`（provider profile 配置） | 静态声明 code 列表和退避参数 | 本插件不改你的 provider 配置；额外支持基于**响应内容特征**（如 CF HTML 页面）与 **`providerRetryAfterMs` 动态冷却**的精细判断，配置里可单独开关每一类行为 |

---

## 三、工作原理与三道安全阀

### 事件流

```text
某一步模型请求失败
   │
   ▼
官方 agent/request-finish 瀑布
   │
   ├─ 1) 先 await next()：官方 dsh-llm-retry 决策
   │        ├─ 返回 { kind: 'retry' } ──► 本插件原样透传（不插手、不加码）
   │        └─ 返回 { kind: 'continue' }（不管 / 超 Retry-After 放弃 / 次数耗尽）
   │                                        │
   ▼                                        ▼
                   本插件分类判定 + 策略开关 + 单步次数上限
                                        │
                          退避（或尊重 Retry-After 冷却）后
                          写官方 llm/retry 事件并返回 { kind: 'retry' }
                          —— 原轮次内重跑当前 step，不插入对话消息

若补位次数耗尽（或未开启轮内补位）导致整轮结束：
   session/event 收到 turn/end
   ├─ reason.kind === 'aborted' / 'forked' / 'completed' ──► 取消一切待办，不动作
   ├─ reason.kind === 'max-tokens' ──► 若开启 autoContinueMaxTokens，排入 1~6s 后自动续写
   └─ reason.kind === 'error' ──► 可恢复类别且开启 autoFollowup 时，排入随机延迟后自动续跑
                                        │
   计时器触发前/触发时若发生以下任一情况 ──► 立即取消或放弃发送：
     • 用户发了新消息 / 开始了新一轮（turn/start、user/message）
     • 用户手动点过停止（aborted）
     • agent.status !== 'idle'（模型已在跑）
     • 15 分钟内已达 maxFollowupsPerWindow 次上限（防死循环）
     • 插件已卸载/总开关被关闭
```

### 安全红线

1. **永不接管用户意图**：用户手动停止（`aborted`）、会话分叉（`forked`）绝不恢复；已排入待发送的续跑也会立刻取消。
2. **永不盲目重试永久错误**：真 `401 invalid_api_key`（密钥失效/被撤销）、`ACCOUNT_QUOTA` / `Insufficient Balance`（欠费）、`UNKNOWN_MODEL`（模型名未配置）默认既不轮内重试也不自动续跑。
3. **防死循环**：单步轮内补位次数上限（默认 8）+ 每会话 15 分钟自动续跑窗口上限（默认 4 次），双重兜底。
4. **可中断退避**：退避计时器绑定官方 `payload.signal` 与插件生命周期 `AbortController`，用户取消或插件热重载卸载时立即终止等待。

---

## 四、安装（按 DeepSeek Harness 插件规范）

本包是标准的 **DSH Bundle 插件**（包含 `dsh.bundle.patch`、`dsh.client` 声明、导出 `Config` schema 的 Host 半包与 `./client` 前端半包）。

### 方式 A：使用官方 CLI 安装（推荐，自动登记 bundles）

在已安装 DeepSeek Harness 的环境终端中执行（任选一种包来源）：

```bash
# 本地目录（GitHub clone 或下载源码解压后）
dsh plugin --profile desktop add /path/to/dsh-auto-continue

# 或本地打包后的 tgz
dsh plugin --profile desktop add ./dsh-auto-continue-1.1.0.tgz

# 或发布到 npm 后直接按包名安装
dsh plugin --profile desktop add dsh-auto-continue
```

官方 `dsh plugin add` 会自动完成 `pnpm` 依赖登记、根据 `package.json` 中的 `dsh.bundle.patch` 将包名加入 profile 的 `dsh.profile.bundles`。

> 如果使用源码 `link:` 方式安装（开发调试），本插件的 `@deepseek-ai/schemastery` 依赖会在 profile 的依赖树中解析；若你手动在插件目录做软链开发，请确保插件目录可解析到 `@deepseek-ai/schemastery`（v3.21+）。

### 方式 B：手动挂载（适合自定义部署）

1. 将本包放入 profile 可解析的位置（例如 profile 目录执行 `pnpm add link:/path/to/dsh-auto-continue`）。
2. 确认 profile `package.json` 满足：
   - `dependencies` 含 `"dsh-auto-continue"`；
   - `dsh.profile.bundles` 数组末尾包含 `"dsh-auto-continue"`。
3. `package.json` 的 `dsh.bundle.patch` 会自动合入插件自带的 `cordis.patch.yml`（插入 id 为 `dsh-auto-continue` 的插件行）。

### 让插件生效（重要）

DSH 在启动时组合 bundle 与前端模块清单。新安装后：

- **方式一（免关当前任务，推荐先试）**：打开 **设置 → 插件** 页面，在列表里找到 `dsh-auto-continue`，**将开关关闭再打开一次**。官方 `setBundleEnabled` 内部会调用 `publishAndReload` 热加载该 bundle 的后端行与前端模块；随后关闭并重新打开「设置」窗口即可看到设置入口。
- **方式二（最彻底）**：**重启一次 DeepSeek Harness**。重启后宿主插件、事件钩子与前端设置卡一次性完整加载。

---

## 五、设置入口（两个官方标准位置，数据互通）

插件提供两处官方规范的设置入口，配置统一写入 profile 的 `cordis.patch.yml`（通过官方 `configEditor`），修改实时生效、无需重启：

1. **设置左侧导航 → 「模型自动继续」**（通过官方 `settings.section` 槽位注册）
   - 适合日常使用：一键开关、按错误大类勾选策略、最大重试次数与防循环上限、自动续跑文本、**实时运行统计**（轮内补位次数、成功恢复步数、官方接管次数、自动续跑次数）与**最近 20 条恢复事件流**。
2. **设置 → 插件 → `dsh-auto-continue` → 配置**（通过官方 `Config` schema + `plugins.bundle.config` 槽位）
   - 插件卡片上提供配置入口提示与完整参数面板；同时官方也会根据导出的 `Config`（Schemastery）schema 自动渲染原生配置表单，两个表单共享同一份 `cordis.patch.yml` 数据。

---

## 六、配置参数说明（默认值）

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 总开关。关闭后立即取消所有待发送的自动续跑 |
| `inTurnRetry` | `true` | 第一道：轮内无感补位重试（在 `agent/request-finish` 中返回 `{ kind: 'retry' }`，不往会话插入用户消息） |
| `maxInTurnRetries` | `8` | 同一轮次同一失败步骤允许的最大轮内补位次数（0~40） |
| `retryNonOfficial` | `true` | 补位官方默认不重试的类型：CF 403 HTML 假密钥错误、流式断连（`terminated`/`ECONNRESET`/`UND_ERR_*` 等）、`NO_ADAPTER` 适配器未就绪 |
| `retryAfterOfficialExhausted` | `true` | 补位官方放弃或未覆盖的 `SERVER`/`TIMEOUT`/`RATE_LIMIT` 等（如 `Retry-After` 超官方 `maxDelayMs` 被跳过的 521/504，或官方 5 次重试耗尽） |
| `retryUnknownErrors` | `false` | 高级：对未归类的 `other-error` 也做轮内重试（默认关闭，避免对未知配置错误死循环） |
| `autoFollowup` | `true` | 第二道：整轮因可恢复错误结束后，自动调用官方 `agent.followup` 续跑 |
| `autoContinueMaxTokens` | `true` | 轮次因 `max-tokens` 截断结束时，自动续写让模型说完 |
| `followupOnOtherErrors` | `false` | 高级：整轮因未归类的其他错误失败时也触发自动续跑（默认关闭） |
| `maxFollowupsPerWindow` | `4` | 防循环阀：每 15 分钟每个会话最多自动续跑次数（1~30） |
| `initialDelayMs` | `5000` | 轮内指数退避初始延迟（毫秒），带 `jitterRatio` 随机抖动 |
| `maxDelayMs` | `60000` | 普通指数退避单次延迟上限（毫秒） |
| `jitterRatio` | `0.4` | 退避抖动比例（默认 ±40% 区间） |
| `retryAfterCapMs` | `150000` | 尊重服务端 `Retry-After`（`providerRetryAfterMs`）的最大等待上限（毫秒）。默认 150s 可完整覆盖 CF 常见的 `Retry-After: 120` |
| `followupMinDelayMs` / `followupMaxDelayMs` | `5000` / `12000` | 整轮失败自动续跑前的随机等待区间（毫秒） |
| `messageText` | `""`（空） | 自动续跑消息内容：**留空** = 官方同款断点续跑消息 `content: []`（不在对话里多显示「继续」文字，最干净）；填入字符串（如 `"继续"`）则发送对应文本 |

---

## 七、目录结构与开发测试

```text
dsh-auto-continue/
├── package.json          # 包清单、dsh.bundle.patch / dsh.client / exports 声明
├── cordis.patch.yml      # Bundle patch：仅 insert 自身插件行，不改任何其他行配置
├── icon.svg              # 插件图标
├── lib/
│   ├── index.js          # Host 入口：导出 Config schema、apply/inject/name；挂官方事件与 HTTP 状态路由
│   ├── recovery.js       # 纯恢复逻辑（错误分类、官方优先瀑布、续跑调度与保护），零宿主内部依赖
│   └── client.js         # 前端入口：注册 settings.section 与 plugins.bundle.config 两个槽位
├── tests/
│   └── recovery.test.mjs # 离线单元测试（虚拟时钟与桩对象，无网络、无外部依赖）
├── README.md             # 英文说明
├── README.zh.md          # 中文说明
└── LICENSE               # MIT 许可证
```

本地运行测试（只需 Node.js ≥ 22）：

```bash
npm test
# 或 node tests/recovery.test.mjs
```

本地打包成 tgz（便于通过 `dsh plugin --profile desktop add ./dsh-auto-continue-1.1.0.tgz` 分发）：

```bash
npm pack
```

---

## 八、常见问题（FAQ）

**Q1：安装后为什么设置里看不到「模型自动继续」？**
- 先确认进程内真的加载了后端：查看 `~/.dsh/dsh-auto-continue/runtime-status.json` 是否已生成（每次宿主插件加载都会原子写入当前时间与 PID）。
- 最常见原因是 **DSH 尚未重启且没有走 `publishAndReload`**。请在「设置 → 插件」中找到 `dsh-auto-continue`，把它的启用开关**关掉再打开**（触发官方热加载），然后关掉设置窗口重新打开；若仍未显示，重启一次 Harness 即可。
- 如果前端面板提示「状态读取异常 / HTTP 404」，说明前端模块已加载但后端行未运行——同样用上面的开关重载或重启解决。

**Q2：会和官方 `llm-retry` 叠加导致一次失败发十几次请求吗？**
不会。每次模型失败时本插件都先 `await next()` 把控制权交给下游官方 `llm-retry`：只要官方返回 `retry`，本插件立即原样返回，不自行再重试。只有官方返回非 `retry`（决定放弃或不管）时才由本插件按自己的独立预算补位，并且受 `maxInTurnRetries` 与 `signal` 约束。

**Q3：续跑会不会把用户手动停下来的任务又启动起来？**
不会。所有 `aborted`（含用户手动停止）都被显式排除；而且插件同时监听 `session/event`、`agent/status` 和 `turn/start`，只要在你那笔待发续跑触发前出现任何用户介入或运行迹象，计时器会立即被取消。

**Q4：这个插件能解决服务端中转 IP 被 Cloudflare 拉黑吗？**
它不能替 OpenDesign/网关运营方换 IP，但能显著降低**对你工作的影响**：当某次请求不幸落到被拦线路返回 403 HTML 时，原轮次内隔几秒退避重跑大概率换到正常线路直接接上；若是上游 `Retry-After: 120` 的 521/504，它会按冷却要求等待后重试，而不是像默认配置那样一次都不试就把整轮判死。

**Q5：如何卸载？**
```bash
dsh plugin --profile desktop remove dsh-auto-continue
```
或手动从 profile `package.json` 的 `dependencies` 与 `dsh.profile.bundles` 移除 `dsh-auto-continue`，重启 Harness。卸载不会残留修改官方文件的改动（因为本插件从未修改过任何官方文件）。

## 许可证

[MIT](LICENSE)

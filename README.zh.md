# dsh-auto-continue（模型自动继续）

简体中文 | [English](README.md)

[![CI](https://github.com/buyaofangqi/dsh-auto-continue/actions/workflows/ci.yml/badge.svg)](https://github.com/buyaofangqi/dsh-auto-continue/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Version](https://img.shields.io/badge/version-2.1.0-blue)

一个为 **DeepSeek Harness（DSH）** 打造的**断流自动恢复与任务守护插件**。

当你在跑长任务、写代码、做深度调研，而模型上游线路不稳时，它会替你在**不污染聊天记录、不打扰你、不盲目狂轰**的前提下，把中断的任务自动接上；如果恢复无望，它会安静地退到安全边界，绝不把问题越搅越糟。

- **官方优先，绝不抢跑**：严格先让 DSH 自带的 `llm-retry`（官方重试）跑，只在官方“不管”或“放弃”之后补位。
- **不改源码、不偷数据**：零官方/第三方文件修改，零外部网络请求，零磁盘写入。
- **看得懂、好上手**：新版双标签面板、三档一键预设、三层管线实时统计，还能在输入框下方挂一个一键暂停/恢复的小胶囊。

![模型自动继续三层恢复流程](docs/preview.svg)

---

## 一、这个插件到底有什么作用？能解决哪些问题？

一句话总结：**它是官方 `llm-retry` 之后的“第二道 + 第三道防线”，专治网络/网关层面的偶发中断，不瞎治配置和欠费问题。**

### 1. 它能切实帮你解决的 7 类真实痛点

以下场景全部来自本机真实会话日志与上游网关（如 OpenDesign `amr-link.open-design.ai` 等模型中转网关）的典型报错：

| 真实场景 | 你在聊天界面看到的现象 | 官方 `llm-retry` 的表现 | 装了本插件后会发生什么 |
| --- | --- | --- | --- |
| **① TCP 握手超时**（跨境直连丢包最常见） | 任务跑到一半报 `Connect Timeout Error (..., timeout: 10000ms)` / `UND_ERR_CONNECT_TIMEOUT`，整轮失败红条 | 默认只重试 5 次（0.5s→1s→2s→4s→8s，总共才 15 秒左右）。跨境线路抖 30~60 秒时，官方 15 秒烧完预算就放弃整轮 | 官方试完仍失败，插件**在当前轮内原地退避补位**（默认 5s 起步指数退避到 60s，最多补 8 次）。网关一缓过来，**原轮次直接接着出字，聊天里不留下失败轮，也不插任何用户消息** |
| **② 上游 521 / 503 / 504 带了很长的 `Retry-After`** | 报错 `521` / `origin_down`，响应头 `Retry-After: 120`（要求 2 分钟后再来） | 官方默认 `maxDelayMs` 只有 **10 秒**。服务端让等 120 秒，官方认为“等不起”——**一次都不重试，直接放弃整轮** | 识别 `providerRetryAfterMs` / `Retry-After`，**乖乖等满 120 秒**（只加 0~8% 正向小抖动，绝不提前硬闯），再在轮内原地重试，最长可尊重到 `retryAfterCapMs`（默认 150 秒） |
| **③ 流式输出中途断流、对端掐线** | 模型话说一半突然停住，报 `terminated` / `other side closed` / `UND_ERR_SOCKET` / `STREAM_CLOSED` | 这类错误在 DSH 里被归为 `UNKNOWN` 或 `STREAM_CLOSED`，不在官方默认 `retryableCodes` 白名单里，**官方直接不重试** | 归入 `nonOfficial`（非官方覆盖组）由 `retryNonOfficial` 接管，在**当前轮内**退避重发该步请求，把断掉的生成补回来 |
| **④ Cloudflare WAF 403 假“密钥无效”** | 弹出一堆红字 `401 / 403 密钥无效 / invalid_api_key`，去后台查 Key 明明是好的 | 官方看到 `AUTH`（鉴权失败）一律**坚决不重试**。实际上这是 Cloudflare 边缘节点（WAF/ Bot Fight）对你 IP 的临时拦截，返回的是 HTML 拦截页而不是 OpenAI JSON 错误 | 专门识别响应体里的 `Attention Required!`、`Sorry, you have been blocked`、Cloudflare HTML 特征——归类为 `cf-block`（边缘拦截）而不是真 401，按网关退避自动恢复，不再被假报错吓到 |
| **⑤ 插件热重载 / 模型适配器切换瞬间的 `NO_ADAPTER`** | 刚改完设置或热重载插件后第一条消息立刻失败：`no adapter registered for provider ...` | 不在默认重试码里，直接失败 | 识别为 `no-adapter` 竞态，用**短退避（最多 12 秒）**在轮内自动重发，热重载无缝衔接 |
| **⑥ 模型输出太长被 `max-tokens` 截断** | 写长代码/长文到一半停了，状态是“达到最大输出长度”，得手动点继续 | 官方不管，得用户手动点“继续生成” | 由独立开关 `autoContinueMaxTokens` 控制（默认开启）：自动发送续写提示让模型接着写完。**它和报错续跑开关完全独立**，关一个不会连坐另一个 |
| **⑦ 轮内预算也耗尽、整轮已经以错误结束后网络才恢复** | 整轮彻底失败，但你只是去倒了杯水，回来还得手动点“继续” | 整轮关闭，等用户介入 | 开启 `autoFollowup`（默认开）时，在**安全延迟后自动补发一条“继续”**。发送前会原子检查会话是否空闲、有没有排队的新消息，绝不和你或子代理抢着发话 |

### 2. 它坚决不碰的红线（保护你不花冤枉钱、不陷入死循环）

以下情况属于**确定性错误或人为意图**，重试一万次也是同样的结果，插件**100% 拒绝自动重试，连高级开关也强行打不开**：

- ❌ **真正的 `401 invalid_api_key`**：API Key 本身错了、被吊销或过期（注意和上面第④条的 Cloudflare HTML 假 403 区分，插件看正文特征区分得很清楚）。
- ❌ **欠费与硬配额**：HTTP `402`、余额不足、`ACCOUNT_QUOTA`（注意：如果响应带 HTTP `429` 或 `Retry-After`，说明是瞬时限流而不是欠费，会正常走限流恢复）。
- ❌ **普通非 CF 的 `403` 权限拒绝**、**`UNKNOWN_MODEL`（模型名写错/不存在）**、**其他确定性普通 `4xx` 参数错误**。
- ❌ **上下文超长**（`context_length_exceeded` / prompt 超出窗口）：需要压缩上下文（`/compact`），重试毫无用处。
- ❌ **你主动按了停止**（`aborted`）、策略拦截（`blocked`）、宿主中断（`interrupted`）、分叉会话（`forked`）。
- ❌ **子代理（subagent）与旁路会话**：默认不插手它们的失败重试和续跑，避免父子任务编排打架（确实需要可在高级选项打开 `includeSubagents`）。

### 3. 它做不到的事（必须知道的边界）

- **治不了服务商源站宕机本身**：如果服务商服务器挂了半小时，插件不会让它提前恢复，但能帮你“安静等、不猛刷、一好就自动接上”。
- **根治不了跨境物理线路丢包**：插件是“断线自动重连器”，不是“专线加速器”。如果你的网络到 `amr-link.open-design.ai` 长期高丢包，建议配好稳定的代理/网络出口，再配合本插件效果最佳。
- **不会替你处理真 401/欠费**：遇到这两类错误它会把干净的报错留给你去换 Key 或充值，绝不反复撞墙空耗。

---

## 二、工作原理（为什么它稳、为什么不打架）

整个恢复过程分为**三层递进的防线**，遵循“**官方优先、轮内优先于整轮、安全优先于速度**”原则。

### 1. 三层守护管线流程图

```text
某一步模型请求失败或流式中断
   │
   ▼
┌─────────────────────────────────────────────────────────────┐
│ 第 1 层：官方 llm-retry（永远先走官方）                        │
│ 本插件挂在 agent/request-finish 瀑布，先 await next() 交出控制权│
└─────────────────────────────────────────────────────────────┘
   │  ├─ 官方返回 { kind: 'retry' } ──► 官方接管重试，插件只记一笔
   │  │                               「官方已处理(officialHandled)」统计，绝不多手
   │  └─ 官方返回 undefined ─────────► 官方“不管 / 重试耗尽”的标准信号，进入第 2 层
   ▼
┌─────────────────────────────────────────────────────────────┐
│ 第 2 层：轮内无感补位（inTurnRetry，默认开启）                  │
│ 1. 错误分类：never 红线直接退出；官方组/非官方组分别查各自开关    │
│ 2. 预算检查：当前 (会话, 轮次, 步) 未超过 maxInTurnRetries（8 次）│
│ 3. 退避等待：                                                 │
│    • 服务端给了 Retry-After → 等满冷却 + 正向抖动（上限 retryAfterCapMs）│
│    • 普通错误 → 指数退避 initialDelayMs→maxDelayMs + jitterRatio 抖动│
│ 4. 等待期间：写入官方 llm/retry 事件（聊天里显示正常倒计时，而不是报错刷屏）│
│    • 用户按停止（signal abort）→ 立即取消等待，绝不重发           │
│    • 你中途关了总开关或对应分组开关 → 醒来后复查开关，直接放弃重试 │
│ 5. 醒来后写入 llm/retry-started，返回 { kind: 'retry' }         │
│    ──► 直接在当前轮重跑这一步！不新开轮次、不发任何聊天消息        │
└─────────────────────────────────────────────────────────────┘
   │  如果轮内补位次数耗尽（或该组未开启），整轮最终以 turn/end 结束
   ▼
┌─────────────────────────────────────────────────────────────┐
│ 第 3 层：受严格看管的整轮续跑（post-turn followup）             │
│ • turn/end reason = completed/aborted/blocked/interrupted/forked│
│   → 一律不动，并立即清掉该会话所有待发续跑计时器                 │
│ • reason = max-tokens → 仅查 autoContinueMaxTokens（独立开关）  │
│ • reason = error     → 仅查 autoFollowup + 分组开关（never 跳过）│
│ • 延迟策略：followupMinDelayMs~MaxDelayMs 基础随机延迟；          │
│   若同窗口内连续失败，延迟按 1x → 2x → 4x 自动拉长；             │
│   若带 Retry-After 则必须等满 Retry-After                       │
└─────────────────────────────────────────────────────────────┘
```

### 2. 防止“越救越乱”的 4 道保险栓

为什么有些粗糙的续跑插件会把聊天刷满失败轮次、或者和排队消息打架？本插件专门加了四道保险：

1. **收件箱插队即取消（`agent/inbox/spliced` 监听）**：只要你在会话里排了一条新消息、子代理发来了完成唤醒（`subagent-settled`），或者任何外部任务进了收件箱，**插件正在倒计时的续跑计时器立刻作废**——绝不跟在你或子代理后面多发一条“继续”。
2. **官方 `runMaintenance` 原子准入**：续跑倒计时结束准备发送的那一瞬间，插件调用官方原子的 `agent.runMaintenance(...)` 抢占“空闲维护窗口”。如果此时会话已经有别的轮次在跑、收件箱 `nextTurn` 非空、`nextStep` 里有排队的用户消息，**立即放弃本次续跑**（宁可少发一次，绝不插队在别人后面）。
3. **15 分钟滑动窗口限流（`maxFollowupsPerWindow`，默认 4 次）**：同一个会话在 15 分钟内最多自动发起 4 次整轮续跑，防止网关长期故障时无限循环烧 Token。
4. **原生格式的续跑消息，不留“空气泡”**：
   - 报错续跑 + 自定义提示留空：发送 `content: []` 配合官方 `source: { kind: 'retry', rpcId }`——这和你在界面上**手动点“继续生成”按钮**产生的消息一模一样，界面显示为紧凑的“已请求继续”标记，而不是一个难看的空白用户气泡。
   - `max-tokens` 截断续写 + 自定义提示留空：自动发送 `"Continue from where you left off."`。因为模型适配器会丢弃紧跟在 assistant 后面的空 `user` 块，空消息反而没法让模型接上话。
   - 填了自定义 `messageText`：按你填的文本以官方 `user` 消息发送。

---

## 三、常见疑问解答（`1000ms` vs `10000ms`、连续失败刷屏）

### Q1：报错里的 `timeout: 10000ms` 和倒计时上的 `1000` 是一回事吗？
不是，两个数字相差 10 倍，含义完全不同：

- **`timeout: 10000ms`（10 秒）**：这是 Node 底层 `fetch`（undici）的 **TCP 连接建立超时（connect timeout）**。意思是“10 秒钟连对方的 TCP 三次握手都没握上”，错误码通常是 `UND_ERR_CONNECT_TIMEOUT`。它发生在你配置了 30 分钟的 `requestTimeoutMs` **生效之前**——请求包根本还没送到模型服务器门口。
- **`1000` 左右（1 秒左右）**：你在重试卡片上看到的 `963ms`、`1024ms` 这类数字，是**退避等待倒计时（`delayMs`）**，不是超时上限！官方默认第一次退避约 `500ms`，第二次翻倍约 `1000ms`（再叠加随机抖动所以不是整 1000）。本插件轮内补位的默认起始退避是 `5000ms`（5 秒），比官方温和得多。

### Q2：为什么以前网络一抖，聊天里会连刷好几轮“本轮运行失败”？
两个原因叠加：
1. **子代理死讯唤醒主会话**：子代理因网关超时被杀死后，系统会自动向主会话投递 `subagent-settled` 消息唤醒新一轮；新轮次又去撞还没恢复的网关，又失败，又发消息……形成“鞭尸循环”。
2. **粗糙恢复脚本只会“发消息开新轮”**：老版插件（v1.1.0）的轮内重试逻辑有个致命判断 bug（`if (downstream === undefined) return downstream`），导致轮内补位在真实 DSH 环境里**一次都没跑过**，退化成每次失败后 5~12 秒就往聊天里塞空白用户消息重开新轮。

本插件在 v2.0.0 彻底重写了这块，v2.1.0 进一步加固：**优先在轮内无声救回（90% 以上的抖动根本不会产生失败轮），万不得已开新轮时也严格遵守冷却、退避翻倍和收件箱检查。**

---

## 四、界面与交互（v2.1.0 全新设计）

采用“**一屏看懂状态，两个标签管到底**”的卡片式设计，全部颜色严格取自 DSH 官方主题 Token（深色/浅色主题、莱茵主题等都自动适配），完整支持简体中文与 English（跟随 DSH 语言设置自动切换）。

### 1. 三个使用入口（配置实时共享，改一处全局生效）

| 入口 | 在哪里 | 适合做什么 |
| --- | --- | --- |
| **① 设置主面板**（推荐） | **设置 → 模型自动继续**（左侧导航） | 完整的总览卡片、预设切换、分组策略、退避调参、运行实况监控与事件日志 |
| **② 输入框下方快捷胶囊**（v2.1.0 新增） | 会话输入框下方工具栏（`conversation.composer.dock`） | 跑任务时**一键临时暂停 / 恢复自动继续**，小字实时显示当前是否开启、多少条待发续跑 |
| **③ 插件详情页配置区** | **设置 → 插件 → `dsh-auto-continue`** | 查看官方卡片描述、图标，并直接展开完整设置面板 |

### 2. 顶部 Hero 总览卡（一眼看清“它在不在干活”）

- **状态徽标 + 呼吸圆点**：绿色呼吸点 = **守护中**（`Live`）；灰色静止点 = **已暂停**（`Paused`），暂停时卡片下方明确提示“所有自动重试与续跑已停止，新配置立即生效”。
- **右上角大号启停按钮**：一键切换总开关 `enabled`，立即取消所有正在倒计时的待发续跑。
- **三档策略预设（一键切换，省心调参）**：

  | 策略字段 | 🛡 均衡守护 `balanced`（默认） | 🍃 保守安静 `conservative` | 🔥 持久攻坚 `persistent` |
  | --- | --- | --- | --- |
  | 定位场景 | 日常开发，兼顾恢复率与安静度 | 只是想防断流，**绝不希望它自动发续跑消息** | 网关抽风严重、长任务必须跑完 |
  | 轮内补位开关 | 开 | 开 | 开 |
  | 轮内最大补位次数 `maxInTurnRetries` | `8` | `4` | `16` |
  | 整轮报错续跑 `autoFollowup` | **开** | **关** | **开** |
  | max-tokens 自动续写 `autoContinueMaxTokens` | 开 | 关 | 开 |
  | 每 15 分钟最大续跑数 | `4` | `2` | `8` |
  | 轮内退避区间 | `5s` → `60s` | `8s` → `90s` | `4s` → `90s` |
  | 退避抖动 `jitterRatio` | `0.4` | `0.3` | `0.4` |
  | Retry-After 尊重上限 | `150s` | `180s` | `180s` |
  | 整轮续跑基础延迟 | `5s~12s` | `10s~20s` | `6s~15s` |

  > **贴心细节**：
  > - 点选预设只会写入预设管理的策略字段，**永远不会覆盖你辛苦写好的自定义续跑文本（`messageText`）**，也不会擅自打开高风险的“未知错误重试”。
  > - 如果你手动改过任何预设字段，预设区会自动亮起 **「自定义（已微调）」** 徽章，不会骗你说还在用某个预设。
- **三层管线实时统计图**：在顶部直观看到 `官方处理 X 次 → 轮内补位 Y 次 / 成功救回 Z 次 → 整轮续跑 W 次 / 待发 N 条` 的实时流动数字。

### 3. 标签页一：「守护策略」

按三层管线拆成 3 张独立卡片，每张卡片只放跟自己职责相关的开关，不再是一大长串开关清单：

- **第 1 层 · 官方之后的轮内补位**：轮内补位开关、非官方错误补位（断流/CF 403/适配器竞态）、官方耗尽后补位（超时/5xx/限流）各自独立，附补位次数上限。
- **第 2 层 · 整轮失败后的自动续跑**：报错续跑、max-tokens 自动续写并排独立开关。
- **第 3 层 · 频率限制与退避节奏**：15 分钟续跑次数上限 + 6 个关键毫秒/比例参数（网格布局，回车或失焦才保存，**打字过程绝不会触发半截数字保存**）。
- **折叠的高级选项（默认收起，页面清爽）**：子代理守护 `includeSubagents`、两个未分类错误开关（`retryUnknownErrors`、`followupOnOtherErrors`）以及自定义续跑文本编辑器（支持一键恢复默认留空、字数统计）。
- **底部红色安全底线提示条**：常驻提醒“真 401 / 欠费 / 上下文超长 / 手动停止永远不会被重试”。

### 4. 标签页二：「运行实况」

- **4 张 KPI 大数字卡片**：轮内补位次数、成功救回次数、已发送续跑次数、安全拦截跳过次数，下方附一行补充统计（官方已处理、主动跳过、限流拦截、退避途中取消）。
- **近期活跃会话卡片**：只显示最近 30 分钟内有过恢复动作的会话短 ID、最后一次动作的中文说明（如“已排队报错续跑”、“手动停止跳过”、“发送续跑成功”）以及本地时间——**不展示任何原始报错正文**，避免敏感信息泄露到屏幕或截图里。
- **可筛选的实时事件流**：支持 `全部 / 轮内补位 / 整轮续跑 / 跳过与拦截` 四个胶囊按钮一键过滤，状态点用绿/蓝/琥珀三色区分结果，时间自动转为本地时区。

### 5. 状态保存与错误反馈（不骗用户）

- 所有修改通过宿主官方 `configEditor` 原子写入 profile 的 `cordis.patch.yml`，并且所有 18 个配置字段都是 `.volatile()`（热更新字段），**保存即生效，不需要重启插件或重启软件**。
- **读取失败**（连不上后端）：明确提示“读取配置失败”并给出重试指引。
- **保存失败**（校验被拒或写入异常）：明确提示“本次修改未写入，旧配置仍然生效”，绝不把旧配置说成新配置。

---

## 五、安装指南（强烈建议从 GitHub 正式 Release 安装）

> ### ⚠️ 供应链安全警告（必读）
> npm 官方仓库（`registry.npmjs.org`）上的无作用域包 **`dsh-auto-continue` 已经被一个完全无关的第三方注册占用了**。而且 dsh.so 插件市场仓库名 slug `dsh-auto-continue` 也对应另一个作者（`@HsiangNianian`）的同名项目。
> **千万不要运行 `dsh plugin add dsh-auto-continue`（不带作者前缀和版本号的 npm 安装方式）**，那会安装到别人的代码。请只从本仓库 `buyaofangqi/dsh-auto-continue` 的 **GitHub Releases** 安装。

### 方式 A：在 DeepSeek Harness 图形界面安装（最推荐）

1. 打开 **设置 → 插件 → 添加插件（Add plugin）**。
2. 粘贴以下**固定版本**的安装规格（推荐用 Release `.tgz` 压缩包地址，下载快且不依赖 git 协议）：
   - Release 打包文件（推荐）：
     `https://github.com/buyaofangqi/dsh-auto-continue/releases/download/v2.1.0/dsh-auto-continue-2.1.0.tgz`
   - Git 标签：
     `github:buyaofangqi/dsh-auto-continue#v2.1.0`
3. 确认安装并确保 Bundle 开关为启用状态。

> **已安装旧版本想升级**：直接在“添加插件”里输入上面的 `v2.1.0` Release 地址覆盖安装即可（DSH 会更新 profile 依赖并热重载），配置不会丢。若界面未立即刷新出新版双标签面板，在 **设置 → 插件** 里把 `dsh-auto-continue` 关闭再打开一次，或重启一次 DeepSeek Harness。

### 方式 B：使用官方 CLI

```bash
# 标准默认 profile 安装（dsh plugin add ... 格式）
dsh plugin add https://github.com/buyaofangqi/dsh-auto-continue/releases/download/v2.1.0/dsh-auto-continue-2.1.0.tgz

# 或显式指定 Desktop profile（Web 部署请把 desktop 改成 web）
dsh plugin --profile desktop add https://github.com/buyaofangqi/dsh-auto-continue/releases/download/v2.1.0/dsh-auto-continue-2.1.0.tgz

# 或用 GitHub 标签
dsh plugin --profile desktop add github:buyaofangqi/dsh-auto-continue#v2.1.0
```

包内声明了 `dsh.bundle.patch`，官方安装器会自动把它注册进 profile 的 `dsh.profile.bundles`。

> **开发者提示（`link:` 模式 vs Release 正式安装）**：本地开发时可以用 `link:本地目录` 方便改代码即时生效，但那样本机跑的是你工作区的文件而不是发布包。普通使用建议像上面一样安装 Release `.tgz` 包，这样 `cordis.patch.yml` 里的来源就是正式的包版本，与 GitHub Release 文件逐字节一致。升级新版本时再把安装源切到新的 `.tgz` 地址即可。

卸载命令：`dsh plugin --profile desktop remove dsh-auto-continue`（或在插件管理界面点击移除）。

---

## 六、全部配置参数参考（共 18 个字段）

| 配置字段 | 默认值 | 范围 / 类型 | 说明 |
| --- | --- | --- | --- |
| `enabled` | `true` | 布尔 | **总开关**。关闭立即取消所有待发续跑计时器，正在退避的轮内重试醒来后也直接放弃 |
| `inTurnRetry` | `true` | 布尔 | 开启第 2 层：轮内无感补位重试 |
| `maxInTurnRetries` | `8` | 整数 `0~40` | 每个 `(会话, 轮次, 步)` 的最大轮内补位次数，`0` 等于关闭轮内补位 |
| `retryNonOfficial` | `true` | 布尔 | 补位官方不管的组：Cloudflare 403 HTML 拦截、流式断流（`UNKNOWN`/`STREAM_CLOSED`）、`NO_ADAPTER` 竞态 |
| `retryAfterOfficialExhausted` | `true` | 布尔 | 官方重试 5 次耗尽/放弃后，补位官方默认覆盖组：`TIMEOUT`、`SERVER`（含带长 `Retry-After` 的 521/5xx）、`TRANSPORT`（`ECONNRESET` 等）、`RATE_LIMIT` |
| `autoFollowup` | `true` | 布尔 | 开启第 3 层：可恢复错误导致整轮失败后的自动续跑 |
| `autoContinueMaxTokens` | `true` | 布尔 | `max-tokens` 截断自动续写（与 `autoFollowup` 完全独立） |
| `includeSubagents` | `false` | 布尔 | 是否连子代理/旁路会话一起守护（`header.origin` 为 `subagent`/`side` 或 `delegationDepth > 0`） |
| `maxFollowupsPerWindow` | `4` | 整数 `0~30` | 每会话 15 分钟滑动窗口内最大整轮续跑次数；设为 `0` 表示**禁止任何自动续跑**（不影响轮内补位） |
| `initialDelayMs` | `5000` | 整数 `500~60000` | 轮内指数退避的起步等待毫秒数（第 1 次补位前） |
| `maxDelayMs` | `60000` | 整数 `1000~300000` | 轮内单次退避上限，同时也是整轮连续失败退避拉长的上限（若小于 `initialDelayMs` 自动对齐） |
| `jitterRatio` | `0.4` | 数值 `0~1` | 普通指数退避的对称随机抖动比例（`0.4` 表示在计算值 ±40% 内随机浮动） |
| `retryAfterCapMs` | `150000` | 整数 `5000~600000` | 尊重服务端 `Retry-After` 冷却的最大毫秒数（默认 150 秒足以覆盖常见的 120 秒冷却） |
| `followupMinDelayMs` | `5000` | 整数 `1000~60000` | 第 3 层整轮续跑基础随机延迟的下限（毫秒） |
| `followupMaxDelayMs` | `12000` | 整数 `1500~120000` | 第 3 层整轮续跑基础随机延迟的上限（毫秒，若小于下限自动对齐） |
| `retryUnknownErrors` | `false` | 布尔 | 高级：对未能识别的 `other-error` 错误也尝试轮内补位（红线 `never` 组仍绝对禁止） |
| `followupOnOtherErrors` | `false` | 布尔 | 高级：对未能识别的 `other-error` 整轮失败也自动续跑（红线 `never` 组仍绝对禁止） |
| `messageText` | `""` | 字符串（≤200 字） | 自定义续跑文本；留空时按官方“继续生成”格式（报错续跑）或英文续写提示（max-tokens）发送 |

### HTTP 状态接口说明（供二次开发或调试参考）

插件在宿主鉴权通道上暴露 `/api/dsh-auto-continue/status`：
- 只接受 `GET`（读取状态）和 `POST`（修改设置，JSON 请求体 ≤ 16 KiB，Content-Type 必须为 `application/json`）。
- `POST` 支持直接传单个字段补丁（如 `{"autoContinueMaxTokens": false}`）或 `{"preset": "balanced"}`，两者同时传时会以预设为基础再叠加显式字段。
- 未认证的匿名外部请求会被宿主统一返回 `401`；参数类型错误返回 `400`，方法不对返回 `405`，超大请求体返回 `413`。

---

## 七、隐私、安全与工程质量

- **零副作用**：不修改任何官方/第三方源码；不写任何日志文件或状态文件到磁盘；无安装生命周期脚本（`preinstall`/`postinstall` 均无）；无 `child_process`；无 `eval` / `new Function`；不加载任何远程 JS。
- **零数据外传**：所有统计、错误分类、退避计算全部在本地内存完成，不向作者或任何第三方服务器发送任何遥测、报错文本或会话内容。
- **内存有界**：最近事件最多保留 50 条；近期会话元数据按时间窗口自动淘汰；会话结束时自动清理该会话所有退避计时器与计数器。
- **Dsh.so 安全扫描自检**：测试套件内离线复刻了 dsh.so 提交页的完整静态安全扫描规则，确保每次发布都达到 **`Critical = 0`、`Warning = 0`（verdict = pass）**。
- **离线自动化测试**：37 项基于 `node:test` 的测试覆盖官方 `agent/request-finish` 瀑布契约（`undefined` 即放弃）、`llm/retry` 事件字段格式、原子准入竞态、收件箱插队取消、`Retry-After` 正向抖动、三档预设与 `detectPreset` 往返一致性、中英文文案键与占位符完全对等、官方主题 Token 白名单等。

---

## 八、开发与本地测试

- 实测运行环境：**DeepSeek Harness `0.4.0-rc.2`**（Desktop profile）。
- 兼容声明：`engines.dsh` 为 `>=0.3.0`（DSH 使用 `includePrerelease: true` 判定预发布版本兼容）。
- Node.js 要求：`^22.19.0 || >=24.0.0`。

```bash
npm ci
npm test            # 37 项离线 node:test 测试（不联网、不需要真实模型 API）
npm run check       # 全部 lib 文件语法检查 + 全部测试
npm pack            # 打包出 dsh-auto-continue-<version>.tgz
```

目录结构：

- `lib/recovery.js`：纯函数错误分类器、退避算法、预设定义与 `AutoContinueController` 状态机（仅依赖 Node 内置模块）。
- `lib/index.js`：宿主插件入口（Schemastery `Config` 声明、Cordis 事件挂载、`configEditor` 原子持久化、HTTP 状态路由）。
- `lib/client.js`：前端 UI（Hero 总览与预设、双标签面板、输入框下方暂停胶囊、中英双语字典 `EN`/`ZH`）。
- `locale/`：DSH 官方读取的 `en.json` / `zh.json` 插件元数据（`meta.title` / `meta.description` / `meta.detail`）。
- `docs/`：详情页单图 `preview.svg` 与 `DETAIL.md` / `DETAIL.zh.md`。
- `tests/`：离线测试套件（含 `dsh.so` 安全扫描器本地复刻自检）。

---

## 九、dsh.so 插件市场说明

- 官方提交入口：<https://dsh.so/zh/submit> · 公开搜索：<https://www.dsh.so/zh/artifacts/?q=dsh-auto-continue>
- 本仓库已配置 `dsh.bundle.patch`、MIT 许可证、`dsh-plugin` GitHub topic、中英文 `README`、图标和中英文 `locale` 文件，满足 `dsh.so` 的全部格式与 schema 硬性要求。
- 已多次通过官方接口 `POST https://dsh.so/api/submit` 提交，服务端实时复检格式、安全扫描、schema 与 `dsh.bundle` 均返回 HTTP 200 `{"ok": true}`（数据写入 Neon 审核库）。
- **为什么市场里暂时搜不到？** 按 dsh.so 官方规则，新提交先进入维护者后台审核队列，合入后才会出现在公开索引（`https://cdn.dsh.so/plugins-index.zh.json`）与网页搜索中，初始兼容性标记为 `Declared`。同时因为 `dsh-auto-continue` 这个仓库名已被 `@HsiangNianian` 的同名项目占用详情页 `dsh-auto-continue`，本项目被收录后详情页 slug 预计会带数字后缀（例如 `/zh/artifact/dsh-auto-continue-2/`）或由维护者指定。
- 收录后如果在本地 `dsh-market-next` 市场面板里还没看到，点面板上的 **「更新数据 / 重新校验索引」** 按钮即可强制刷新本地缓存。

## 许可证

[MIT](LICENSE) © buyaofangqi

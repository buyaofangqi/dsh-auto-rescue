# dsh-auto-continue（模型自动继续）

[English](README.md) | 简体中文

[![CI](https://github.com/buyaofangqi/dsh-auto-continue/actions/workflows/ci.yml/badge.svg)](https://github.com/buyaofangqi/dsh-auto-continue/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

一个为 **DeepSeek Harness（DSH）** 打造的弹性恢复 Bundle 插件：当模型任务因**连接超时、上游 5xx（含长 `Retry-After`）、Cloudflare WAF 拦截页、流式断流或适配器重载**中断，且官方 `llm-retry` 不管或已经放弃时，自动把任务接着跑下去。

**不修改任何官方或第三方插件源码**，并且**绝不与官方 `llm-retry` 重复重试**。

![模型自动继续三层恢复流程](docs/preview.svg)

---

## 一、安装

> **供应链警告（重要）**
> npm 官方仓库（`registry.npmjs.org`）上无作用域的包名 `dsh-auto-continue` **已被一个无关的第三方占用**。除非将来其 `repository` 指向本项目，否则**千万不要直接运行 `dsh plugin add dsh-auto-continue` 从 npm 安装**（那会装到陌生人的代码）。请从本项目的 **GitHub Releases** 安装。

### 方式 A：图形界面安装（推荐）

1. 打开 **设置 → 插件 → 添加插件（Add plugin）**。
2. 填入固定版本的安装规格（二选一）：
   - Git 标签：`github:buyaofangqi/dsh-auto-continue#v2.0.1`
   - Release 打包文件：`https://github.com/buyaofangqi/dsh-auto-continue/releases/download/v2.0.1/dsh-auto-continue-2.0.1.tgz`
3. 确认安装并启用 Bundle。

### 方式 B：官方 CLI

```bash
# Desktop profile（Web 部署请把 desktop 改成 web）
dsh plugin --profile desktop add github:buyaofangqi/dsh-auto-continue#v2.0.1

# 或使用 Release 的 tgz 地址
dsh plugin --profile desktop add https://github.com/buyaofangqi/dsh-auto-continue/releases/download/v2.0.1/dsh-auto-continue-2.0.1.tgz
```

包内声明了标准的 `dsh.bundle.patch`，官方安装器会自动把 `dsh-auto-continue` 加入 `dsh.profile.bundles`。

### 安装后如何生效？

DSH 在 profile 重组时合并 Bundle patch 和前端模块清单。安装进正在运行的实例后：

- 打开 **设置 → 插件**，把 `dsh-auto-continue` **关闭再打开一次**（触发 `publishAndReload` 热加载），随后重开设置页；**或者**
- **重启一次 DeepSeek Harness**（最干净彻底）。

卸载：`dsh plugin --profile desktop remove dsh-auto-continue`（或在插件页面点击移除）。

---

## 二、三层恢复机制（官方优先，绝不重复重试）

```text
某一步模型请求失败 / 流式中断
   │
   ▼
官方 agent/request-finish 瀑布（waterfall）
   │
   ├─ 1) 本插件先 await next() 把控制权交给官方 llm-retry（及其他下游插件）
   │       ├─ 返回 { kind: 'retry' } ──► 本插件原样透传（计入 officialHandled，绝不插手）
   │       └─ 返回 undefined ────────► 官方“不管 / 放弃”的标准信号（v1.1.0 曾在此误判直接退出，v2.0.0 已修复）
   │                                      │
   ▼                                      ▼
                     本插件错误分类 + 对应分组开关 + 当前步补位预算
                                      │
   按 Retry-After（只加正向抖动）或指数退避+抖动 可取消等待（写入官方 llm/retry 事件）
                                      │
                     等待结束后再次检查实时开关（退避期间关开关立即取消）
                                      │
                     写入 llm/retry-started，返回 { kind: 'retry' } 原地重跑当前 step
                     —— 不新开轮次、不往聊天里插入消息

如果轮内补位次数耗尽（或未开启轮内补位）导致整轮以 turn/end 结束：
   ├─ completed / aborted / forked / blocked / interrupted ──► 一律不动作，并清掉计时器
   ├─ max-tokens ──► 仅当 autoContinueMaxTokens 开启时排入续写（与 autoFollowup 互不影响）
   └─ error ──────► 可恢复类别且 autoFollowup 开启时排入续跑（never 类别一律跳过）

待发续跑计时器在以下任一情况发生时立即取消，且发送前还会做原子复核：
   • 会话出现 turn/start 或新的 user/message
   • 收件箱收到外部新插入任务（agent/inbox/spliced：如用户排队消息、子代理结束唤醒 subagent-settled）
   • agent/status 变为 running
   • 到达触发时刻：使用官方 agent.runMaintenance(...) 原子占用空闲期，并检查
     agent.inbox.nextTurn 为空、nextStep 中无排队用户消息后才调用 agent.followup(...)
```

---

## 三、常见故障对照表（来自真实会话日志）

| 真实故障现象 | 典型 code / 报错特征 | 官方 `llm-retry` 默认行为 | 本插件 v2.0.0 默认策略 |
| --- | --- | --- | --- |
| **TCP 连接超时** | `TIMEOUT`，`Connect Timeout Error (..., timeout: 10000ms) (UND_ERR_CONNECT_TIMEOUT)` | 重试 5 次（约 0.5→1→2→4→8 秒退避），全失败就结束整轮 | 先让官方试完，再在**轮内**按你的补位预算（默认 8 次、5s→60s 退避）无感重试 |
| **521/504/5xx 带长 `Retry-After`** | `SERVER` `521` 且 `providerRetryAfterMs: 120000` | 官方 `maxDelayMs` 默认只有 **10 秒**，`Retry-After: 120s` 超限**一次都不试直接放弃** | 尊重冷却（上限 `retryAfterCapMs` 默认 150s），等满 120s+正向小抖动后**轮内**重试 |
| **Cloudflare 500 Worker 异常 HTML** | `500 Worker threw exception` HTML | 按 `SERVER` 重试 5 次 | 官方优先，耗尽后轮内补位 |
| **流式断流 / 连接被掐** | `UNKNOWN` 的 `terminated`、`other side closed`，或 `STREAM_CLOSED` | `UNKNOWN` 不在默认重试码里，不重试 | 归为 `transport-cut`（非官方组），轮内补位 |
| **官方已覆盖的传输错误** | `TRANSPORT` 的 `ECONNRESET` / `ETIMEDOUT`、`TIMEOUT` | 官方重试 5 次后放弃 | 归 `officialFallback` 组，由 `retryAfterOfficialExhausted` 控制，不与非官方组混淆 |
| **Cloudflare WAF 403 假“密钥无效”** | `AUTH` / `403` 且正文是 `Attention Required!` / `Sorry, you have been blocked` HTML（界面把所有 `AUTH` 都显示成密钥无效） | `AUTH` 不重试 | 识别 HTML 特征为 `cf-block`，按网关拦截退避重试，不当成密钥坏 |
| **适配器重载竞态** | `NO_ADAPTER` `no adapter registered for provider ...` | 不重试 | 短退避（上限 12 秒）轮内重试 |
| **输出达到 `max-tokens` 截断** | `turn/end` `kind: max-tokens` | 非 error；官方空内容续跑只针对失败错误设计 | 开启 `autoContinueMaxTokens` 时自动续写（默认发简短英文续写提示，也可用自定义文本） |
| **绝不盲目重试的确定性错误** | 真 `401 invalid_api_key`、`402`/欠费 `ACCOUNT_QUOTA`、非 CF 的 `403` 权限拒绝、`UNKNOWN_MODEL`、**上下文超长**、普通确定性 `4xx`、取消请求、`aborted`/`blocked`/`interrupted`/`forked` | 不重试 | **一律既不轮内重试也不自动续跑**，高级开关也无法打开它们 |

### 未分类错误（默认关闭，按需开启）

- `retryUnknownErrors`（默认 `false`）：对 `other-error`（未识别类别）也尝试轮内重试（v1.1.0 里此开关被短路失效，v2.0.0 已修复）。
- `followupOnOtherErrors`（默认 `false`）：对 `other-error` 整轮失败也自动续跑。

---

## 四、答疑：`time out 1000ms` 到底是什么？为什么连续报好几次“本轮运行失败”？

### 1. `timeout: 10000ms` 和 `1000ms` 不是一回事

- 如果你的报错展开详情，真正超时的数字通常是 **`timeout: 10000ms`（10,000 毫秒 = 10 秒）**，不是 1000ms。
  - 它是 Node `fetch`（底层 undici）的 **TCP 连接建立超时（connect timeout）**：10 秒内连 TCP 握手都没完成（报错码 `UND_ERR_CONNECT_TIMEOUT`）。
  - 你的 `requestTimeoutMs`（比如 30 分钟）和流式空闲超时（比如 5 分钟）**根本轮不到生效**，因为网络请求还没送到模型服务器门口。
- 你在重试行上看到的 `1000` 左右数字，往往还是**重试倒计时/退避间隔 `delayMs`**：官方默认首次退避约 500ms，第二次翻倍到 **约 1000ms**（日志里常见 `963~1080ms`），所以卡片上会挨着超时错误显示一个“1 秒后重试”的倒计时。

### 2. 为什么网络一抖，聊天里会接连刷出好几轮“本轮运行失败”？

两个放大器叠加：

1. **子代理失败通知会唤醒新一轮**：后台子代理因为同一个网关超时挂掉后，运行时会自动往主会话投递一条 `subagent-settled` 消息并触发新的一轮。
2. **重试计数按轮/步重置 + 盲目兜底重开轮次**：每开一个新轮次，官方重试预算又满了；如果恢复插件每次整轮失败后只等 5~12 秒就盲目发一条空消息重开一整轮，在网络还没恢复的几分钟里，就会反复“开新轮 → 烧完官方 5 次重试 → 再失败 → 再开新轮”。

**v2.0.0 的针对性改进：**
- 轮内补位真正生效后，大部分超时/断流在**当前轮内**就被救回来了，不再制造失败的 `turn/end` 和空白消息。
- 兜底续跑也遵守 `Retry-After` 冷却；连续失败会自动拉长间隔（`1x → 2x → 4x ...`，封顶 `maxDelayMs`）。
- 一旦收件箱有任何外部任务插入（包括 `subagent-settled`），待发的续跑计时器立刻取消，不再和别人抢着重开轮次。

### 3. 插件解决不了的根因（实话实说）

- **你家/公司到服务商之间的跨境网络丢包或路由绕行**：插件能“在恢复后自动接上”，但不能让物理链路变稳。如果 TCP 连接持续超时，治本方法是为 DSH 提供可达网关的稳定网络出口或代理（注意 Node 的 `fetch` 默认直连，不自动读取 Windows 系统代理），或向服务商反馈线路。
- **服务商源站宕机（`521 origin_down`）或网关 Worker 崩溃**：只能等服务方恢复；插件负责“不狂轰滥炸、恢复后自动续上”。反馈问题时附上日志里的 `ray_id` 和 `zone` 最有用。
- **真正的 `401 invalid_api_key`（密钥被吊销/过期）**：这是凭据本身失效，请去服务商后台更新 API Key；插件刻意不掩盖它。

---

## 五、续跑消息格式说明

- **错误失败 + `messageText` 留空（默认）**：发送 `content: []` 和 `source: { kind: 'retry', rpcId }`——与官方 `session-controller` 的“继续生成”按钮完全一致。聊天里渲染为紧凑的“已请求继续”标记，而不是空白用户气泡。
- **填写了自定义 `messageText`（如「继续」）**：发送 `{ type: 'text', text }` 文本块和 `source: { kind: 'user', rpcId }`。
- **`max-tokens` 截断 + `messageText` 留空**：发送默认非空提示 `"Continue from where you left off."`。原因是模型适配器的序列化器会丢弃紧跟在 assistant 消息后的空 `user` 内容块，发空内容反而无法引导模型续写。
- **原子准入**：发送前在 `agent.runMaintenance(...)` 中同步复核 `agent.status === 'idle'`、收件箱 `nextTurn` 为空且 `nextStep` 无用户排队消息，之后才调用 `agent.followup(...)`。

---

## 六、设置入口与全部参数

两个入口共用同一份配置，通过官方 `configEditor` 持久化到 profile 的 `cordis.patch.yml`，**全部 18 个字段都是 `.volatile()`**，修改无需重启插件即可生效：

1. **设置左侧导航 → 「模型自动继续」（Auto continue）**
   - 主面板：分组开关、重试与防循环上限、可折叠的退避参数与高级选项、续跑文本编辑（本地草稿，回车/失焦/点保存才提交，不会输入一半就写配置），以及中英文界面下实时更新的统计和最近 20 条恢复事件。
2. **设置 → 插件 → `dsh-auto-continue`**（Bundle 详情配置区 `plugins.bundle.config`）

| 配置字段 | 默认值 | 范围 / 类型 | 说明 |
| --- | --- | --- | --- |
| `enabled` | `true` | 布尔 | 总开关；关闭立即取消待发续跑，正在退避的轮内补位结束后也不再重试 |
| `inTurnRetry` | `true` | 布尔 | 开启轮内无感补位重试 |
| `maxInTurnRetries` | `8` | 整数 `0~40` | 每个 `(会话, 轮次, 步)` 的最大轮内补位次数，`0` 为关闭 |
| `retryNonOfficial` | `true` | 布尔 | 处理 `cf-block`、`transport-cut`（`UNKNOWN`/`STREAM_CLOSED` 断流）、`no-adapter` |
| `retryAfterOfficialExhausted` | `true` | 布尔 | 官方放弃/耗尽后补位 `timeout`、`server`、`transport`、`rate-limit` 等官方默认覆盖组 |
| `autoFollowup` | `true` | 布尔 | 可恢复错误导致整轮失败后的兜底续跑（与 `autoContinueMaxTokens` 互不影响） |
| `autoContinueMaxTokens` | `true` | 布尔 | `max-tokens` 截断自动续写（v2.0.0 起不再受 `autoFollowup` 关闭连坐） |
| `includeSubagents` | `false` | 布尔 | 是否同时守护子代理与旁路会话（`origin` 为 `subagent`/`side` 或 `delegationDepth>0`），默认关闭避免干扰父子编排 |
| `retryUnknownErrors` | `false` | 布尔 | 高级：对未分类 `unknown` 组错误也轮内重试（`never` 组永不放行） |
| `followupOnOtherErrors` | `false` | 布尔 | 高级：对未分类 `unknown` 组整轮失败也自动续跑（`never` 组永不放行） |
| `maxFollowupsPerWindow` | `4` | 整数 `0~30` | 每会话 15 分钟滑动窗口内最大自动续跑次数 |
| `initialDelayMs` | `5000` | 整数 `500~60000` | 轮内指数退避初始毫秒数 |
| `maxDelayMs` | `60000` | 整数 `1000~300000` | 轮内单次退避上限及连续失败续跑退避上限（若小于 `initialDelayMs` 会自动对齐） |
| `jitterRatio` | `0.4` | 数值 `0~1` | 指数退避的对称随机抖动比例（v2.0.0 已补入 Config 与清洗逻辑） |
| `retryAfterCapMs` | `150000` | 整数 `5000~600000` | 尊重服务端 `Retry-After` 的最大等待上限（毫秒），默认 150 秒可完整覆盖 120 秒 |
| `followupMinDelayMs` | `5000` | 整数 `1000~60000` | 整轮续跑基础随机延迟下限（毫秒） |
| `followupMaxDelayMs` | `12000` | 整数 `1500~120000` | 整轮续跑基础随机延迟上限（毫秒） |
| `messageText` | `""` | 字符串（≤200 字符） | 自定义续跑文本；留空按上文官方格式/截断默认提示处理 |

---

## 七、隐私与安全边界

- **零文件写入**、无安装脚本、无 `child_process`、无 `eval`、不加载远程代码。
- 不上传任何遥测或统计数据；模型请求只通过你当前已配置的模型提供方正常发起。
- 面板状态接口 `/api/dsh-auto-continue/status` 走宿主已鉴权的 `connection.fetch` 通道（匿名未认证请求会被宿主直接 401 拒绝），并校验 Content-Type、16 KiB 请求体上限、字段白名单与类型。
- 内存统计和事件历史有严格上限（最多保留最近 50 条事件），长时运行不泄漏内存。

---

## 八、兼容性与开发测试

- 实测环境：**DeepSeek Harness `0.4.0-rc.2`**（Desktop profile）。
- `engines.dsh`：`>=0.3.0`（DSH 使用 `includePrerelease: true` 判定预发布版本兼容）。
- Node.js：`^22.19.0 || >=24.0.0`。

本地开发与测试（无需真实模型、不连外网，全部虚拟时钟与桩对象）：

```bash
npm ci
npm test            # 运行 node:test 测试：状态机契约、宿主入口/HTTP/configEditor、上架与扫描器合规
npm run check       # 所有 lib 文件语法检查 + 全部测试
npm pack            # 生成可分发的 dsh-auto-continue-<version>.tgz
```

目录结构：

- `lib/recovery.js` —— 纯错误分类、退避计算与 `AutoContinueController` 状态机（只依赖 Node 内置模块）。
- `lib/index.js` —— 宿主入口：Schemastery `Config`、官方事件挂载、`configEditor` 原子持久化与 HTTP 状态路由。
- `lib/client.js` —— 前端模块：注册本地化 `settings.section` 与 `plugins.bundle.config`。
- `locale/` —— `en.json` 与 `zh.json` 的 `meta.title` / `meta.description` / `meta.detail`。
- `docs/` —— 单图详情文档 `DETAIL.md` / `DETAIL.zh.md` 与无文字预览图 `preview.svg`。
- `tests/` —— 离线自动化测试，含 `dsh.so` 静态安全扫描规则的本地复刻自检。


## dsh.so 插件市场上架说明

- 市场官网：<https://www.dsh.so/zh/> · 官方提交入口：<https://dsh.so/zh/submit> · 公开列表搜索：<https://www.dsh.so/zh/artifacts/?q=dsh-auto-continue>
- 本仓库已添加 `dsh-plugin` GitHub topic 以支持话题自动索引，并通过官方 `POST /api/submit` 检查器正式提交了 Release（服务端无缓存重拉源码、schema、`dsh.bundle` 与安全扫描复检全部返回 `ok: true`）。
- 按 dsh.so 官方规则，新条目会先进入后台审核队列，经维护者合入市场（或话题爬虫周期收录）后再进入公开索引（`https://cdn.dsh.so/plugins-index.zh.json`、`plugins-index.en.json`）。初始兼容性标记为 `Declared`（未验证），由官方独立实测后才升级验证等级。
- 被收录进索引后，可在 dsh.so 网页搜索，也可在 DSH 内本机已安装的 **dsh-market-next** 市场面板中搜索到（点市场面板里的「更新数据 / 重新校验索引」即可立即刷新本地索引缓存，无需等 24 小时缓存过期）。

## 许可证

[MIT](LICENSE) © buyaofangqi

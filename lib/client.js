window.__ModuleLoader__.load({ id: "dsh-auto-continue", factory: (require) => {
var module = { exports: {} };
var exports = module.exports;
const React = require("react");
const { useState, useEffect, useCallback, useRef } = React;
const h = React.createElement;

const NS = "dshAutoContinue";
const API_URL = "/api/dsh-auto-continue/status";
const POLL_INTERVAL_MS = 4000;

const EN = {
  navLabel: "Auto continue",
  title: "Model auto continue",
  summary: "Official-first recovery that keeps model tasks moving past timeouts, 5xx and stream drops.",
  badgeLive: "Guarding active",
  badgePaused: "Paused",
  badgeLoading: "Loading",
  masterOn: "Auto recovery is on",
  masterOff: "Auto recovery is off",
  masterOnDesc: "Watching for model timeouts, 5xx and stream cuts — official retry always goes first.",
  masterOffDesc: "All automatic retries and follow-ups are paused. Your running model task is not affected.",
  dockOn: "Auto continue: on",
  dockOff: "Auto continue: paused",
  dockHint: "Click to toggle automatic recovery (official-first in-turn retries + guarded continuation).",
  toggleOn: "Turn off",
  toggleOnLabel: "Pause automatic recovery",
  toggleOff: "Turn on",
  toggleOffLabel: "Enable automatic recovery",
  refresh: "Refresh",
  saveStatusHint: "Changes save instantly and apply live.",
  savedOk: "Saved and applied",
  saving: "Saving...",
  loading: "Connecting to host plugin...",
  errLoad: "Could not reach the host plugin:",
  errHint: "If you just installed or updated, toggle this bundle off and on under Settings -> Plugins (or restart DeepSeek Harness).",
  errSave: "Save did not apply (previous settings remain active):",
  errSaveHint: "Your edit was not written. Check the reason above and try again.",
  pipelineTitle: "How three-layer protection works",
  pipe1T: "1. Official retry first",
  pipe1D: "Official llm-retry handles errors it knows; this plugin never duplicates it.",
  pipe1Meta: "{official} handled by official",
  pipe2T: "2. In-turn gap-fill",
  pipe2D: "When official gives up, retry inside the open turn. No chat messages added.",
  pipe2Meta: "{retries} retries · {ok} recovered",
  pipe3T: "3. Safe continuation",
  pipe3D: "Only if the whole turn still fails, resume safely after cooldown.",
  pipe3Meta: "{sent} continuations · {pending} pending",
  presetLabel: "Strategy presets",
  presetHint: "One-click apply to explicit settings — never overrides your custom message text.",
  presetCustomBadge: "Custom parameters",
  presetBalancedT: "Balanced (Recommended)",
  presetBalancedD: "In-turn recovery up to 8x + post-turn fallback up to 4x / 15 min. Best for everyday tasks.",
  presetConservativeT: "Conservative",
  presetConservativeD: "Only in-turn retries (up to 4x), never sends post-turn continuation messages on its own.",
  presetPersistentT: "Long-task persistent",
  presetPersistentD: "Higher budgets for long unattended runs: 16x in-turn + up to 8 continuations per 15 min.",
  applyPreset: "Apply preset",
  currentPreset: "Current preset",
  tabPolicy: "Protection policy",
  tabMonitor: "Live activity",
  cardLayer1Title: "In-turn gap-fill retry (invisible)",
  cardLayer1Desc: "Runs inside the failed turn without adding bubbles to the conversation.",
  cardLayer2Title: "Post-turn fallback continuation",
  cardLayer2Desc: "Used only when in-turn retries are exhausted and the turn ends in a recoverable failure.",
  cardLayer3Title: "Anti-loop guardrails & timing",
  cardLayer3Desc: "Caps total retries, honors server Retry-After cooldowns, and backs off exponentially.",
  cardAdvancedTitle: "Advanced options & message template",
  cardAdvancedDesc: "Off by default for safety; expand only when you understand the trade-offs.",
  redLineTitle: "Never auto-retried (hard safety rules)",
  redLineDesc: "Real 401 invalid keys, billing/quota exhaustion, non-gateway HTTP 403, unknown model names, context-window overflow, deterministic 4xx errors, and your own stops / hook blocks / forks are never retried — even with advanced switches on. Auto-retry bridges transient outages; it cannot revive an offline origin or fix network routing.",
  optEnabledL: "Enable automatic recovery",
  optEnabledH: "Master switch for both in-turn retries and post-turn continuations.",
  optInTurnL: "In-turn gap-fill retry",
  optInTurnH: "Retry failed steps inside the open turn when official retry declines.",
  optNonOfficialL: "Errors official ignores by default",
  optNonOfficialH: "Gateway HTML block pages (such as Cloudflare 403 challenges), stream cuts reported as UNKNOWN, NO_ADAPTER reload races.",
  optOfficialFallbackL: "Back up official retry after it gives up",
  optOfficialFallbackH: "Covers Retry-After longer than official cap (like 521 with Retry-After: 120s) and exhausted TIMEOUT / SERVER / TRANSPORT budgets.",
  optAutoFollowupL: "Post-turn error continuation",
  optAutoFollowupH: "Schedule a continuation after a recoverable failed turn. Cancels immediately if you send input, abort, or external work enters the inbox.",
  optMaxTokensL: "Continue on max-tokens truncation",
  optMaxTokensH: "Continue writing when output hits the token ceiling (independent of post-turn error continuation).",
  optIncludeSubagentsL: "Also guard subagent / side sessions",
  optIncludeSubagentsH: "Off by default so parent-agent orchestration is never disturbed.",
  optUnknownInTurnL: "In-turn retry for unclassified errors",
  optUnknownInTurnH: "Advanced, default off. Hard safety exclusions still apply.",
  optUnknownFollowupL: "Post-turn continuation for unclassified errors",
  optUnknownFollowupH: "Advanced, default off. Hard safety exclusions still apply.",
  optMaxInTurnL: "Max in-turn retries per step",
  optMaxInTurnH: "0-40 attempts (default 8).",
  optMaxFollowupL: "Max continuations per 15 min",
  optMaxFollowupH: "Per-session rolling window cap (default 4).",
  optInitialDelayL: "Initial backoff (ms)",
  optMaxDelayL: "Max backoff cap (ms)",
  optJitterL: "Jitter ratio (0-1)",
  optRetryAfterCapL: "Retry-After cap (ms)",
  optFollowupMinL: "Min follow-up delay (ms)",
  optFollowupMaxL: "Max follow-up delay (ms)",
  optMessageL: "Custom continuation text",
  optMessageH: "Leave empty for official retry marker (cleanest). For max-tokens with empty text, a short default prompt is used. Custom text also applies to error follow-ups.",
  saveText: "Save text",
  statInTurn: "In-turn retries",
  statRecovered: "Steps recovered in-turn",
  statFollowup: "Continuations sent",
  statBlocked: "Permanent errors skipped",
  statSecondary: "Official handled: {official} · Followups skipped: {skipped} · Rate-limit guard: {rate} · Cancelled in backoff: {cancelled}",
  activeSessionsTitle: "Recently guarded sessions (30 min)",
  activeSessionsEmpty: "No sessions triggered recovery recently. Everything has been smooth.",
  sessionShort: "Session {id}",
  sessionFollowups: "{n} continuations / 15 min",
  sessionPending: "Continuation pending",
  sessionLastAt: "Last action {time}",
  actInTurnRetry: "In-turn retry",
  actInTurnRecovered: "Recovered in-turn",
  actFollowupSent: "Continuation sent",
  actFollowupSkipped: "Continuation skipped",
  actSkipPermanent: "Permanent skip",
  actFollowupScheduled: "Scheduled",
  actOther: "Activity",
  eventsTitle: "Recent recovery events",
  filterAll: "All",
  filterInTurn: "In-turn",
  filterFollowup: "Continuation",
  filterSkip: "Safety skips",
  eventsEmpty: "No matching events yet.",
  pendingCount: "{n} pending timer(s)",
  evInTurnRetry: "{label} -> in-turn retry {retry}/{maxRetries} after {seconds}s",
  evInTurnRecovered: "Recovered at turn {turn}, step {step} after {retry} in-turn retry(ies)",
  evInTurnCancelled: "In-turn retry cancelled during backoff because a switch was turned off",
  evSkipPermanent: "Skipped non-recoverable failure: {label}",
  evFollowupScheduled: "Scheduled post-turn continuation in {seconds}s",
  evFollowupSent: "Sent post-turn continuation via official API",
  evFollowupSkipped: "Skipped automatic continuation to protect your session",
  catCfBlock: "Gateway HTML block page",
  catNoAdapter: "Adapter reload race (NO_ADAPTER)",
  catTransportCut: "Stream / socket cut",
  catRateLimit: "Rate limit (429)",
  catTimeout: "Connect / request timeout",
  catTransport: "Transport connection error",
  catServer: "Upstream 5xx server error",
  catOfficialRetryable: "Retryable upstream error",
  catAuthPermanent: "Invalid API key (401)",
  catQuota: "Billing / balance exhausted",
  catUnknownModel: "Unknown model name",
  catContextOverflow: "Context length exceeded",
  catCancelled: "Cancelled",
  catPermissionDenied: "Forbidden (403)",
  catClientError: "HTTP client error (4xx)",
  catOtherError: "Unclassified error",
  followupFormatNote: "Both post-turn continuation switches (error follow-up / max-tokens) can be set independently above."
};

const ZH = {
  navLabel: "模型自动继续",
  title: "模型自动继续",
  summary: "官方优先的三层中断恢复：模型超时、5xx、网关拦截与断流后自动把活接着干。",
  badgeLive: "守护运行中",
  badgePaused: "已暂停守护",
  badgeLoading: "正在连接",
  masterOn: "自动恢复已开启",
  masterOff: "自动恢复已暂停",
  masterOnDesc: "正在后台留意超时、5xx 与断流中断；官方 llm-retry 始终优先处理。",
  masterOffDesc: "所有自动重试与自动续跑均已暂停，不会干预你正在运行的模型任务。",
  dockOn: "自动继续：运行中",
  dockOff: "自动继续：已暂停",
  dockHint: "点击开启或暂停自动恢复（官方优先轮内重试 + 受控兜底续跑）。",
  toggleOn: "暂停守护",
  toggleOnLabel: "暂停自动恢复",
  toggleOff: "开启守护",
  toggleOffLabel: "开启自动恢复",
  refresh: "刷新状态",
  saveStatusHint: "所有开关与参数修改后立即写入配置并实时生效。",
  savedOk: "已保存并实时生效",
  saving: "正在保存…",
  loading: "正在连接宿主插件…",
  errLoad: "无法连接宿主插件：",
  errHint: "如果刚安装或更新过，请在「设置 → 插件」中将本插件关闭再开启一次（或重启 DeepSeek Harness）。",
  errSave: "本次修改未保存（仍运行原配置）：",
  errSaveHint: "配置没有写入成功。请查看上方原因（如参数超出范围）后重试。",
  pipelineTitle: "三层保护是怎么工作的",
  pipe1T: "1. 官方重试优先",
  pipe1D: "先交给官方 llm-retry 处理，官方正在重试绝不重复插手。",
  pipe1Meta: "已交给官方 {official} 次",
  pipe2T: "2. 轮内自动重试",
  pipe2D: "官方不管或放弃时，在当前轮内退避重跑，不往聊天里插消息。",
  pipe2Meta: "已补位 {retries} 次 · 救回 {ok} 步",
  pipe3T: "3. 整轮安全续跑",
  pipe3D: "只有整轮仍失败才延迟兜底续跑，尊重冷却与防循环上限。",
  pipe3Meta: "已续跑 {sent} 次 · {pending} 个待发",
  presetLabel: "一键策略预设",
  presetHint: "预设只是把一组明确参数写进配置，绝不覆盖你自定义的续跑文本。",
  presetCustomBadge: "当前为自定义参数",
  presetBalancedT: "均衡推荐（默认）",
  presetBalancedD: "轮内最多补位 8 次 + 整轮续跑兜底（15 分钟最多 4 次），日常编码与长对话最顺手。",
  presetConservativeT: "稳妥保守",
  presetConservativeD: "只做轮内原地重试（最多 4 次），整轮失败也不自动发新消息，完全交给用户决定。",
  presetPersistentT: "长任务坚持",
  presetPersistentD: "适合无人值守长任务：轮内最多 16 次 + 15 分钟内最多 8 次整轮续跑。",
  applyPreset: "使用此方案",
  currentPreset: "当前方案",
  tabPolicy: "守护策略",
  tabMonitor: "运行实况",
  cardLayer1Title: "第一层 · 轮内自动重试重试",
  cardLayer1Desc: "在当前失败的轮次内原地重试，聊天里不会多出任何多余消息气泡。",
  cardLayer2Title: "第二层 · 整轮结束兜底续跑",
  cardLayer2Desc: "只有轮内重试次数耗尽、整轮仍以可恢复错误结束时才会触发，发消息前会严格避让。",
  cardLayer3Title: "第三层 · 防循环安全阀与退避节奏",
  cardLayer3Desc: "限制单步与窗口总次数，尊重服务器 Retry-After 冷却时间，退避越长越温和。",
  cardAdvancedTitle: "高级选项与续跑文本（按需展开）",
  cardAdvancedDesc: "默认关闭的高级开关，普通用户无需改动。",
  redLineTitle: "绝不动手的安全红线（高级开关也解不开）",
  redLineDesc: "真正的 401 密钥失效、欠费/额度耗尽、非网关 HTML 的 403 权限拒绝、模型名不存在、上下文长度超限、确定性 4xx 请求错误，以及你手动点停止、策略拦截、分叉轮次——一律绝不重试。插件能把“临时网络/网关抽风”自动接回去，但不能让宕机的源站复活，也不能修复物理跨境路由丢包。",
  optEnabledL: "启用自动继续守护（总开关）",
  optEnabledH: "同时控制轮内重试与整轮续跑；关闭后立即取消所有待发计时器。",
  optInTurnL: "开启轮内重试重试",
  optInTurnH: "官方放弃后在当前轮内重跑失败步骤，不在聊天里插消息。",
  optNonOfficialL: "处理官方默认不管的错误",
  optNonOfficialH: "网关 HTML 拦截页（如 Cloudflare 403 网关拦截报错）、UNKNOWN 分类下的断流、NO_ADAPTER 适配器热重载。",
  optOfficialFallbackL: "补位官方放弃或重试耗尽",
  optOfficialFallbackH: "如 521 携带超过官方上限的 Retry-After: 120s，或 TIMEOUT / 5xx 官方 5 次重试用完仍失败。",
  optAutoFollowupL: "整轮报错后自动续跑兜底",
  optAutoFollowupH: "整轮因可恢复错误结束后延迟几秒自动续跑。你发消息、手动停止或子代理有新消息插入时立即取消。",
  optMaxTokensL: "max-tokens 输出截断自动续写",
  optMaxTokensH: "回复因单次 token 上限没说完就停住时自动让它接着写（与上一开关互不影响）。",
  optIncludeSubagentsL: "同时守护子代理与旁路会话",
  optIncludeSubagentsH: "默认关闭，避免和父代理的任务派发/汇总流程互相干扰。",
  optUnknownInTurnL: "对未分类错误也轮内重试",
  optUnknownInTurnH: "高级选项，默认关闭。红线里的永久错误依然绝不重试。",
  optUnknownFollowupL: "对未分类错误也整轮续跑",
  optUnknownFollowupH: "高级选项，默认关闭。红线里的永久错误依然绝不续跑。",
  optMaxInTurnL: "单步最大轮内重试次数",
  optMaxInTurnH: "范围 0~40，默认 8 次。",
  optMaxFollowupL: "每 15 分钟续跑上限",
  optMaxFollowupH: "每个会话滑动窗口内最多自动续跑几次，默认 4 次。",
  optInitialDelayL: "初始退避 (毫秒)",
  optMaxDelayL: "单次退避上限 (毫秒)",
  optJitterL: "随机抖动比例 (0~1)",
  optRetryAfterCapL: "Retry-After 冷却上限 (毫秒)",
  optFollowupMinL: "续跑最小延迟 (毫秒)",
  optFollowupMaxL: "续跑最大延迟 (毫秒)",
  optMessageL: "自定义续跑文本",
  optMessageH: "留空最干净：报错失败发官方同款空内容续跑标记（聊天里只显示「继续」），max-tokens 截断发默认简短续写提示。填了文字则两类都发这段文字。",
  saveText: "保存文本",
  statInTurn: "轮内重试次数",
  statRecovered: "轮内救回步数",
  statFollowup: "自动续跑次数",
  statBlocked: "永久错误拦截",
  statSecondary: "官方接管重试：{official} · 安全跳过续跑：{skipped} · 触发防循环上限：{rate} · 退避中被关闭：{cancelled}",
  activeSessionsTitle: "最近触发守护的会话（近 30 分钟）",
  activeSessionsEmpty: "近 30 分钟没有会话触发过插件恢复，模型链路跑得很顺。",
  sessionShort: "会话 {id}",
  sessionFollowups: "15 分钟内已续跑 {n} 次",
  sessionPending: "有续跑待发",
  sessionLastAt: "最近动作 {time}",
  actInTurnRetry: "轮内重试",
  actInTurnRecovered: "轮内救回",
  actFollowupSent: "已发续跑",
  actFollowupSkipped: "跳过续跑",
  actSkipPermanent: "跳过永久错误",
  actFollowupScheduled: "已排续跑",
  actOther: "活动记录",
  eventsTitle: "最近恢复事件（本地时间）",
  filterAll: "全部",
  filterInTurn: "轮内重试",
  filterFollowup: "整轮续跑",
  filterSkip: "安全拦截",
  eventsEmpty: "当前筛选条件下还没有事件记录。",
  pendingCount: "{n} 个计时器待发",
  evInTurnRetry: "{label} → 轮内重试第 {retry}/{maxRetries} 次，等待 {seconds} 秒",
  evInTurnRecovered: "第 {turn} 轮第 {step} 步：经 {retry} 次轮内重试已恢复生成",
  evInTurnCancelled: "轮内退避等待中开关被关闭，已放弃本次补位",
  evSkipPermanent: "拦截不可恢复错误，不盲目重试：{label}",
  evFollowupScheduled: "已安排整轮兜底续跑，{seconds} 秒后执行",
  evFollowupSent: "已通过官方接口自动发送续跑",
  evFollowupSkipped: "为保护会话，本次自动续跑被安全规则跳过",
  catCfBlock: "网关 HTML 拦截页",
  catNoAdapter: "适配器重载竞态（NO_ADAPTER）",
  catTransportCut: "流式 / 套接字断连",
  catRateLimit: "触发限流（429）",
  catTimeout: "连接 / 请求超时",
  catTransport: "传输层连接错误",
  catServer: "上游 5xx 服务器错误",
  catOfficialRetryable: "可重试的上游错误",
  catAuthPermanent: "API 密钥失效（真 401）",
  catQuota: "账户余额 / 额度耗尽",
  catUnknownModel: "模型名不存在",
  catContextOverflow: "上下文长度超限",
  catCancelled: "请求已取消",
  catPermissionDenied: "权限拒绝（403）",
  catClientError: "客户端请求错误（4xx）",
  catOtherError: "未分类错误",
  followupFormatNote: "当前整轮续跑开关状态：报错续跑 / max-tokens 续写均已按卡片设置生效。"
};

const PRESET_META = [
  { id: "balanced", titleKey: "presetBalancedT", descKey: "presetBalancedD" },
  { id: "conservative", titleKey: "presetConservativeT", descKey: "presetConservativeD" },
  { id: "persistent", titleKey: "presetPersistentT", descKey: "presetPersistentD" }
];

const CSS = `
.dac-root {
  --dac-accent: var(--dsw-alias-brand-primary);
  --dac-ok: var(--dsw-alias-state-success-primary);
  --dac-warn: var(--dsw-alias-state-warn-primary);
  --dac-err: var(--dsw-alias-state-error-primary);
  --dac-muted: var(--dsw-alias-state-idle-primary);
  width: 100%;
  max-width: 920px;
  box-sizing: border-box;
  padding: 4px 0 28px;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
}
.dac-root *, .dac-root *::before, .dac-root *::after { box-sizing: border-box; }
.dac-card {
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 14px;
  padding: 20px;
  margin-bottom: 14px;
}
.dac-card--accent {
  border-color: color-mix(in srgb, var(--dac-accent) 38%, var(--dsw-alias-border-l2));
  background: linear-gradient(135deg, color-mix(in srgb, var(--dac-accent) 8%, var(--dsw-alias-bg-layer-1)), var(--dsw-alias-bg-layer-1) 58%);
}
.dac-hero-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.dac-title-wrap { min-width: 0; flex: 1 1 260px; }
.dac-title-line { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 6px; }
.dac-h1 { font-size: 19px; font-weight: 650; letter-spacing: -0.01em; margin: 0; }
.dac-badge {
  display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600;
  padding: 3px 10px; border-radius: 999px;
  background: color-mix(in srgb, var(--dac-ok) 14%, var(--dsw-alias-bg-layer-1));
  color: var(--dac-ok);
}
.dac-badge--paused {
  background: color-mix(in srgb, var(--dac-warn) 14%, var(--dsw-alias-bg-layer-1));
  color: var(--dac-warn);
}
.dac-badge--idle {
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
}
.dac-dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; flex-shrink: 0; }
.dac-dot--pulse { animation: dac-pulse 2s ease-in-out infinite; }
@keyframes dac-pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.35; } }
.dac-ver { font-size: 11px; color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.dac-sub { margin: 0; font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.dac-master-state { font-size: 15px; font-weight: 600; margin-top: 14px; color: var(--dsw-alias-label-primary); }
.dac-actions { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
.dac-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  border-radius: 9px; padding: 8px 14px; font-size: 13px; font-weight: 600; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  transition: background .15s ease, border-color .15s ease, transform .1s ease;
}
.dac-btn:hover:not(:disabled) { border-color: color-mix(in srgb, var(--dac-accent) 45%, var(--dsw-alias-border-l2)); }
.dac-btn:active:not(:disabled) { transform: translateY(1px); }
.dac-btn:focus-visible { outline: 2px solid var(--dac-accent); outline-offset: 2px; }
.dac-btn:disabled { opacity: .55; cursor: not-allowed; }
.dac-btn--primary {
  background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); border-color: transparent; padding: 9px 18px;
}
.dac-btn--primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); color: var(--dsw-alias-label-primary-foreground); }
.dac-btn--sm { padding: 5px 10px; font-size: 12px; border-radius: 7px; font-weight: 500; }

.dac-section-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.dac-h2 { font-size: 14px; font-weight: 600; margin: 0; color: var(--dsw-alias-label-primary); }
.dac-presets { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.dac-preset {
  text-align: left; padding: 13px 14px; border-radius: 11px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
  transition: border-color .15s ease, background .15s ease;
}
.dac-preset:hover:not(:disabled) { border-color: color-mix(in srgb, var(--dac-accent) 45%, var(--dsw-alias-border-l2)); }
.dac-preset:focus-visible { outline: 2px solid var(--dac-accent); outline-offset: 2px; }
.dac-preset:disabled { opacity: .6; cursor: not-allowed; }
.dac-preset--active {
  border-color: var(--dac-accent);
  background: color-mix(in srgb, var(--dac-accent) 10%, var(--dsw-alias-bg-layer-1));
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--dac-accent) 35%, transparent);
}
.dac-preset-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 5px; }
.dac-preset-t { font-size: 13px; font-weight: 600; }
.dac-preset-check {
  width: 18px; height: 18px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
  background: var(--dac-accent); color: var(--dsw-alias-bg-base); font-size: 11px; font-weight: 700; flex-shrink: 0;
}
.dac-preset-d { font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }

.dac-pipeline { display: grid; grid-template-columns: 1fr auto 1fr auto 1fr; gap: 10px; align-items: stretch; margin-top: 14px; }
.dac-step {
  padding: 12px 13px; border-radius: 11px;
  background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l1);
  display: flex; flex-direction: column; gap: 5px;
}
.dac-step--hi { border-color: color-mix(in srgb, var(--dac-ok) 35%, var(--dsw-alias-border-l2)); }
.dac-step-t { font-size: 12.5px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dac-step-d { font-size: 11.5px; line-height: 1.5; color: var(--dsw-alias-label-secondary); flex: 1; }
.dac-step-m { font-size: 11.5px; font-weight: 600; color: var(--dac-accent); margin-top: 3px; }
.dac-arrow { align-self: center; color: var(--dsw-alias-label-secondary); opacity: .55; font-size: 16px; }

.dac-tabs {
  display: inline-flex; gap: 4px; padding: 4px; border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1);
  margin: 4px 0 14px;
}
.dac-tab {
  border: none; background: transparent; color: var(--dsw-alias-label-secondary);
  font-size: 13px; font-weight: 600; padding: 7px 16px; border-radius: 7px; cursor: pointer;
  transition: background .15s ease, color .15s ease;
}
.dac-tab[aria-selected="true"] {
  background: var(--dsw-alias-bg-layer-1); color: var(--dac-accent);
  box-shadow: 0 1px 3px rgb(0 0 0 / 8%);
}
.dac-tab:focus-visible { outline: 2px solid var(--dac-accent); outline-offset: 1px; }

.dac-card-h { margin-bottom: 12px; }
.dac-card-h .dac-h2 { margin-bottom: 3px; }
.dac-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 24px; }
.dac-row {
  display: flex; align-items: center; justify-content: space-between; gap: 14px;
  padding: 11px 0; border-top: 1px solid var(--dsw-alias-border-l1);
}
.dac-grid-2 .dac-row:nth-child(-n+2):last-of-type { border-top: 1px solid var(--dsw-alias-border-l1); }
.dac-row-text { flex: 1; min-width: 0; }
.dac-label { font-size: 13.5px; font-weight: 500; color: var(--dsw-alias-label-primary); line-height: 1.4; }
.dac-hint { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); margin-top: 3px; overflow-wrap: anywhere; }
.dac-switch {
  position: relative; width: 44px; height: 24px; border-radius: 999px; border: none; padding: 0;
  flex-shrink: 0; cursor: pointer; transition: background .18s ease;
}
.dac-switch:disabled { opacity: .5; cursor: not-allowed; }
.dac-switch:focus-visible { outline: 2px solid var(--dac-accent); outline-offset: 2px; }
.dac-knob {
  position: absolute; top: 3px; width: 18px; height: 18px; border-radius: 50%;
  background: var(--dsw-alias-bg-base); transition: left .18s ease;
}

.dac-input {
  width: 100%; box-sizing: border-box; padding: 7px 9px; border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary); font-size: 13px; font-family: inherit;
}
.dac-input:focus-visible { outline: 2px solid var(--dac-accent); outline-offset: 1px; border-color: var(--dac-accent); }
.dac-input:disabled { opacity: .55; }
.dac-num-input { width: 96px; flex-shrink: 0; text-align: right; }
.dac-field-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 10px; }
.dac-field {
  padding: 10px 11px; border-radius: 9px; background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l1); display: flex; flex-direction: column; gap: 6px;
}
.dac-field .dac-input { background: var(--dsw-alias-bg-layer-1); }

.dac-details { border-top: 1px solid var(--dsw-alias-border-l1); margin-top: 4px; padding-top: 4px; }
.dac-details > summary { cursor: pointer; list-style: none; padding: 8px 0; display: flex; align-items: center; justify-content: space-between; }
.dac-details > summary::-webkit-details-marker { display: none; }
.dac-details > summary:focus-visible { outline: 2px solid var(--dac-accent); border-radius: 6px; }

.dac-redline {
  border-radius: 12px; padding: 15px 17px; margin-bottom: 14px;
  border: 1px solid color-mix(in srgb, var(--dac-ok) 26%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dac-ok) 6%, var(--dsw-alias-bg-layer-1));
}
.dac-redline-t { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; margin-bottom: 5px; color: var(--dsw-alias-label-primary); }

.dac-alert {
  border-radius: 10px; padding: 11px 14px; margin: 12px 0 0; font-size: 12.5px; line-height: 1.5;
  border: 1px solid color-mix(in srgb, var(--dac-err) 35%, transparent);
  background: color-mix(in srgb, var(--dac-err) 8%, var(--dsw-alias-bg-layer-1));
}
.dac-alert-t { color: var(--dac-err); font-weight: 600; }

.dac-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 10px; }
.dac-stat {
  padding: 13px 14px; border-radius: 11px;
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1);
}
.dac-stat-n { font-size: 24px; font-weight: 700; line-height: 1.15; color: var(--dsw-alias-label-primary); }
.dac-stat-l { font-size: 12px; color: var(--dsw-alias-label-secondary); margin-top: 4px; }

.dac-chips { display: flex; gap: 6px; flex-wrap: wrap; }
.dac-chip {
  font-size: 12px; padding: 4px 11px; border-radius: 999px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary); transition: all .15s ease;
}
.dac-chip[aria-pressed="true"] {
  background: color-mix(in srgb, var(--dac-accent) 14%, var(--dsw-alias-bg-layer-1));
  color: var(--dac-accent); border-color: color-mix(in srgb, var(--dac-accent) 45%, transparent); font-weight: 600;
}
.dac-chip:focus-visible { outline: 2px solid var(--dac-accent); outline-offset: 1px; }

.dac-ev { display: flex; align-items: flex-start; gap: 10px; padding: 10px 0; border-top: 1px solid var(--dsw-alias-border-l1); font-size: 12.5px; }
.dac-ev-time { color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; font-size: 11.5px; flex-shrink: 0; padding-top: 2px; min-width: 62px; }
.dac-ev-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; margin-top: 6px; }
.dac-ev-text { color: var(--dsw-alias-label-primary); line-height: 1.5; overflow-wrap: anywhere; flex: 1; }

.dac-sess { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.dac-sess-id { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--dsw-alias-label-primary); }
.dac-tag {
  display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 6px; font-size: 11px; font-weight: 500;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary);
}
.dac-tag--ok { background: color-mix(in srgb, var(--dac-ok) 12%, var(--dsw-alias-bg-layer-2)); color: var(--dac-ok); }
.dac-tag--accent { background: color-mix(in srgb, var(--dac-accent) 12%, var(--dsw-alias-bg-layer-2)); color: var(--dac-accent); }

@media (max-width: 680px) {
  .dac-presets { grid-template-columns: 1fr; }
  .dac-pipeline { grid-template-columns: 1fr; }
  .dac-arrow { transform: rotate(90deg); justify-self: center; }
  .dac-grid-2 { grid-template-columns: 1fr; }
  .dac-field-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dac-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dac-card { padding: 15px; }
}
`;

function makeT(props) {
  const slotT = typeof props?.t === "function" ? props.t : null;
  const navZh = typeof navigator !== "undefined" && /^zh/i.test(navigator.language || "");
  return (key, params) => {
    let out;
    if (slotT) {
      try { out = slotT(key, params); } catch { out = undefined; }
    }
    if (typeof out !== "string" || !out || out === key) {
      const dict = navZh ? ZH : EN;
      out = dict[key] || EN[key] || key;
    }
    if (params) {
      for (const [k, v] of Object.entries(params)) out = out.split(`{${k}}`).join(String(v));
    }
    return out;
  };
}

function Switch({ checked, onChange, disabled, label }) {
  return h("button", {
    type: "button",
    className: "dac-switch",
    role: "switch",
    "aria-label": label,
    "aria-checked": checked ? "true" : "false",
    disabled: !!disabled,
    onClick: () => onChange(!checked),
    style: {
      background: checked
        ? "var(--dsw-alias-brand-primary)"
        : "color-mix(in srgb, var(--dsw-alias-state-idle-primary) 45%, var(--dsw-alias-border-l2))"
    }
  }, h("span", {
    className: "dac-knob",
    style: { left: checked ? 23 : 3 }
  }));
}

function ToggleRow({ label, hint, checked, onChange, disabled }) {
  return h("div", { className: "dac-row" },
    h("div", { className: "dac-row-text" },
      h("div", { className: "dac-label" }, label),
      hint ? h("div", { className: "dac-hint" }, hint) : null),
    h(Switch, { checked: !!checked, disabled, onChange, label }));
}

function NumberControl({ value, min, max, isFloat, disabled, onCommit, ariaLabel, compact }) {
  const [draft, setDraft] = useState(String(value));
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (!dirty) setDraft(String(value)); }, [value, dirty]);

  const commit = () => {
    if (!dirty) return;
    setDirty(false);
    const n = Number(draft);
    if (draft.trim() === "" || !Number.isFinite(n)) { setDraft(String(value)); return; }
    const clamped = Math.min(max, Math.max(min, isFloat ? Math.round(n * 100) / 100 : Math.round(n)));
    setDraft(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  return h("input", {
    type: "number",
    className: compact ? "dac-input dac-num-input" : "dac-input",
    "aria-label": ariaLabel,
    min, max, step: isFloat ? 0.05 : 1,
    value: draft,
    disabled: !!disabled,
    onChange: (e) => { setDirty(true); setDraft(e.target.value); },
    onBlur: commit,
    onKeyDown: (e) => { if (e.key === "Enter") e.currentTarget.blur(); }
  });
}

function MessageEditor({ value, disabled, onCommit, t }) {
  const [draft, setDraft] = useState(String(value ?? ""));
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (!dirty) setDraft(String(value ?? "")); }, [value, dirty]);

  const commit = () => {
    if (!dirty) return;
    setDirty(false);
    const clean = String(draft).slice(0, 200);
    if (clean !== String(value ?? "")) onCommit(clean);
    else setDraft(clean);
  };

  return h("div", { style: { marginTop: 6 } },
    h("input", {
      type: "text",
      className: "dac-input",
      "aria-label": t("optMessageL"),
      value: draft,
      maxLength: 200,
      placeholder: t("optMessageL"),
      disabled: !!disabled,
      onChange: (e) => { setDirty(true); setDraft(e.target.value); },
      onBlur: commit,
      onKeyDown: (e) => { if (e.key === "Enter") e.currentTarget.blur(); }
    }),
    h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 } },
      h("span", { className: "dac-hint", style: { fontSize: 11 } }, String(draft.length) + "/200"),
      h("div", { style: { display: "flex", gap: 8 } },
        String(value ?? "") !== "" ? h("button", {
          type: "button", className: "dac-btn dac-btn--sm", disabled: !!disabled || dirty,
          onClick: () => { setDraft(""); setDirty(false); onCommit(""); }
        }, "Reset") : null,
        h("button", {
          type: "button", className: "dac-btn dac-btn--sm",
          disabled: !!disabled || (!dirty && draft === String(value ?? "")),
          onClick: commit
        }, t("saveText")))));
}

function toPascal(cat) {
  const map = {
    "cf-block": "CfBlock", "no-adapter": "NoAdapter", "transport-cut": "TransportCut",
    "rate-limit": "RateLimit", "timeout": "Timeout", "transport": "Transport", "server": "Server",
    "official-retryable": "OfficialRetryable", "auth-permanent": "AuthPermanent", "quota": "Quota",
    "unknown-model": "UnknownModel", "context-overflow": "ContextOverflow", "cancelled": "Cancelled",
    "permission-denied": "PermissionDenied", "client-error": "ClientError"
  };
  return map[cat] || "OtherError";
}

function formatEventText(ev, t) {
  const sec = ev.delayMs !== undefined ? (Math.round(ev.delayMs / 100) / 10).toString() : "";
  const label = ev.labelKey
    ? t(ev.labelKey)
    : (ev.category ? t(`cat${toPascal(ev.category)}`) : (ev.label || ""));
  const params = { label, retry: ev.retry ?? "", maxRetries: ev.maxRetries ?? "", turn: ev.turn ?? "", step: ev.step ?? "", seconds: sec };
  const map = {
    "in-turn-retry": "evInTurnRetry",
    "in-turn-recovered": "evInTurnRecovered",
    "in-turn-cancelled": "evInTurnCancelled",
    "skip-permanent": "evSkipPermanent",
    "followup-scheduled": "evFollowupScheduled",
    "followup-sent": "evFollowupSent",
    "followup-skipped": "evFollowupSkipped"
  };
  const key = map[ev.kind];
  return key ? t(key, params) : (ev.detail || ev.kind || "");
}

function eventTone(kind) {
  if (kind === "in-turn-recovered" || kind === "followup-sent") return "ok";
  if (kind === "in-turn-retry" || kind === "followup-scheduled") return "accent";
  return "warn";
}

function eventGroup(kind) {
  if (kind === "in-turn-retry" || kind === "in-turn-recovered" || kind === "in-turn-cancelled") return "in-turn";
  if (kind === "followup-scheduled" || kind === "followup-sent") return "followup";
  return "skip";
}

function formatLocalTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || "").slice(11, 19);
  try { return d.toLocaleTimeString([], { hour12: false }); } catch { return d.toISOString().slice(11, 19) + "Z"; }
}

function actionLabelKey(action) {
  const m = {
    "in-turn-retry": "actInTurnRetry",
    "in-turn-recovered": "actInTurnRecovered",
    "followup-sent": "actFollowupSent",
    "followup-skipped": "actFollowupSkipped",
    "skip-permanent": "actSkipPermanent",
    "followup-scheduled": "actFollowupScheduled"
  };
  return m[action] || "actOther";
}

function shortSessionId(sid) {
  const s = String(sid || "");
  if (s.length <= 18) return s;
  return `${s.slice(0, 10)}…${s.slice(-4)}`;
}

function ComposerDockPill(props) {
  const t = makeT(props);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async (signal) => {
    try {
      const r = await fetch(API_URL, { cache: "no-store", signal });
      if (!r.ok) return;
      const d = await r.json();
      if (alive.current) { setData(d); setErr(false); }
    } catch {
      // Ambient pill never disturbs chat when host route is unreachable.
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    const ctrl = new AbortController();
    load(ctrl.signal);
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      load(ctrl.signal);
    }, POLL_INTERVAL_MS);
    return () => { alive.current = false; ctrl.abort(); clearInterval(timer); };
  }, [load]);

  if (!data || !data.settings) return null;
  const on = data.settings.enabled !== false;
  const pending = data.pendingFollowups || 0;
  const label = on ? t("dockOn") : t("dockOff");

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fetch(API_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: !on })
      });
      if (!r.ok) { if (alive.current) setErr(true); return; }
      const d = await r.json();
      if (alive.current && d?.settings) { setData(d); setErr(false); }
    } catch {
      if (alive.current) setErr(true);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  return h("button", {
    type: "button",
    className: "dac-dock-pill",
    title: t("dockHint") + (pending > 0 ? " (" + pending + " pending globally)" : ""),
    "aria-label": label,
    "aria-pressed": on ? "true" : "false",
    disabled: busy,
    onClick: toggle,
    style: {
      display: "inline-flex", alignItems: "center", gap: 6,
      padding: "3px 10px", borderRadius: 999, fontSize: 11.5, lineHeight: 1.5,
      cursor: busy ? "wait" : "pointer", fontFamily: "inherit",
      border: "1px solid " + (err ? "var(--dsw-alias-state-error-primary)" : "var(--dsw-alias-border-l1)"),
      background: "var(--dsw-alias-bg-layer-1)",
      color: err ? "var(--dsw-alias-state-error-primary)" : (on ? "var(--dsw-alias-state-success-primary)" : "var(--dsw-alias-label-secondary)"),
      transition: "border-color .15s ease, background .15s ease"
    }
  },
    h("span", {
      style: {
        width: 6, height: 6, borderRadius: "50%", display: "inline-block",
        background: err ? "var(--dsw-alias-state-error-primary)" : (on ? "var(--dsw-alias-state-success-primary)" : "var(--dsw-alias-state-idle-primary)")
      },
      "aria-hidden": "true"
    }),
    h("span", null, err ? t("errLoad") : label + (pending > 0 ? " \u00b7 " + pending : ""))
  );
}

function AutoContinueSettings(props) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const [tab, setTab] = useState("policy");
  const [evFilter, setEvFilter] = useState("all");
  const flashTimer = useRef(null);
  const t = makeT(props);

  const reqSeq = useRef(0);
  const busyRef = useRef(false);
  const aliveRef = useRef(true);
  busyRef.current = busy;

  const load = useCallback(async (signal) => {
    if (busyRef.current) return; // never poll over an in-flight save
    const seq = ++reqSeq.current;
    try {
      const r = await fetch(API_URL, { cache: "no-store", signal });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const d = await r.json();
      if (!aliveRef.current || seq !== reqSeq.current || busyRef.current) return; // discard stale response
      setData(d);
      setErr((prev) => (prev?.kind === "load" ? null : prev));
    } catch (e) {
      if (e?.name === "AbortError" || !aliveRef.current) return;
      setErr((prev) => (prev?.kind === "save" ? prev : { kind: "load", message: String(e?.message || e) }));
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    const ctrl = new AbortController();
    load(ctrl.signal);
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (!busyRef.current) load(ctrl.signal);
    }, POLL_INTERVAL_MS);
    const onVis = () => { if (!document.hidden && !busyRef.current) load(ctrl.signal); };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVis);
    return () => {
      aliveRef.current = false;
      reqSeq.current += 1;
      ctrl.abort();
      clearInterval(timer);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVis);
      if (flashTimer.current) clearTimeout(flashTimer.current);
    };
  }, [load]);

  const update = async (patch) => {
    const seq = ++reqSeq.current; // invalidate any in-flight GET immediately
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await fetch(API_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch)
      });
      const d = await r.json().catch(() => null);
      if (!aliveRef.current || seq !== reqSeq.current) return;
      if (!r.ok) throw new Error(d?.error || ("HTTP " + r.status));
      if (!d || !d.settings) throw new Error("Unexpected response from host plugin");
      setData(d);
      setErr(null);
      setSavedFlash(true);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => { if (aliveRef.current) setSavedFlash(false); }, 2500);
    } catch (e) {
      if (!aliveRef.current) return;
      setSavedFlash(false);
      setErr({ kind: "save", message: String(e?.message || e) });
    } finally {
      if (aliveRef.current) { busyRef.current = false; setBusy(false); }
    }
  };

  if (props && props.view === "summary") {
    return h("span", { className: "dac-sub" }, t("summary"));
  }

  const settings = data?.settings || {};
  const stats = data?.stats || {};
  const masterOn = settings.enabled !== false && Boolean(data);
  const disabled = busy || masterOn === false || !data;
  const currentPreset = data?.preset || "custom";
  const version = data?.version || "2.1.0";

  const allEvents = stats.events || [];
  const filteredEvents = evFilter === "all" ? allEvents : allEvents.filter((ev) => eventGroup(ev.kind) === evFilter);

  function fieldNum(labelKey, key, min, max, isFloat) {
    return h("label", { key, className: "dac-field" },
      h("span", { style: { fontSize: 12, color: "var(--dsw-alias-label-secondary)" } }, t(labelKey)),
      h(NumberControl, {
        value: settings[key] ?? min, min, max, isFloat, disabled,
        ariaLabel: t(labelKey), onCommit: (v) => update({ [key]: v })
      }));
  }

  function statBox(num, label) {
    return h("div", { key: label, className: "dac-stat" },
      h("div", { className: "dac-stat-n" }, num),
      h("div", { className: "dac-stat-l" }, label));
  }

  const card = (titleKey, descKey, children, extraStyle) =>
    h("div", { className: "dac-card", key: titleKey || undefined, style: extraStyle },
      titleKey ? h("div", { className: "dac-card-h" },
        h("h3", { className: "dac-h2" }, t(titleKey)),
        descKey ? h("div", { className: "dac-hint" }, t(descKey)) : null) : null,
      ...children.filter(Boolean));

  const rowNum = (labelKey, hintKey, key, min, max) =>
    h("div", { className: "dac-row", key },
      h("div", { className: "dac-row-text" },
        h("div", { className: "dac-label" }, t(labelKey)),
        h("div", { className: "dac-hint" }, t(hintKey))),
      h(NumberControl, {
        value: settings[key] ?? min, min, max, disabled, compact: true,
        ariaLabel: t(labelKey), onCommit: (v) => update({ [key]: v })
      }));

  const heroChildren = [
    h("div", { className: "dac-hero-top", key: "top" },
      h("div", { className: "dac-title-wrap" },
        h("div", { className: "dac-title-line" },
          h("h2", { className: "dac-h1" }, t("title")),
          h("span", { className: "dac-badge " + (!data ? "dac-badge--idle" : (masterOn ? "" : "dac-badge--paused")) },
            h("span", { className: "dac-dot" + (masterOn ? " dac-dot--pulse" : "") }),
            !data ? t("badgeLoading") : (masterOn ? t("badgeLive") : t("badgePaused"))),
          h("span", { className: "dac-ver" }, "v" + version)),
        h("p", { className: "dac-sub" }, t("summary"))),
      h("div", { className: "dac-actions" },
        h("button", { type: "button", className: "dac-btn", disabled: busy, onClick: () => load() }, t("refresh")),
        h("button", {
          type: "button",
          className: "dac-btn" + (masterOn ? "" : " dac-btn--primary"),
          "aria-label": masterOn ? t("toggleOnLabel") : t("toggleOffLabel"),
          disabled: busy || !data,
          onClick: () => update({ enabled: !masterOn })
        }, masterOn ? t("toggleOn") : t("toggleOff")))),
    h("div", { className: "dac-master-state", key: "master-state" }, masterOn ? t("masterOn") : t("masterOff")),
    h("p", { className: "dac-sub", key: "master-desc" }, masterOn ? t("masterOnDesc") : t("masterOffDesc")),
    h("div", {
      key: "presets",
      style: { marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--dsw-alias-border-l1)" }
    },
      h("div", { className: "dac-section-head" },
        h("span", { className: "dac-h2" }, t("presetLabel")),
        currentPreset === "custom" ? h("span", { className: "dac-tag dac-tag--accent" }, t("presetCustomBadge")) : null),
      h("div", { className: "dac-presets", role: "group", "aria-label": t("presetLabel") },
        PRESET_META.map((p) => {
          const active = currentPreset === p.id;
          return h("button", {
            type: "button", key: p.id,
            className: "dac-preset" + (active ? " dac-preset--active" : ""),
            "aria-pressed": active ? "true" : "false",
            disabled: busy || !data,
            onClick: () => { if (!active) update({ preset: p.id }); }
          },
            h("div", { className: "dac-preset-top" },
              h("span", { className: "dac-preset-t" }, t(p.titleKey)),
              active ? h("span", { className: "dac-preset-check", "aria-hidden": "true" }, "\u2713") : null),
            h("div", { className: "dac-preset-d" }, t(p.descKey)));
        }))),
    h("div", { key: "pipeline", style: { marginTop: 16 } },
      h("div", { className: "dac-h2", style: { marginBottom: 8 } }, t("pipelineTitle")),
      h("div", { className: "dac-pipeline" },
        h("div", { className: "dac-step" },
          h("div", { className: "dac-step-t" }, t("pipe1T")),
          h("div", { className: "dac-step-d" }, t("pipe1D")),
          h("div", { className: "dac-step-m" }, t("pipe1Meta", { official: stats.officialHandled || 0 }))),
        h("span", { className: "dac-arrow", "aria-hidden": "true" }, "\u2192"),
        h("div", { className: "dac-step dac-step--hi" },
          h("div", { className: "dac-step-t" }, t("pipe2T")),
          h("div", { className: "dac-step-d" }, t("pipe2D")),
          h("div", { className: "dac-step-m" }, t("pipe2Meta", { retries: stats.inTurnRetries || 0, ok: stats.inTurnRecovered || 0 }))),
        h("span", { className: "dac-arrow", "aria-hidden": "true" }, "\u2192"),
        h("div", { className: "dac-step" },
          h("div", { className: "dac-step-t" }, t("pipe3T")),
          h("div", { className: "dac-step-d" }, t("pipe3D")),
          h("div", { className: "dac-step-m" }, t("pipe3Meta", { sent: stats.followupsSent || 0, pending: data?.pendingFollowups || 0 }))))),
    err ? h("div", { className: "dac-alert", role: "alert", key: "alert" },
      h("div", { className: "dac-alert-t" }, t(err.kind === "save" ? "errSave" : "errLoad"), " ", err.message),
      h("div", { className: "dac-hint", style: { marginTop: 4 } }, t(err.kind === "save" ? "errSaveHint" : "errHint"))) : null,
    h("div", {
      key: "status-line",
      style: { marginTop: 10, fontSize: 12, color: savedFlash ? "var(--dsw-alias-state-success-primary)" : "var(--dsw-alias-label-secondary)" },
      role: "status", "aria-live": "polite"
    }, busy ? t("saving") : (savedFlash ? t("savedOk") : (data ? t("saveStatusHint") : t("loading"))))
  ];

  const heroCard = h("div", { className: "dac-card dac-card--accent" }, ...heroChildren);

  const tabBar = h("div", { className: "dac-tabs", role: "tablist", "aria-label": t("title") },
    h("button", {
      type: "button", role: "tab", id: "dac-tab-policy",
      "aria-selected": tab === "policy" ? "true" : "false", "aria-controls": "dac-panel-policy",
      className: "dac-tab", onClick: () => setTab("policy")
    }, t("tabPolicy")),
    h("button", {
      type: "button", role: "tab", id: "dac-tab-monitor",
      "aria-selected": tab === "monitor" ? "true" : "false", "aria-controls": "dac-panel-monitor",
      className: "dac-tab", onClick: () => setTab("monitor")
    }, t("tabMonitor")));

  const layer1 = card("cardLayer1Title", "cardLayer1Desc", [
    h("div", { className: "dac-grid-2", key: "grid" },
      h(ToggleRow, { label: t("optInTurnL"), hint: t("optInTurnH"), checked: settings.inTurnRetry !== false, disabled, onChange: (v) => update({ inTurnRetry: v }) }),
      h(ToggleRow, { label: t("optNonOfficialL"), hint: t("optNonOfficialH"), checked: settings.retryNonOfficial !== false, disabled, onChange: (v) => update({ retryNonOfficial: v }) }),
      h(ToggleRow, { label: t("optOfficialFallbackL"), hint: t("optOfficialFallbackH"), checked: settings.retryAfterOfficialExhausted !== false, disabled, onChange: (v) => update({ retryAfterOfficialExhausted: v }) }),
      rowNum("optMaxInTurnL", "optMaxInTurnH", "maxInTurnRetries", 0, 40))
  ]);

  const layer2 = card("cardLayer2Title", "cardLayer2Desc", [
    h(ToggleRow, { label: t("optAutoFollowupL"), hint: t("optAutoFollowupH"), checked: settings.autoFollowup !== false, disabled, onChange: (v) => update({ autoFollowup: v }) }),
    h(ToggleRow, { label: t("optMaxTokensL"), hint: t("optMaxTokensH"), checked: settings.autoContinueMaxTokens !== false, disabled, onChange: (v) => update({ autoContinueMaxTokens: v }) })
  ]);

  const advancedDetails = h("details", { className: "dac-details", style: { marginTop: 16 } },
    h("summary", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 } },
      h("span", null,
        h("span", { className: "dac-label", style: { display: "block" } }, t("cardAdvancedTitle")),
        h("span", { className: "dac-hint", style: { display: "block" } }, t("cardAdvancedDesc"))),
      h("span", { className: "dac-caret", style: { color: "var(--dsw-alias-label-secondary)", fontSize: 13, display: "inline-block", transition: "transform .15s ease" }, "aria-hidden": "true" }, "\u25be")),
    h(ToggleRow, { label: t("optIncludeSubagentsL"), hint: t("optIncludeSubagentsH"), checked: settings.includeSubagents === true, disabled, onChange: (v) => update({ includeSubagents: v }) }),
    h(ToggleRow, { label: t("optUnknownInTurnL"), hint: t("optUnknownInTurnH"), checked: settings.retryUnknownErrors === true, disabled, onChange: (v) => update({ retryUnknownErrors: v }) }),
    h(ToggleRow, { label: t("optUnknownFollowupL"), hint: t("optUnknownFollowupH"), checked: settings.followupOnOtherErrors === true, disabled, onChange: (v) => update({ followupOnOtherErrors: v }) }),
    h("div", { style: { paddingTop: 12 } },
      h("div", { className: "dac-label" }, t("optMessageL")),
      h("div", { className: "dac-hint" }, t("optMessageH")),
      h(MessageEditor, { value: settings.messageText ?? "", disabled, onCommit: (v) => update({ messageText: v }), t })));

  const layer3 = card("cardLayer3Title", "cardLayer3Desc", [
    rowNum("optMaxFollowupL", "optMaxFollowupH", "maxFollowupsPerWindow", 0, 30),
    h("div", { className: "dac-field-grid" },
      fieldNum("optInitialDelayL", "initialDelayMs", 500, 60000),
      fieldNum("optMaxDelayL", "maxDelayMs", 1000, 300000),
      fieldNum("optJitterL", "jitterRatio", 0, 1, true),
      fieldNum("optRetryAfterCapL", "retryAfterCapMs", 5000, 600000),
      fieldNum("optFollowupMinL", "followupMinDelayMs", 1000, 60000),
      fieldNum("optFollowupMaxL", "followupMaxDelayMs", 1500, 120000)),
    advancedDetails
  ]);

  const redLine = h("div", { className: "dac-redline" },
    h("div", { className: "dac-redline-t" }, t("redLineTitle")),
    h("div", { className: "dac-sub", style: { fontSize: 12.5 } }, t("redLineDesc")));

  const policyPanel = h("div", { role: "tabpanel", id: "dac-panel-policy", "aria-labelledby": "dac-tab-policy" },
    layer1, layer2, layer3, redLine);

  const sessionItems = (data?.activeSessions || []).length === 0
    ? [h("div", { className: "dac-hint", style: { padding: "6px 0" } }, t("activeSessionsEmpty"))]
    : (data?.activeSessions || []).slice(0, 8).map((s) => h("div", { className: "dac-sess", key: s.sessionId },
        h("div", null,
          h("div", { className: "dac-sess-id" }, t("sessionShort", { id: shortSessionId(s.sessionId) })),
          h("div", { className: "dac-hint", style: { fontSize: 11.5 } },
            t("sessionLastAt", { time: formatLocalTime(s.lastActionAt) }), " \u00b7 ", t("sessionFollowups", { n: s.followupsInWindow || 0 }))),
        h("div", { style: { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" } },
          h("span", { className: "dac-tag" }, t(actionLabelKey(s.lastAction))),
          s.pending ? h("span", { className: "dac-tag dac-tag--accent" }, t("sessionPending")) : null)));

  const sessionsCard = h("div", { className: "dac-card" },
    h("div", { className: "dac-section-head" },
      h("h3", { className: "dac-h2" }, t("activeSessionsTitle")),
      h("span", { className: "dac-tag" }, t("pendingCount", { n: data?.pendingFollowups || 0 }))),
    ...sessionItems);

  const eventItems = filteredEvents.length === 0
    ? [h("div", { className: "dac-hint" }, t("eventsEmpty"))]
    : filteredEvents.slice(0, 30).map((ev, i) => {
        const tone = eventTone(ev.kind);
        const dotColor = tone === "ok" ? "var(--dsw-alias-state-success-primary)" : (tone === "accent" ? "var(--dsw-alias-brand-primary)" : "var(--dsw-alias-state-warn-primary)");
        return h("div", { className: "dac-ev", key: ev.time + "-" + i },
          h("span", { className: "dac-ev-time" }, formatLocalTime(ev.time)),
          h("span", { className: "dac-ev-dot", style: { background: dotColor }, "aria-hidden": "true" }),
          h("span", { className: "dac-ev-text" }, formatEventText(ev, t)));
      });

  const eventsCard = h("div", { className: "dac-card" },
    h("div", { className: "dac-section-head" },
      h("h3", { className: "dac-h2" }, t("eventsTitle")),
      h("div", { className: "dac-chips", role: "group", "aria-label": t("eventsTitle") },
        [["all", "filterAll"], ["in-turn", "filterInTurn"], ["followup", "filterFollowup"], ["skip", "filterSkip"]].map(([key, labelKey]) =>
          h("button", {
            type: "button", key, className: "dac-chip",
            "aria-pressed": evFilter === key ? "true" : "false",
            onClick: () => setEvFilter(key)
          }, t(labelKey))))),
    ...eventItems);

  const kpiCard = card(null, null, [
    h("div", { className: "dac-stats", key: "stats" },
      statBox(stats.inTurnRetries || 0, t("statInTurn")),
      statBox(stats.inTurnRecovered || 0, t("statRecovered")),
      statBox(stats.followupsSent || 0, t("statFollowup")),
      statBox(stats.skippedPermanent || 0, t("statBlocked"))),
    h("div", { className: "dac-hint" }, t("statSecondary", {
      official: stats.officialHandled || 0,
      skipped: stats.followupsSkipped || 0,
      rate: stats.followupsRateLimited || 0,
      cancelled: stats.inTurnCancelled || 0
    }))
  ]);

  const monitorPanel = h("div", { role: "tabpanel", id: "dac-panel-monitor", "aria-labelledby": "dac-tab-monitor" },
    kpiCard, sessionsCard, eventsCard);

  return h("div", { className: "dac-root" },
    h("style", null, CSS),
    heroCard,
    tabBar,
    tab === "policy" ? policyPanel : monitorPanel);

}

function apply(ctx) {
  if (ctx.locale && typeof ctx.locale.register === "function") {
    ctx.effect(() => ctx.locale.register(NS, { en: EN, zh: ZH }), "dsh-auto-continue: locale dictionaries");
  }

  ctx.effect(() => ctx.slots.inject("settings.section", () => ctx.slots.register({
    name: "settings.section",
    id: "dsh-auto-continue",
    order: 33,
    locale: NS,
    label: () => {
      const active = ctx.locale?.getSnapshot?.()?.active || ctx.locale?.getLocale?.()?.active || "en";
      return String(active).startsWith("zh") ? ZH.navLabel : EN.navLabel;
    }
  }, AutoContinueSettings)), "dsh-auto-continue: settings section");

  ctx.effect(() => ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
    name: "plugins.bundle.config",
    key: "dsh-auto-continue",
    locale: NS
  }, AutoContinueSettings)), "dsh-auto-continue: bundle config");

  // Ambient pill below the composer so users can pause/resume without opening settings.
  // Uses the official composer.dock slot only (no DOM queries, no canvas mutation).
  ctx.effect(() => ctx.slots.inject("conversation.composer.dock", () => ctx.slots.register({
    name: "conversation.composer.dock",
    id: "dsh-auto-continue",
    order: 20,
    locale: NS
  }, ComposerDockPill)), "dsh-auto-continue: composer dock pill");
}

const inject = ["slots", "locale"];
const index_default = { inject, apply };
module.exports = { apply, inject, default: index_default };
return module.exports; } });

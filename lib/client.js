window.__ModuleLoader__.load({ id: "dsh-auto-continue", factory: (require) => {
var module = { exports: {} };
var exports = module.exports;
const React = require("react");
const { useState, useEffect, useCallback, useRef } = React;
const h = React.createElement;

const NS = "dshAutoContinue";
const API_URL = "/api/dsh-auto-continue/status";
const POLL_INTERVAL_MS = 5000;

const EN = {
  navLabel: "Auto continue",
  title: "Model auto continue",
  summary: "Automatic recovery after model timeouts, 5xx, Cloudflare blocks, and stream interruptions.",
  intro: "Official-first layered recovery without modifying any host files: 1) official llm-retry runs first; 2) when official declines or exhausts, this plugin retries in-turn without adding chat bubbles; 3) only if the turn still fails does it send a post-turn continuation. Real 401 keys, billing exhaustion, unknown models, context overflow, manual stops, and policy blocks are never auto-retried.",
  badgeLive: "Active",
  badgePaused: "Paused",
  badgeLoading: "Loading",
  refresh: "Refresh now",
  loading: "Loading status...",
  statusHint: "Settings save immediately to the profile patch and take effect live.",
  savedOk: "Saved and applied live.",
  errLoad: "Could not reach the host plugin:",
  errHint: "If you just installed or updated, toggle this bundle off and on in Settings -> Plugins (or restart DeepSeek Harness).",
  errSave: "Save did not apply (previous settings are still active):",
  errSaveHint: "The edit was not written. Check the reason above (for example out-of-range values or an unavailable config editor) and try again.",
  groupSwitches: "Core switches",
  groupLimits: "Budgets and limits",
  groupBackoff: "Backoff and timing (milliseconds)",
  groupAdvanced: "Advanced recovery scope",
  groupStats: "Recovery statistics and recent events",
  optEnabledL: "Enable automatic recovery",
  optEnabledH: "Master switch. Turning it off stops all in-turn gap-fill retries and pending continuations immediately.",
  optInTurnL: "In-turn gap-fill retry",
  optInTurnH: "Retries the failed step inside the open turn. Never touches steps official llm-retry is handling.",
  optNonOfficialL: "Handle errors official ignores by default",
  optNonOfficialH: "Cloudflare 403 HTML challenge pages, stream/socket cuts reported under UNKNOWN or STREAM_CLOSED, and NO_ADAPTER reload races.",
  optOfficialFallbackL: "Back up official retry after it gives up",
  optOfficialFallbackH: "Covers Retry-After longer than official maxDelay (such as 521 with Retry-After: 120s) and official budget exhaustion on TIMEOUT/SERVER/TRANSPORT.",
  optAutoFollowupL: "Post-turn continuation fallback",
  optAutoFollowupH: "If a turn still fails, schedules a continuation after a cancellable delay. Cancelled instantly when you send input, abort, or external work enters the inbox.",
  optMaxTokensL: "Continue on max-tokens truncation",
  optMaxTokensH: "When a reply stops at the output token limit, asks the model to continue writing (uses message text or a short default prompt).",
  optIncludeSubagentsL: "Also guard subagent and side sessions",
  optIncludeSubagentsH: "Off by default so parent-agent orchestration is not disturbed. Enable only if child sessions should also auto-recover.",
  optUnknownInTurnL: "In-turn retry for unclassified errors",
  optUnknownInTurnH: "Advanced, default off. Deterministic errors (401/403/402/4xx, context overflow, cancelled) stay excluded.",
  optUnknownFollowupL: "Post-turn continuation for unclassified errors",
  optUnknownFollowupH: "Advanced, default off. Never applies to non-recoverable errors.",
  optMaxInTurnL: "Max in-turn retries per step",
  optMaxInTurnH: "0-40. Extra gap-fill retries after official retry declines; default 8.",
  optMaxFollowupL: "Max continuations per 15 min",
  optMaxFollowupH: "Per-session loop guard within any 15-minute window; default 4.",
  optInitialDelayL: "Initial backoff (ms)",
  optMaxDelayL: "Max backoff cap (ms)",
  optJitterL: "Jitter ratio (0-1)",
  optRetryAfterCapL: "Retry-After cap (ms)",
  optFollowupMinL: "Followup min delay (ms)",
  optFollowupMaxL: "Followup max delay (ms)",
  optMessageL: "Continuation message text (empty recommended)",
  optMessageH: "Empty = official retry marker (content: [], no extra bubble) for failures and a short prompt for max-tokens. Or set your own text such as \"继续\".",
  saveText: "Save text",
  savedHint: "Press Enter, click outside, or click Save text to apply.",
  statInTurn: "In-turn retries",
  statRecovered: "In-turn recovered steps",
  statFollowup: "Continuations sent",
  statExtra: "Official retry handled: {official} · Permanent skips: {permanent} · Followups skipped: {skipped}",
  eventsEmpty: "No recovery events recorded by this plugin yet (official llm-retry is still working normally).",
  pendingCount: "Pending continuation timers: {n}",
  evInTurnRetry: "{label} -> in-turn {retry}/{maxRetries} in {seconds}s",
  evInTurnRecovered: "In-turn recovery succeeded after {retry} retries (turn {turn}, step {step})",
  evInTurnCancelled: "In-turn retry cancelled because settings changed",
  evSkipPermanent: "Skipped non-recoverable failure: {label}",
  evFollowupScheduled: "Continuation scheduled in {seconds}s",
  evFollowupSent: "Automatic continuation sent",
  evFollowupSkipped: "Automatic continuation skipped",
  catCfBlock: "Cloudflare 403 HTML block",
  catNoAdapter: "Adapter reload race (NO_ADAPTER)",
  catTransportCut: "Stream / socket cut",
  catRateLimit: "Rate limit (429)",
  catTimeout: "Connect / request timeout",
  catTransport: "Transport connection error",
  catServer: "Upstream 5xx / server error",
  catOfficialRetryable: "Official retryable error",
  catAuthPermanent: "Invalid API key (401)",
  catQuota: "Balance / billing quota",
  catUnknownModel: "Unknown model name",
  catContextOverflow: "Context length exceeded",
  catCancelled: "Cancelled",
  catPermissionDenied: "Forbidden (403)",
  catClientError: "HTTP client error (4xx)",
  catOtherError: "Unclassified error"
};

const ZH = {
  navLabel: "模型自动继续",
  title: "模型自动继续（dsh-auto-continue）",
  summary: "模型超时、5xx、Cloudflare 拦截、断流中断后的自动恢复与断点续跑。",
  intro: "不改任何宿主源码的三层补位：1）官方 llm-retry 先处理；2）官方不管或放弃时，在轮内原地退避重试（不往聊天里插消息）；3）整轮仍失败结束才兜底续跑。真 401 密钥失效、欠费、模型名不存在、上下文超长、手动停止与策略拦截绝不盲目重试。",
  badgeLive: "运行中",
  badgePaused: "已暂停",
  badgeLoading: "加载中",
  refresh: "立即刷新",
  loading: "正在读取状态…",
  statusHint: "修改即时写入 profile 配置并实时生效。",
  savedOk: "已保存并实时生效。",
  errLoad: "无法连接宿主插件：",
  errHint: "如果刚安装或更新，请在「设置 → 插件」中将本插件关闭再开启一次（或重启 DeepSeek Harness）。",
  errSave: "保存未生效（当前仍运行旧配置）：",
  errSaveHint: "本次修改没有写入。请查看上方原因（如参数越界或官方配置编辑器暂不可用）后重试。",
  groupSwitches: "核心开关",
  groupLimits: "次数与防循环上限",
  groupBackoff: "退避与延迟参数（毫秒）",
  groupAdvanced: "高级恢复范围（谨慎开启）",
  groupStats: "恢复统计与最近事件",
  optEnabledL: "启用自动继续守护（总开关）",
  optEnabledH: "关闭后立即停止所有轮内补位重试与待发送的自动续跑。",
  optInTurnL: "轮内无感补位重试",
  optInTurnH: "在当前轮次内重跑失败步骤，不往对话插消息；官方正在重试的步骤绝不插手。",
  optNonOfficialL: "处理官方默认不管的错误",
  optNonOfficialH: "Cloudflare 403 HTML 假密钥拦截、UNKNOWN/STREAM_CLOSED 下的流式断连、NO_ADAPTER 适配器重载竞态。",
  optOfficialFallbackL: "补位官方放弃或耗尽的重试",
  optOfficialFallbackH: "包含 Retry-After 超过官方上限（如 521 带 Retry-After: 120 秒），以及 TIMEOUT/SERVER/TRANSPORT 官方重试次数耗尽。",
  optAutoFollowupL: "整轮失败后的自动续跑兜底",
  optAutoFollowupH: "轮内仍救不回来导致整轮失败时，延迟几秒自动续跑。你发新消息、点停止或收件箱出现新任务时立即取消。",
  optMaxTokensL: "max-tokens 输出截断自动续写",
  optMaxTokensH: "模型因单次 token 上限没说完就停下时自动让它接着写（用自定义续跑文本或默认简短提示）。",
  optIncludeSubagentsL: "同时守护子代理与旁路会话",
  optIncludeSubagentsH: "默认关闭，避免干扰父子任务编排。开启后子代理会话遇到可恢复错误也会自动重试/续跑。",
  optUnknownInTurnL: "对未分类错误也做轮内重试",
  optUnknownInTurnH: "高级选项，默认关闭。401/403/402/4xx、上下文超长、主动取消仍会被硬性排除。",
  optUnknownFollowupL: "对未分类错误也做整轮续跑",
  optUnknownFollowupH: "高级选项，默认关闭。永不作用于不可恢复的确定性错误。",
  optMaxInTurnL: "单步最大补位重试次数",
  optMaxInTurnH: "0~40。官方放弃后额外补位的次数，默认 8。",
  optMaxFollowupL: "15 分钟续跑上限",
  optMaxFollowupH: "每个会话 15 分钟内最多自动续跑次数（防死循环），默认 4。",
  optInitialDelayL: "初始退避",
  optMaxDelayL: "单次退避上限",
  optJitterL: "抖动比例 (0~1)",
  optRetryAfterCapL: "Retry-After 冷却上限",
  optFollowupMinL: "续跑最小延迟",
  optFollowupMaxL: "续跑最大延迟",
  optMessageL: "自动续跑文本（留空推荐）",
  optMessageH: "留空时：报错失败用官方空内容断点续跑（界面显示为「继续」标记，无多余文字气泡）；max-tokens 截断用默认续写提示。也可自定义如「继续」。",
  saveText: "保存文本",
  savedHint: "按回车、点击输入框外或点击「保存文本」生效。",
  statInTurn: "轮内补位重试",
  statRecovered: "轮内成功恢复步数",
  statFollowup: "自动续跑次数",
  statExtra: "官方 llm-retry 接管：{official} · 永久错误跳过：{permanent} · 续跑安全跳过：{skipped}",
  eventsEmpty: "尚未记录本插件触发的恢复事件（官方 llm-retry 仍在正常工作）。",
  pendingCount: "待执行的续跑计时器：{n}",
  evInTurnRetry: "{label} → 轮内补位第 {retry}/{maxRetries} 次（{seconds} 秒后重试）",
  evInTurnRecovered: "第 {turn} 轮第 {step} 步：经 {retry} 次补位后已在轮内恢复生成",
  evInTurnCancelled: "退避期间配置开关已关闭，已取消本次轮内补位",
  evSkipPermanent: "跳过不可自动恢复的错误：{label}",
  evFollowupScheduled: "已排入整轮续跑，{seconds} 秒后执行",
  evFollowupSent: "已通过官方接口自动发送续跑",
  evFollowupSkipped: "本次自动续跑已被安全保护跳过",
  catCfBlock: "Cloudflare 403 拦截页",
  catNoAdapter: "适配器重载竞态（NO_ADAPTER）",
  catTransportCut: "流式/套接字断连",
  catRateLimit: "触发限流（429）",
  catTimeout: "连接/请求超时",
  catTransport: "传输层连接错误",
  catServer: "上游 5xx/服务器错误",
  catOfficialRetryable: "官方可重试错误",
  catAuthPermanent: "API 密钥无效（401）",
  catQuota: "账户余额/额度不足",
  catUnknownModel: "模型名未配置",
  catContextOverflow: "上下文长度超限",
  catCancelled: "请求已取消",
  catPermissionDenied: "权限拒绝（403）",
  catClientError: "客户端请求错误（4xx）",
  catOtherError: "未分类错误"
};

const s = {
  wrap: { padding: "4px 0 24px", maxWidth: 920, width: "100%", boxSizing: "border-box", color: "var(--dsw-alias-label-primary)" },
  card: { background: "var(--dsw-alias-bg-layer-1)", border: "1px solid var(--dsw-alias-border-l2)", borderRadius: 12, padding: 18, marginBottom: 14 },
  titleRow: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 8 },
  title: { fontSize: 16, fontWeight: 600 },
  groupTitle: { fontSize: 14, fontWeight: 600, marginBottom: 6, color: "var(--dsw-alias-label-primary)" },
  desc: { fontSize: 13, color: "var(--dsw-alias-label-secondary)", lineHeight: 1.65, margin: "6px 0 10px" },
  hint: { fontSize: 12, color: "var(--dsw-alias-label-secondary)", lineHeight: 1.55 },
  row: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, padding: "10px 0", borderTop: "1px solid var(--dsw-alias-border-l1)" },
  rowText: { flex: 1, minWidth: 0 },
  label: { fontSize: 14, fontWeight: 500, color: "var(--dsw-alias-label-primary)" },
  input: { width: 110, maxWidth: "100%", boxSizing: "border-box", padding: "6px 8px", borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2)", background: "var(--dsw-alias-bg-layer-2)", color: "var(--dsw-alias-label-primary)", fontSize: 13 },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginTop: 10 },
  field: { display: "flex", flexDirection: "column", gap: 6, padding: "10px", borderRadius: 8, background: "var(--dsw-alias-bg-layer-2)", border: "1px solid var(--dsw-alias-border-l1)" },
  statGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginBottom: 10 },
  stat: { background: "var(--dsw-alias-bg-layer-2)", borderRadius: 8, padding: "10px 12px", border: "1px solid var(--dsw-alias-border-l1)" },
  statNum: { fontSize: 22, fontWeight: 700 },
  evItem: { fontSize: 12, padding: "7px 0", borderTop: "1px solid var(--dsw-alias-border-l1)", color: "var(--dsw-alias-label-secondary)", overflowWrap: "anywhere" },
  btn: { fontSize: 12, padding: "6px 12px", borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2)", background: "var(--dsw-alias-bg-layer-2)", color: "var(--dsw-alias-label-primary)", cursor: "pointer" },
  details: { marginTop: 12, padding: "4px 0" },
  summaryBox: { fontSize: 12, color: "var(--dsw-alias-label-secondary)", cursor: "pointer", fontWeight: 600, padding: "6px 0" }
};

function makeT(props) {
  const slotT = typeof props?.t === "function" ? props.t : null;
  const fallbackLocale = (typeof navigator !== "undefined" && /^zh/i.test(navigator.language || "")) ? "zh" : "en";
  return (key, params) => {
    let out;
    if (slotT) {
      try { out = slotT(key, params); } catch { out = undefined; }
    }
    if (typeof out !== "string" || !out || out === key) {
      const dict = fallbackLocale === "zh" ? ZH : EN;
      out = dict[key] || EN[key] || key;
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          out = out.split(`{${k}}`).join(String(v));
        }
      }
    }
    return out;
  };
}

function Toggle({ checked, onChange, disabled, label }) {
  return h("button", {
    type: "button",
    role: "switch",
    "aria-label": label || undefined,
    "aria-checked": checked ? "true" : "false",
    disabled: !!disabled,
    onClick: () => onChange(!checked),
    style: {
      width: 42, height: 24, borderRadius: 12, border: "none", padding: 0,
      cursor: disabled ? "not-allowed" : "pointer",
      opacity: disabled ? 0.55 : 1,
      background: checked ? "var(--dsw-alias-brand-primary)" : "var(--dsw-alias-border-l2)",
      position: "relative", flexShrink: 0, transition: "background .15s"
    }
  }, h("span", {
    style: {
      position: "absolute", top: 2, left: checked ? 20 : 2, width: 20, height: 20, borderRadius: "50%",
      background: "var(--dsw-alias-bg-base)", transition: "left .15s"
    }
  }));
}

function ToggleRow({ label, hint, checked, onChange, disabled }) {
  return h("div", { style: s.row },
    h("div", { style: s.rowText }, h("div", { style: s.label }, label), h("div", { style: s.hint }, hint)),
    h(Toggle, { checked: !!checked, disabled, onChange, label }));
}

function DraftNumber({ value, min, max, isFloat, step, disabled, onCommit }) {
  const format = (v) => String(v);
  const [draft, setDraft] = useState(format(value));
  const dirty = useRef(false);
  useEffect(() => { if (!dirty.current) setDraft(format(value)); }, [value]);

  const commit = () => {
    const wasDirty = dirty.current;
    dirty.current = false;
    if (!wasDirty) {
      setDraft(format(value));
      return;
    }
    const num = Number(draft);
    if (draft.trim() === "" || !Number.isFinite(num)) {
      setDraft(format(value));
      return;
    }
    const clamped = Math.min(max, Math.max(min, isFloat ? num : Math.round(num)));
    setDraft(format(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  return h("input", {
    type: "number",
    min,
    max,
    step: step ?? (isFloat ? 0.05 : 1),
    value: draft,
    disabled: !!disabled,
    style: s.input,
    onFocus: () => { dirty.current = false; },
    onChange: (e) => { dirty.current = true; setDraft(e.target.value); },
    onBlur: commit,
    onKeyDown: (e) => { if (e.key === "Enter") e.currentTarget.blur(); }
  });
}

function DraftText({ value, disabled, placeholder, onCommit, labels }) {
  const [draft, setDraft] = useState(String(value ?? ""));
  const dirty = useRef(false);
  useEffect(() => { if (!dirty.current) setDraft(String(value ?? "")); }, [value]);
  const commit = (force) => {
    if (!dirty.current && !force) {
      setDraft(String(value ?? ""));
      return;
    }
    dirty.current = false;
    const clean = String(draft).slice(0, 200);
    if (clean !== value) onCommit(clean);
    else setDraft(clean);
  };
  return h("div", { style: { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 6 } },
    h("input", {
      type: "text",
      value: draft,
      maxLength: 200,
      placeholder,
      disabled: !!disabled,
      style: { ...s.input, flex: 1, minWidth: 180 },
      onFocus: () => { dirty.current = false; },
      onChange: (e) => { dirty.current = true; setDraft(e.target.value); },
      onBlur: () => commit(false),
      onKeyDown: (e) => { if (e.key === "Enter") e.currentTarget.blur(); }
    }),
    h("button", { type: "button", style: s.btn, disabled: !!disabled || (draft === String(value ?? "") && !dirty.current), onClick: () => commit(true) }, labels.saveText));
}

function formatEventText(ev, t) {
  const sec = ev.delayMs !== undefined ? (Math.round(ev.delayMs / 100) / 10).toString() : "";
  const label = ev.category ? t(`cat${toPascalCat(ev.category)}`) : (ev.label || "");
  const params = { label, retry: ev.retry ?? "", maxRetries: ev.maxRetries ?? "", turn: ev.turn ?? "", step: ev.step ?? "", seconds: sec };
  const keyByKind = {
    "in-turn-retry": "evInTurnRetry",
    "in-turn-recovered": "evInTurnRecovered",
    "in-turn-cancelled": "evInTurnCancelled",
    "skip-permanent": "evSkipPermanent",
    "followup-scheduled": "evFollowupScheduled",
    "followup-sent": "evFollowupSent",
    "followup-skipped": "evFollowupSkipped"
  };
  const key = keyByKind[ev.kind];
  if (!key) return ev.detail || ev.kind || "";
  return t(key, params);
}

function toPascalCat(cat) {
  const map = {
    "cf-block": "CfBlock",
    "no-adapter": "NoAdapter",
    "transport-cut": "TransportCut",
    "rate-limit": "RateLimit",
    "timeout": "Timeout",
    "transport": "Transport",
    "server": "Server",
    "official-retryable": "OfficialRetryable",
    "auth-permanent": "AuthPermanent",
    "quota": "Quota",
    "unknown-model": "UnknownModel",
    "context-overflow": "ContextOverflow",
    "cancelled": "Cancelled",
    "permission-denied": "PermissionDenied",
    "client-error": "ClientError",
    "other-error": "OtherError"
  };
  return map[cat] || "OtherError";
}

function formatLocalTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || "");
  try {
    return d.toLocaleTimeString([], { hour12: false });
  } catch {
    return d.toISOString().slice(11, 19) + "Z";
  }
}

function AutoContinueSettings(props) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const flashTimer = useRef(null);
  const t = makeT(props);

  const load = useCallback(async (signal) => {
    try {
      const r = await fetch(API_URL, { cache: "no-store", signal });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const d = await r.json();
      setData(d);
      setErr((prev) => (prev?.kind === "load" ? null : prev));
    } catch (e) {
      if (e?.name === "AbortError") return;
      setErr((prev) => (prev?.kind === "save" ? prev : { kind: "load", message: String(e?.message || e) }));
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal);
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      load();
    }, POLL_INTERVAL_MS);
    const onVis = () => { if (!document.hidden) load(); };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVis);
    return () => {
      ctrl.abort();
      clearInterval(timer);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVis);
      if (flashTimer.current) clearTimeout(flashTimer.current);
    };
  }, [load]);

  const update = async (patch) => {
    setBusy(true);
    try {
      const r = await fetch(API_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch)
      });
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error(d?.error || ("HTTP " + r.status));
      if (!d || !d.settings) throw new Error("Unexpected response from host plugin");
      setData(d);
      setErr(null);
      setSavedFlash(true);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setSavedFlash(false), 2500);
    } catch (e) {
      setSavedFlash(false);
      setErr({ kind: "save", message: String(e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  if (props && props.view === "summary") {
    return h("span", { style: s.hint }, t("summary"));
  }

  const settings = data?.settings || {};
  const stats = data?.stats || {};
  const masterOff = settings.enabled === false;
  const dis = busy || masterOff;
  const settingsLocked = busy || !data;

  return h("div", { style: s.wrap },
    h("div", { style: s.card },
      h("div", { style: s.titleRow },
        h("span", { style: s.title }, t("title")),
        h("div", { style: { display: "flex", gap: 10, alignItems: "center" } },
          h("span", {
            style: {
              fontSize: 12, fontWeight: 600,
              color: masterOff ? "var(--dsw-alias-state-warn-primary)" : "var(--dsw-alias-state-success-primary)"
            }
          }, masterOff ? t("badgePaused") : (data ? t("badgeLive") : t("badgeLoading"))),
          h("button", { type: "button", style: s.btn, disabled: busy, onClick: () => load() }, t("refresh")))),
      h("div", { style: s.desc }, t("intro")),
      err ? h("div", { style: { margin: "8px 0", fontSize: 12, lineHeight: 1.5 }, role: "alert" },
        h("div", { style: { color: "var(--dsw-alias-state-error-primary)" } }, t(err.kind === "save" ? "errSave" : "errLoad"), " ", err.message),
        h("div", { style: s.hint }, t(err.kind === "save" ? "errSaveHint" : "errHint"))) : null,
      h("div", {
        style: { ...s.hint, color: savedFlash ? "var(--dsw-alias-state-success-primary)" : "var(--dsw-alias-label-secondary)" },
        role: "status",
        "aria-live": "polite"
      }, savedFlash ? t("savedOk") : (data ? t("statusHint") : t("loading"))),
      h("div", { style: { ...s.groupTitle, marginTop: 10 } }, t("groupSwitches")),
      h(ToggleRow, { label: t("optEnabledL"), hint: t("optEnabledH"), checked: settings.enabled !== false, disabled: settingsLocked, onChange: (v) => update({ enabled: v }) }),
      h(ToggleRow, { label: t("optInTurnL"), hint: t("optInTurnH"), checked: settings.inTurnRetry !== false, disabled: dis, onChange: (v) => update({ inTurnRetry: v }) }),
      h(ToggleRow, { label: t("optNonOfficialL"), hint: t("optNonOfficialH"), checked: settings.retryNonOfficial !== false, disabled: dis, onChange: (v) => update({ retryNonOfficial: v }) }),
      h(ToggleRow, { label: t("optOfficialFallbackL"), hint: t("optOfficialFallbackH"), checked: settings.retryAfterOfficialExhausted !== false, disabled: dis, onChange: (v) => update({ retryAfterOfficialExhausted: v }) }),
      h(ToggleRow, { label: t("optAutoFollowupL"), hint: t("optAutoFollowupH"), checked: settings.autoFollowup !== false, disabled: dis, onChange: (v) => update({ autoFollowup: v }) }),
      h(ToggleRow, { label: t("optMaxTokensL"), hint: t("optMaxTokensH"), checked: settings.autoContinueMaxTokens !== false, disabled: dis, onChange: (v) => update({ autoContinueMaxTokens: v }) }),

      h("div", { style: s.groupTitle, marginTop: 14 }, t("groupLimits")),
      h("div", { style: s.row, alignItems: "flex-start" },
        h("div", { style: s.rowText }, h("div", { style: s.label }, t("optMaxInTurnL")), h("div", { style: s.hint }, t("optMaxInTurnH"))),
        h(DraftNumber, { value: settings.maxInTurnRetries ?? 8, min: 0, max: 40, disabled: dis, onCommit: (v) => update({ maxInTurnRetries: v }) })),
      h("div", { style: s.row, alignItems: "flex-start" },
        h("div", { style: s.rowText }, h("div", { style: s.label }, t("optMaxFollowupL")), h("div", { style: s.hint }, t("optMaxFollowupH"))),
        h(DraftNumber, { value: settings.maxFollowupsPerWindow ?? 4, min: 0, max: 30, disabled: dis, onCommit: (v) => update({ maxFollowupsPerWindow: v }) })),

      h("details", { style: s.details },
        h("summary", { style: s.summaryBox }, t("groupBackoff")),
        h("div", { style: s.grid },
          numField("optInitialDelayL", "initialDelayMs", 500, 60000),
          numField("optMaxDelayL", "maxDelayMs", 1000, 300000),
          numField("optRetryAfterCapL", "retryAfterCapMs", 5000, 600000),
          numField("optJitterL", "jitterRatio", 0, 1, true),
          numField("optFollowupMinL", "followupMinDelayMs", 1000, 60000),
          numField("optFollowupMaxL", "followupMaxDelayMs", 1500, 120000)),
        h("div", { style: { marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--dsw-alias-border-l1)" } },
          h("div", { style: s.label }, t("optMessageL")),
          h("div", { style: s.hint }, t("optMessageH")),
          h(DraftText, { value: settings.messageText ?? "", disabled: dis, placeholder: t("messageTextPlaceholder") || "", onCommit: (v) => update({ messageText: v }), labels: { saveText: t("saveText") } })),
      ),

      h("details", { style: s.details },
        h("summary", { style: s.summaryBox }, t("groupAdvanced")),
        h(ToggleRow, { label: t("optIncludeSubagentsL"), hint: t("optIncludeSubagentsH"), checked: settings.includeSubagents === true, disabled: dis, onChange: (v) => update({ includeSubagents: v }) }),
        h(ToggleRow, { label: t("optUnknownInTurnL"), hint: t("optUnknownInTurnH"), checked: settings.retryUnknownErrors === true, disabled: dis, onChange: (v) => update({ retryUnknownErrors: v }) }),
        h(ToggleRow, { label: t("optUnknownFollowupL"), hint: t("optUnknownFollowupH"), checked: settings.followupOnOtherErrors === true, disabled: dis, onChange: (v) => update({ followupOnOtherErrors: v }) }))
    ),

    h("div", { style: s.card },
      h("div", { style: s.titleRow },
        h("span", { style: s.title }, t("groupStats")),
        h("span", { style: s.hint }, t("pendingCount", { n: data?.pendingFollowups ?? 0 }))),
      h("div", { style: s.statGrid },
        h("div", { style: s.stat }, h("div", { style: s.statNum }, stats.inTurnRetries || 0), h("div", { style: s.hint }, t("statInTurn"))),
        h("div", { style: s.stat }, h("div", { style: s.statNum }, stats.inTurnRecovered || 0), h("div", { style: s.hint }, t("statRecovered"))),
        h("div", { style: s.stat }, h("div", { style: s.statNum }, stats.followupsSent || 0), h("div", { style: s.hint }, t("statFollowup")))),
      h("div", { style: { ...s.hint, marginBottom: 10 } }, t("statExtra", {
        official: stats.officialHandled || 0,
        permanent: stats.skippedPermanent || 0,
        skipped: stats.followupsSkipped || 0
      })),
      !(stats.events || []).length
        ? h("div", { style: s.hint }, t("eventsEmpty"))
        : (stats.events || []).slice(0, 20).map((ev, i) => h("div", { key: `${ev.time}-${i}`, style: s.evItem },
            h("span", { style: { opacity: 0.75, marginRight: 8 } }, formatLocalTime(ev.time)),
            h("span", null, formatEventText(ev, t))))
    )
  );

  function numField(labelKey, key, min, max, isFloat) {
    return h("label", { key, style: s.field },
      h("span", { style: { ...s.label, fontSize: 13 } }, t(labelKey)),
      h(DraftNumber, { value: settings[key] ?? min, min, max, isFloat, disabled: dis, onCommit: (v) => update({ [key]: v }) }));
  }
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
}

const inject = ["slots", "locale"];
const index_default = { inject, apply };
module.exports = { apply, inject, default: index_default };
return module.exports; } });

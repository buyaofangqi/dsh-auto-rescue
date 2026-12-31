// dsh-auto-continue 纯恢复逻辑（不依赖任何宿主内部模块，方便单元测试与离线仿真）。
// 设计原则：
// 1. 只挂官方公开扩展点：agent/request-finish（与官方 @deepseek-ai/dsh-llm-retry 同一瀑布）与 session/event。
// 2. 不与官方 llm-retry 重复：轮内处理时始终先 await next()，若官方返回 { kind: 'retry' } 则原样交还官方执行；
//    只有官方不管（code 不在 retryableCodes）或官方放弃（超过 maxRetries，或 Retry-After 超过官方 maxDelayMs）时才补位。
// 3. 用户手动停止（aborted / forked）绝不自动继续；真正的 401 密钥失效、欠费、模型名不存在不盲目重试。

export const OFFICIAL_RETRY_CODES = Object.freeze([
  "EMPTY_RESPONSE",
  "INVALID_TOOL_ARGUMENTS",
  "RATE_LIMIT",
  "SERVER",
  "TIMEOUT",
  "TRANSPORT"
]);

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  inTurnRetry: true,
  maxInTurnRetries: 8,
  retryNonOfficial: true,
  retryAfterOfficialExhausted: true,
  retryUnknownErrors: false,
  autoFollowup: true,
  autoContinueMaxTokens: true,
  followupOnOtherErrors: false,
  maxFollowupsPerWindow: 4,
  initialDelayMs: 5000,
  maxDelayMs: 60000,
  jitterRatio: 0.4,
  retryAfterCapMs: 150000,
  followupMinDelayMs: 5000,
  followupMaxDelayMs: 12000,
  messageText: ""
});

const SETTING_LIMITS = {
  maxInTurnRetries: [0, 40, 8],
  maxFollowupsPerWindow: [1, 30, 4],
  initialDelayMs: [500, 60000, 5000],
  maxDelayMs: [1000, 300000, 60000],
  retryAfterCapMs: [5000, 600000, 150000],
  followupMinDelayMs: [1000, 60000, 5000],
  followupMaxDelayMs: [1500, 120000, 12000]
};

export function sanitizeSettings(raw = {}) {
  const out = { ...DEFAULT_SETTINGS };
  for (const k of ["enabled", "inTurnRetry", "retryNonOfficial", "retryAfterOfficialExhausted", "retryUnknownErrors", "autoFollowup", "autoContinueMaxTokens", "followupOnOtherErrors"]) {
    if (typeof raw[k] === "boolean") out[k] = raw[k];
  }
  for (const [k, [min, max, def]] of Object.entries(SETTING_LIMITS)) {
    const v = Number(raw[k]);
    out[k] = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
    out[k] = Math.round(out[k]);
  }
  out.maxDelayMs = Math.max(out.maxDelayMs, out.initialDelayMs);
  out.followupMaxDelayMs = Math.max(out.followupMaxDelayMs, out.followupMinDelayMs);
  if (typeof raw.messageText === "string" && raw.messageText.length <= 200) out.messageText = raw.messageText;
  return out;
}

function isCloudflareHtml(text) {
  const lower = text.toLowerCase();
  return (
    lower.includes("<!doctype html") ||
    lower.includes("<html") ||
    text.includes("Attention Required!") ||
    text.includes("Sorry, you have been blocked") ||
    text.includes("cf-error-details") ||
    (text.includes("Cloudflare") && lower.includes("ray id"))
  );
}

export function classifyFailure(reason) {
  if (!reason || reason.kind !== "error") return null;
  const f = reason.failure || reason.error || {};
  const code = String(f.code ?? "");
  const status = Number(f.status ?? f.statusCode ?? 0);
  const msg = String(f.message ?? "");
  const rawAfter = Number(f.providerRetryAfterMs ?? 0);
  const retryAfterMs = Number.isFinite(rawAfter) && rawAfter > 0 ? rawAfter : 0;
  const lower = msg.toLowerCase();
  const base = { code, status: status || undefined, message: msg.slice(0, 240), retryAllowed: false, retryAfterMs };

  // 永久性错误：重试或自动续跑都无意义，反而可能死循环或浪费请求。
  if (
    lower.includes("invalid_api_key") ||
    lower.includes("invalid or revoked api key") ||
    lower.includes("missing_api_key") ||
    (code === "AUTH" && status === 401 && !isCloudflareHtml(msg))
  ) {
    return { ...base, category: "auth-permanent", group: "never", retryAllowed: false, followupAllowed: false, label: "API 密钥无效/已撤销（401）" };
  }
  if (code === "ACCOUNT_QUOTA" || code === "QUOTA" || status === 402 || lower.includes("insufficient balance") || lower.includes("insufficient_balance")) {
    return { ...base, category: "quota", group: "never", retryAllowed: false, followupAllowed: false, label: "账户余额不足" };
  }
  if (code === "UNKNOWN_MODEL" || lower.includes("no configured model")) {
    return { ...base, category: "unknown-model", group: "never", retryAllowed: false, followupAllowed: false, label: "供应商未配置该模型名" };
  }

  // Cloudflare 拦截网页（被误判为 AUTH/403）
  if ((code === "AUTH" || status === 403 || msg.startsWith("403") || msg.includes("(403)")) && isCloudflareHtml(msg)) {
    return { ...base, category: "cf-block", group: "nonOfficial", retryAllowed: true, followupAllowed: true, label: "Cloudflare 网关拦截（假密钥错误）" };
  }

  // 适配器未注册（Hub 插件重载、启动初始化、配置热重载瞬间的竞态）
  if (code === "NO_ADAPTER" || lower.includes("no adapter registered for provider")) {
    return { ...base, category: "no-adapter", group: "nonOfficial", retryAllowed: true, followupAllowed: true, label: "模型适配器暂不可用（重载竞态）" };
  }

  // 流式中途断连 / socket 被掐断（undici 常报成 code=UNKNOWN 的 terminated，官方默认不重试 UNKNOWN）
  if (
    /\bterminated\b|und_err_socket|und_err_headers_timeout|und_err_body_timeout|other side closed|socket hang up|premature close|econnreset|epipe/i.test(msg) ||
    (code === "TRANSPORT" && status === 0)
  ) {
    return { ...base, category: "transport-cut", group: "nonOfficial", retryAllowed: true, followupAllowed: true, label: "流式连接中断 / Socket 断开" };
  }

  // 官方 llm-retry 默认负责的 code（只有官方 next() 未返回 retry 时我们才会看到）
  if (
    OFFICIAL_RETRY_CODES.includes(code) ||
    (status >= 500 && status <= 599) ||
    status === 429 ||
    retryAfterMs > 0 ||
    /connect timeout|request timed out|und_err_connect_timeout|econnrefused|enotfound|eai_again/i.test(msg)
  ) {
    return { ...base, category: "official-retryable", group: "officialFallback", retryAllowed: true, followupAllowed: true, label: "上游 5xx / 限流 / 连接超时（官方未重试或已放弃）" };
  }

  return { ...base, category: "other-error", group: "unknown", retryAllowed: false, followupAllowed: false, label: (msg || code || "未知错误").slice(0, 80) };
}

export function computeDelayMs(cls, retry, cfg, rand = Math.random) {
  const jitter = (base, ratio = cfg.jitterRatio) => Math.max(500, Math.round(base * (1 - ratio + 2 * ratio * rand())));
  if (cls?.retryAfterMs > 0) {
    const capped = Math.min(cls.retryAfterMs, cfg.retryAfterCapMs);
    // 尊重服务端冷却时间（上限可配），加 ±8% 抖动避免多会话同时重打
    return Math.max(2000, Math.round(capped * (0.92 + 0.16 * rand())));
  }
  const exponential = Math.min(cfg.initialDelayMs * 2 ** Math.min(Math.max(0, retry - 1), 12), cfg.maxDelayMs);
  let delay = jitter(exponential);
  if (cls?.category === "no-adapter") delay = Math.min(delay, 12000);
  return delay;
}

function sessionIdOf(session) {
  return String(session?.id ?? session?.header?.id ?? "");
}

function makeMessage(text) {
  const trimmed = String(text ?? "").trim();
  return Object.freeze({
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    role: "user",
    content: trimmed ? [{ type: "text", text: trimmed }] : [],
    source: Object.freeze({ kind: "user" })
  });
}

export class AutoContinueController {
  #options;
  #lifetime = new AbortController();
  #inTurnAttempts = new Map();      // `${sessionId}:${turn}:${step}` -> { count, retryId, lastAt }
  #pendingFollowups = new Map();    // sessionId -> timer handle
  #followupHistory = new Map();     // sessionId -> timestamp[]
  #disposed = false;

  stats = {
    inTurnRetries: 0,
    inTurnRecovered: 0,
    officialHandled: 0,
    skippedPermanent: 0,
    followupsSent: 0,
    events: []
  };

  constructor(options = {}) {
    this.#options = options;
  }

  #settings() {
    const raw = typeof this.#options.getSettings === "function" ? this.#options.getSettings() : (this.#options.settings || {});
    return sanitizeSettings(raw);
  }

  #now() { return (this.#options.now ?? Date.now)(); }
  #rand() { return (this.#options.rand ?? Math.random)(); }
  #setTimer(fn, ms) { return (this.#options.setTimeout ?? setTimeout)(fn, ms); }
  #clearTimer(h) { (this.#options.clearTimeout ?? clearTimeout)(h); }

  #log(level, msg) {
    try { this.#options.log?.(level, `dsh-auto-continue: ${msg}`); } catch {}
  }

  #record(kind, detail, extra = {}) {
    this.stats.events.unshift({ time: new Date(this.#now()).toISOString(), kind, detail, ...extra });
    if (this.stats.events.length > 50) this.stats.events.length = 50;
  }

  getStatus() {
    return { settings: this.#settings(), stats: { ...this.stats, events: this.stats.events.slice(0, 50) } };
  }

  cancelAllPending(reason = "配置变更") {
    for (const [sid] of this.#pendingFollowups) this.#cancelFollowup(sid, reason);
  }

  #cancelFollowup(sessionId, reasonText) {
    const h = this.#pendingFollowups.get(sessionId);
    if (h !== undefined) {
      this.#clearTimer(h);
      this.#pendingFollowups.delete(sessionId);
      if (reasonText) this.#log("info", `取消会话 ${sessionId} 待发送的自动续跑（${reasonText}）`);
    }
  }

  #appendSessionEvent(sessionObj, type, data) {
    if (!sessionObj || typeof sessionObj.append !== "function") return;
    try { sessionObj.append(type, data); } catch (e) { this.#log("warn", `session.append(${type}) 跳过：${e?.message ?? e}`); }
  }

  async #sleepCancellable(ms, outerSignal) {
    if (this.#disposed || this.#lifetime.signal.aborted || outerSignal?.aborted) return false;
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        this.#clearTimer(timer);
        outerSignal?.removeEventListener?.("abort", onAbort);
        this.#lifetime.signal.removeEventListener("abort", onAbort);
        resolve(ok);
      };
      const onAbort = () => finish(false);
      const timer = this.#setTimer(() => finish(true), ms);
      outerSignal?.addEventListener?.("abort", onAbort, { once: true });
      this.#lifetime.signal.addEventListener("abort", onAbort, { once: true });
      if (outerSignal?.aborted || this.#lifetime.signal.aborted) finish(false);
    });
  }

  // 官方 agent/request-finish 瀑布钩子：先让官方 llm-retry 决策，未接管时才轮到我们。
  async handle(payload, next) {
    if (this.#disposed) return next();
    const cfg = this.#settings();
    const reason = payload?.reason;

    // 任何情况下都先调用下游（官方 llm-retry 就在下游链中）。
    const downstream = await next();

    if (downstream && downstream.kind === "retry") {
      this.stats.officialHandled += 1;
      return downstream; // 官方接管，绝不重复重试
    }
    if (downstream === undefined || this.#disposed) return downstream;

    const sessionObj = payload?.agent?.session ?? payload?.session;
    const sessionId = sessionIdOf(sessionObj) || String(payload?.agent?.id ?? "unknown");
    const turn = payload?.turn;
    const step = payload?.step;
    const attemptKey = `${sessionId}:${turn}:${step}`;

    // 用户停止（aborted）或轮次正常结束：清掉当前步的轮内计数。
    if (reason?.kind !== "error") {
      if (reason?.kind === "aborted" || reason?.kind === "forked") {
        for (const k of [...this.#inTurnAttempts.keys()]) if (k.startsWith(`${sessionId}:${turn}:`)) this.#inTurnAttempts.delete(k);
        return downstream;
      }
      const prev = this.#inTurnAttempts.get(attemptKey);
      if (prev && prev.count > 0) {
        this.#inTurnAttempts.delete(attemptKey);
        this.stats.inTurnRecovered += 1;
        this.#record("in-turn-recovered", `第 ${prev.count} 次补位重试后已恢复生成（第 ${turn} 轮第 ${step} 步）`, { sessionId, turn, step });
      }
      return downstream;
    }

    if (!cfg.enabled || payload?.signal?.aborted) return downstream;

    const cls = classifyFailure(reason);
    if (!cls || !cls.retryAllowed) {
      if (cls && cls.group === "never") {
        this.stats.skippedPermanent += 1;
        this.#record("skip-permanent", `跳过不可自动恢复的错误：${cls.label}`, { sessionId, category: cls.category });
      }
      return downstream;
    }

    const enabledByGroup =
      (cls.group === "nonOfficial" && cfg.retryNonOfficial) ||
      (cls.group === "officialFallback" && cfg.retryAfterOfficialExhausted) ||
      (cls.group === "unknown" && cfg.retryUnknownErrors);
    if (!enabledByGroup) return downstream;

    const maxRetries = Math.max(0, Number(cfg.maxInTurnRetries) || 0);
    if (maxRetries === 0 || !cfg.inTurnRetry) return downstream;

    let entry = this.#inTurnAttempts.get(attemptKey);
    if (!entry || this.#now() - entry.lastAt > 20 * 60 * 1000) entry = { count: 0, retryId: `ac-${Math.random().toString(36).slice(2, 12)}`, lastAt: 0 };
    if (entry.count >= maxRetries) return downstream; // 交给 turn/end 触发兜底续跑（若开启）

    const retry = entry.count + 1;
    const delayMs = computeDelayMs(cls, retry, cfg, () => this.#rand());
    const policyKey = JSON.stringify(["dsh-auto-continue", cfg.maxInTurnRetries, Math.round(delayMs)]);
    this.#inTurnAttempts.set(attemptKey, { count: retry, retryId: entry.retryId, lastAt: this.#now() });
    this.stats.inTurnRetries += 1;
    this.#record("in-turn-retry", `${cls.label} → 轮内补位第 ${retry}/${maxRetries} 次（等待 ${(delayMs / 1000).toFixed(1)}s）`, { sessionId, turn, step, category: cls.category, retry, delayMs });
    this.#log("info", `轮内补位重试 ${sessionId} turn=${turn} step=${step} 类别=${cls.category} 第${retry}/${maxRetries}次 delay=${delayMs}ms`);

    this.#appendSessionEvent(sessionObj, "llm/retry", {
      retryId: entry.retryId, turn, step,
      provider: String(payload?.config?.provider ?? "unknown"),
      mode: "normal", policyKey, retry, maxRetries, delayMs,
      failure: reason.failure ?? reason.error
    });

    const slept = await this.#sleepCancellable(delayMs, payload?.signal);
    if (!slept || this.#disposed || payload?.signal?.aborted) return downstream;

    this.#appendSessionEvent(sessionObj, "llm/retry-started", { retryId: entry.retryId, turn, step, retry });
    return { kind: "retry" };
  }

  // 官方 session/event 钩子：整轮真正结束后才做兜底续跑（以及 max-tokens 截断续写）。
  onSessionEvent(session, event) {
    if (this.#disposed || !event) return;
    const sid = sessionIdOf(session);
    if (!sid) return;
    const cfg = this.#settings();

    if (event.type === "turn/start" || event.type === "user/message") {
      this.#cancelFollowup(sid, event.type === "user/message" ? "已有新用户消息" : "新一轮已开始");
      return;
    }

    if (event.type !== "turn/end") return;
    const reason = event.data?.reason;
    const kind = reason?.kind;

    if (kind === "aborted" || kind === "forked" || kind === "completed") {
      this.#cancelFollowup(sid, kind === "aborted" ? "用户手动停止" : "轮次已结束");
      for (const k of [...this.#inTurnAttempts.keys()]) if (k.startsWith(`${sid}:`)) this.#inTurnAttempts.delete(k);
      return;
    }

    this.#cancelFollowup(sid); // 同一会话只保留一个待执行的自动续跑
    if (!cfg.enabled || !cfg.autoFollowup) return;

    let detailText = "";
    if (kind === "max-tokens") {
      if (!cfg.autoContinueMaxTokens) return;
      detailText = "输出达到单次 max-tokens 上限被截断";
    } else if (kind === "error") {
      const cls = classifyFailure(reason);
      if (!cls) return;
      if (cls.category === "other-error") {
        if (!cfg.followupOnOtherErrors) return;
      } else if (!cls.followupAllowed) {
        return; // 401 密钥失效、欠费、未知模型等绝不盲目续跑
      }
      detailText = cls.label;
    } else {
      return;
    }

    this.#scheduleFollowup(sid, detailText, cfg, kind === "max-tokens");
  }

  onAgentRunning(agent) {
    const sid = sessionIdOf(agent?.session) || String(agent?.id ?? "");
    if (sid) this.#cancelFollowup(sid, "会话已在运行中");
  }

  #scheduleFollowup(sessionId, whyText, cfg, isMaxTokens) {
    const hist = (this.#followupHistory.get(sessionId) ?? []).filter((t) => this.#now() - t < 15 * 60 * 1000);
    this.#followupHistory.set(sessionId, hist);
    if (hist.length >= cfg.maxFollowupsPerWindow) {
      this.#log("warn", `会话 ${sessionId} 在 15 分钟内已达自动续跑上限 ${cfg.maxFollowupsPerWindow} 次，停止兜底防止死循环`);
      this.#record("followup-skipped", `已达到防循环上限（15 分钟内最多 ${cfg.maxFollowupsPerWindow} 次），停止自动续跑`, { sessionId });
      return;
    }

    const minD = isMaxTokens ? Math.min(cfg.followupMinDelayMs, 3000) : cfg.followupMinDelayMs;
    const maxD = isMaxTokens ? Math.min(Math.max(minD, 6000), cfg.followupMaxDelayMs) : cfg.followupMaxDelayMs;
    const delayMs = Math.round(minD + this.#rand() * Math.max(0, maxD - minD));
    this.#record("followup-scheduled", `${whyText}：已排入 ${(delayMs / 1000).toFixed(1)} 秒后自动续跑`, { sessionId, delayMs });
    this.#log("info", `安排自动续跑 ${sessionId}（${whyText}），${delayMs}ms 后发送`);

    const timer = this.#setTimer(() => {
      this.#pendingFollowups.delete(sessionId);
      const liveCfg = this.#settings();
      if (this.#disposed || !liveCfg.enabled || !liveCfg.autoFollowup) return;
      const histNow = (this.#followupHistory.get(sessionId) ?? []).filter((t) => this.#now() - t < 15 * 60 * 1000);
      if (histNow.length >= liveCfg.maxFollowupsPerWindow) return;

      const agent = this.#resolveAgent(sessionId);
      if (!agent || typeof agent.followup !== "function") {
        this.#log("warn", `自动续跑跳过：会话 ${sessionId} 没有可用的活动 agent（可能已被用户关闭/卸载）`);
        this.#record("followup-skipped", "未找到活动会话句柄，取消本次自动续跑", { sessionId });
        return;
      }
      // 官方 agent.status 仅返回 'idle' 或 'running'（maintenance 也算非 idle），非 idle 说明已经有活干
      if (agent.status !== "idle") {
        this.#log("info", `自动续跑跳过：会话 ${sessionId} 当前状态为 ${agent.status}，无需重复发送`);
        this.#record("followup-skipped", "会话已在运行中，跳过重复续跑", { sessionId });
        return;
      }

      histNow.push(this.#now());
      this.#followupHistory.set(sessionId, histNow);
      this.stats.followupsSent += 1;
      const modeLabel = liveCfg.messageText.trim() ? `文本「${liveCfg.messageText.trim()}」` : "官方空内容断点续跑格式（content: []）";
      this.#record("followup-sent", `已自动续跑会话（${modeLabel}）`, { sessionId });
      this.#log("info", `向会话 ${sessionId} 发送自动续跑（${modeLabel}）`);
      try {
        const r = agent.followup(makeMessage(liveCfg.messageText));
        if (r && typeof r.catch === "function") r.catch((err) => this.#log("warn", `followup 异步异常：${err?.message ?? err}`));
      } catch (err) {
        this.#log("warn", `followup 调用失败：${err?.message ?? err}`);
      }
    }, delayMs);
    this.#pendingFollowups.set(sessionId, timer);
  }

  #resolveAgent(sessionId) {
    if (typeof this.#options.findAgent === "function") {
      try {
        const found = this.#options.findAgent(sessionId);
        if (found) return found;
      } catch {}
    }
    return null;
  }

  dispose() {
    this.#disposed = true;
    this.#lifetime.abort();
    for (const h of this.#pendingFollowups.values()) this.#clearTimer(h);
    this.#pendingFollowups.clear();
    this.#inTurnAttempts.clear();
  }
}

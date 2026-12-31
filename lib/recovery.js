// Pure recovery policy and state machine for dsh-auto-continue.
// Uses only Node built-ins and public DSH contracts so it can be unit-tested offline.
//
// Official contracts verified against DeepSeek Harness 0.4.0-rc.2:
// - `agent/request-finish` is a waterfall returning RequestFinishAction =
//   `{ kind: 'retry'; beforeResend?: () => Promise<void> } | undefined`.
//   Official @deepseek-ai/dsh-llm-retry calls `next()` and returns its result (`undefined`
//   when it declines). The base waterfall handler in agent-loop also resolves `undefined`.
//   Therefore `undefined` from `next()` means "downstream declined", NOT "stop".
// - Official llm-retry records `llm/retry` durably BEFORE sleeping, then `llm/retry-started`
//   after the wait completes and right before returning `{ kind: 'retry' }`.
// - Post-turn continuation calls `agent.followup(UserMessage)`. Official session-controller
//   wraps admission in `agent.runMaintenance(...)`, checks `agent.inbox` for pending work,
//   and builds empty continuation messages with `{ kind: 'retry', rpcId }` (`content: []`),
//   and non-empty prompts with `{ kind: 'user', rpcId }`.

import { randomUUID } from "node:crypto";

export const PLUGIN_VERSION = "2.1.0"; // synced with package.json by tests

export const OFFICIAL_RETRY_CODES = Object.freeze([
  "EMPTY_RESPONSE",
  "INVALID_TOOL_ARGUMENTS",
  "RATE_LIMIT",
  "SERVER",
  "TIMEOUT",
  "TRANSPORT"
]);

const DEFAULT_JITTER_RATIO = 0.4;
const WINDOW_MS = 15 * 60 * 1000;
const ATTEMPT_TTL_MS = 20 * 60 * 1000;
const MAX_EVENTS = 50;
const MAX_TRACKED_SESSIONS = 500;
const MAX_IN_TURN_KEYS = 2000;
const MAX_MESSAGE_TEXT = 200;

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
  includeSubagents: false,
  maxFollowupsPerWindow: 4,
  initialDelayMs: 5000,
  maxDelayMs: 60000,
  jitterRatio: DEFAULT_JITTER_RATIO,
  retryAfterCapMs: 150000,
  followupMinDelayMs: 5000,
  followupMaxDelayMs: 12000,
  messageText: ""
});

/**
 * Named presets derived purely by matching DEFAULT_SETTINGS keys: applying a preset simply
 * writes these explicit field values into the profile config (never a hidden "mode" override).
 * Any later single-field tweak naturally shows preset = "custom" via detectPreset().
 */
export const PRESETS = Object.freeze({
  balanced: Object.freeze({
    enabled: true,
    inTurnRetry: true,
    maxInTurnRetries: 8,
    retryNonOfficial: true,
    retryAfterOfficialExhausted: true,
    retryUnknownErrors: false,
    autoFollowup: true,
    autoContinueMaxTokens: true,
    followupOnOtherErrors: false,
    includeSubagents: false,
    maxFollowupsPerWindow: 4,
    initialDelayMs: 5000,
    maxDelayMs: 60000,
    jitterRatio: 0.4,
    retryAfterCapMs: 150000,
    followupMinDelayMs: 5000,
    followupMaxDelayMs: 12000
  }),
  conservative: Object.freeze({
    enabled: true,
    inTurnRetry: true,
    maxInTurnRetries: 4,
    retryNonOfficial: true,
    retryAfterOfficialExhausted: true,
    retryUnknownErrors: false,
    autoFollowup: false,
    autoContinueMaxTokens: false,
    followupOnOtherErrors: false,
    includeSubagents: false,
    maxFollowupsPerWindow: 2,
    initialDelayMs: 8000,
    maxDelayMs: 90000,
    jitterRatio: 0.3,
    retryAfterCapMs: 180000,
    followupMinDelayMs: 10000,
    followupMaxDelayMs: 20000
  }),
  persistent: Object.freeze({
    enabled: true,
    inTurnRetry: true,
    maxInTurnRetries: 16,
    retryNonOfficial: true,
    retryAfterOfficialExhausted: true,
    retryUnknownErrors: false,
    autoFollowup: true,
    autoContinueMaxTokens: true,
    followupOnOtherErrors: false,
    includeSubagents: false,
    maxFollowupsPerWindow: 8,
    initialDelayMs: 4000,
    maxDelayMs: 90000,
    jitterRatio: 0.4,
    retryAfterCapMs: 180000,
    followupMinDelayMs: 6000,
    followupMaxDelayMs: 15000
  })
});

export function presetPatch(name) {
  if (!Object.hasOwn(PRESETS, name)) {
    return { ok: false, error: `Unknown preset: ${String(name)}` };
  }
  const merged = sanitizeSettings({ ...DEFAULT_SETTINGS, ...PRESETS[name] });
  const value = {};
  for (const k of Object.keys(PRESETS[name])) value[k] = merged[k];
  return { ok: true, value };
}

export function detectPreset(settings) {
  const cfg = sanitizeSettings(settings);
  for (const [name, p] of Object.entries(PRESETS)) {
    let match = true;
    for (const k of Object.keys(p)) {
      if (cfg[k] !== p[k]) { match = false; break; }
    }
    if (match) return name;
  }
  return "custom";
}

const BOOLEAN_KEYS = [
  "enabled",
  "inTurnRetry",
  "retryNonOfficial",
  "retryAfterOfficialExhausted",
  "retryUnknownErrors",
  "autoFollowup",
  "autoContinueMaxTokens",
  "followupOnOtherErrors",
  "includeSubagents"
];

// [min, max, default, integer?]
const NUMBER_LIMITS = {
  maxInTurnRetries: [0, 40, 8, true],
  maxFollowupsPerWindow: [0, 30, 4, true],
  initialDelayMs: [500, 60000, 5000, true],
  maxDelayMs: [1000, 300000, 60000, true],
  jitterRatio: [0, 1, DEFAULT_JITTER_RATIO, false],
  retryAfterCapMs: [5000, 600000, 150000, true],
  followupMinDelayMs: [1000, 60000, 5000, true],
  followupMaxDelayMs: [1500, 120000, 12000, true]
};

export const SETTINGS_BOUNDS = Object.freeze(
  Object.fromEntries(
    Object.entries(NUMBER_LIMITS).map(([k, [min, max, def]]) => [k, Object.freeze({ min, max, default: def })])
  )
);

export function sanitizeSettings(raw = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const out = { ...DEFAULT_SETTINGS };
  for (const k of BOOLEAN_KEYS) {
    if (typeof src[k] === "boolean") out[k] = src[k];
  }
  for (const [k, [min, max, def, isInt]] of Object.entries(NUMBER_LIMITS)) {
    const v = src[k];
    // Strict typeof check: Number(null) would otherwise coerce cleared config fields into 0.
    if (typeof v === "number" && Number.isFinite(v)) {
      const clamped = Math.min(max, Math.max(min, v));
      out[k] = isInt ? Math.round(clamped) : clamped;
    } else {
      out[k] = def;
    }
  }
  out.maxDelayMs = Math.max(out.maxDelayMs, out.initialDelayMs);
  out.followupMaxDelayMs = Math.max(out.followupMaxDelayMs, out.followupMinDelayMs);
  if (typeof src.messageText === "string") out.messageText = src.messageText.slice(0, MAX_MESSAGE_TEXT);
  return out;
}

export function validateSettingsPatch(patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return { ok: false, error: "Settings patch must be a JSON object." };
  }
  for (const k of Object.keys(patch)) {
    if (!Object.hasOwn(DEFAULT_SETTINGS, k)) {
      // Allow the explicit preset selector key in API patches (translated by host apply()).
      if (k === "preset" && typeof patch.preset === "string" && Object.hasOwn(PRESETS, patch.preset)) continue;
      return { ok: false, error: `Unknown setting key: ${k}` };
    }
    const v = patch[k];
    const expected = typeof DEFAULT_SETTINGS[k];
    if (typeof v !== expected) {
      return { ok: false, error: `Setting "${k}" must be a ${expected}.` };
    }
    if (typeof v === "number" && !Number.isFinite(v)) {
      return { ok: false, error: `Setting "${k}" must be a finite number.` };
    }
    if (k === "messageText" && v.length > MAX_MESSAGE_TEXT) {
      return { ok: false, error: `Setting "messageText" must be at most ${MAX_MESSAGE_TEXT} characters.` };
    }
  }
  return { ok: true, value: patch };
}

export function inTurnGroupEnabled(cls, cfg) {
  if (!cls) return false;
  if (cls.group === "nonOfficial") return Boolean(cfg.retryNonOfficial);
  if (cls.group === "officialFallback") return Boolean(cfg.retryAfterOfficialExhausted);
  if (cls.group === "unknown") return Boolean(cfg.retryUnknownErrors);
  return false; // "never" and anything unrecognized are never retried in-turn.
}

export function followupGroupEnabled(cls, cfg) {
  if (!cls) return false;
  if (cls.group === "nonOfficial" || cls.group === "officialFallback") return true;
  if (cls.group === "unknown") return Boolean(cfg.followupOnOtherErrors);
  return false;
}

export function isCloudflareHtml(text) {
  const lower = String(text ?? "").slice(0, 16000).toLowerCase();
  return (
    lower.includes("<!doctype html") ||
    lower.includes("<html") ||
    lower.includes("cf-error-details") ||
    lower.includes("<center>nginx</center>") ||
    lower.includes("attention required!") ||
    lower.includes("sorry, you have been blocked") ||
    lower.includes("worker threw exception") ||
    (lower.includes("cloudflare") && lower.includes("ray id"))
  );
}

const SOCKET_CUT_RE = /\bterminated\b|und_err_socket|und_err_headers_timeout|und_err_body_timeout|other side closed|socket hang up|premature close|econnreset|epipe|etimedout|econnrefused|enotfound|eai_again|stream ended without finish_reason|fetch failed|connection reset/i;

export function classifyFailure(reason) {
  if (!reason || reason.kind !== "error") return null;
  const f = reason.failure && typeof reason.failure === "object"
    ? reason.failure
    : reason.error && typeof reason.error === "object"
      ? reason.error
      : {};

  const code = String(f.code ?? "");
  const ucode = code.toUpperCase();
  const rawStatus = Number(f.status ?? f.statusCode ?? 0);
  const status = Number.isFinite(rawStatus) && rawStatus > 0 ? rawStatus : 0;
  const msgFull = String(f.message ?? "");
  const msg = msgFull.slice(0, 240);
  const rawAfter = Number(f.providerRetryAfterMs ?? 0);
  const retryAfterMs = Number.isFinite(rawAfter) && rawAfter > 0 ? rawAfter : 0;

  const make = (category, group, label) => ({
    code,
    status: status || undefined,
    message: msg,
    retryAfterMs,
    category,
    group,
    label,
    retryAllowed: group === "nonOfficial" || group === "officialFallback",
    followupAllowed: group === "nonOfficial" || group === "officialFallback"
  });

  // 1. Cloudflare HTML error/interception pages are gateway responses, never key failures
  //    unless they are real JSON 401s (which do not contain HTML markers).
  if (isCloudflareHtml(msgFull)) {
    if (status >= 500 || ucode === "SERVER") {
      return make("server", "officialFallback", status ? `Gateway HTTP ${status} HTML error` : "Gateway HTML server error");
    }
    return make("cf-block", "nonOfficial", status === 403 ? "Gateway WAF block page (403 HTML, not a dead key)" : "Gateway HTML block page (non-JSON error)");
  }

  // 2. Deterministic, non-recoverable failures: never retried or auto-followed up, even by advanced switches.
  if (
    status === 401 ||
    ucode === "INVALID_API_KEY" ||
    ucode === "UNAUTHORIZED" ||
    ucode === "ACCOUNT_SIGN_IN_REQUIRED" ||
    (ucode === "AUTH" && status === 401) ||
    msgFull.includes("invalid_api_key") ||
    /invalid or revoked api key|missing_api_key|incorrect api key/i.test(msgFull)
  ) {
    return make("auth-permanent", "never", "API key invalid, missing, or revoked (401)");
  }
  if (
    status === 402 ||
    ucode === "ACCOUNT_QUOTA" ||
    ucode === "INSUFFICIENT_QUOTA" ||
    ucode === "BILLING" ||
    (ucode === "QUOTA" && status !== 429 && retryAfterMs === 0) ||
    /insufficient balance|insufficient_balance/i.test(msgFull)
  ) {
    return make("quota", "never", "Account balance / billing quota exhausted");
  }
  if (
    ucode === "UNKNOWN_MODEL" ||
    ucode === "MODEL_NOT_FOUND" ||
    /no configured model|model_not_found|model not found/i.test(msgFull) ||
    (/model/i.test(msgFull) && /does not exist/i.test(msgFull))
  ) {
    return make("unknown-model", "never", "Model name is not configured or does not exist");
  }
  if (
    ucode === "CONTEXT_LENGTH" ||
    ucode === "CONTEXT_LENGTH_EXCEEDED" ||
    /context_length_exceeded|maximum context length|context length exceeded/i.test(msgFull) ||
    (/context/i.test(msgFull) && /too many tokens/i.test(msgFull))
  ) {
    return make("context-overflow", "never", "Context window exceeded (needs compaction)");
  }
  if (ucode === "ABORTED" || ucode === "CANCELLED" || ucode === "CANCELED") {
    return make("cancelled", "never", "Request cancelled");
  }
  if (status === 403 || ucode === "FORBIDDEN" || ucode === "PERMISSION_DENIED") {
    return make("permission-denied", "never", "Access forbidden (HTTP 403 / permission denied)");
  }
  if (status >= 400 && status < 500 && status !== 408 && status !== 409 && status !== 425 && status !== 429) {
    return make("client-error", "never", `HTTP ${status} request rejected (deterministic client error)`);
  }

  // 3. Adapter reload race: official default policy does not retry NO_ADAPTER.
  if (ucode === "NO_ADAPTER" || /no adapter registered|no adapter for provider/i.test(msgFull)) {
    return make("no-adapter", "nonOfficial", "Model adapter temporarily unregistered (reload race)");
  }

  // 4. Transport/socket cuts reported under non-official codes such as UNKNOWN or STREAM_CLOSED.
  //    Official default codes (TRANSPORT, TIMEOUT, SERVER, RATE_LIMIT, ...) stay in officialFallback
  //    so each group toggle controls exactly the failures official itself would retry.
  if (!OFFICIAL_RETRY_CODES.includes(ucode) && (ucode === "STREAM_CLOSED" || SOCKET_CUT_RE.test(msgFull))) {
    return make("transport-cut", "nonOfficial", "Stream cut / socket disconnected (unretried code)");
  }

  // 5. Codes/conditions covered by official retry defaults; we only run when official declines.
  if (
    OFFICIAL_RETRY_CODES.includes(ucode) ||
    (status >= 500 && status <= 599) ||
    status === 429 ||
    status === 408 ||
    status === 425 ||
    retryAfterMs > 0
  ) {
    if (ucode === "RATE_LIMIT" || status === 429) return make("rate-limit", "officialFallback", "Rate limit (HTTP 429 / RATE_LIMIT)");
    if (ucode === "TIMEOUT" || status === 408) return make("timeout", "officialFallback", "Request / connection timeout (TIMEOUT)");
    if (ucode === "TRANSPORT") return make("transport", "officialFallback", "Transport connection error (TRANSPORT)");
    if (ucode === "SERVER" || (status >= 500 && status <= 599)) {
      return make("server", "officialFallback", status ? `Upstream HTTP ${status} server error` : "Upstream server error (SERVER)");
    }
    return make("official-retryable", "officialFallback", `Official retryable failure (${ucode || status || "retryable"})`);
  }

  return make("other-error", "unknown", (msgFull.split(/\r?\n/)[0] || code || "Unclassified error").slice(0, 100));
}

export function computeDelayMs(cls, retry, cfg, rand = Math.random) {
  const sample = () => {
    const r = Number(rand());
    return Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0.5;
  };
  const ratio = Number.isFinite(cfg.jitterRatio) ? cfg.jitterRatio : DEFAULT_JITTER_RATIO;

  if (cls?.retryAfterMs > 0) {
    const capped = Math.min(cls.retryAfterMs, cfg.retryAfterCapMs);
    // Never retry earlier than the honored Retry-After value; only add positive jitter
    // (or cap downward when the user explicitly lowered retryAfterCapMs).
    return Math.max(200, Math.round(capped * (1 + 0.08 * sample())));
  }

  const safeRetry = Number.isFinite(retry) ? Math.max(1, Math.floor(retry)) : 1;
  const exponential = Math.min(cfg.initialDelayMs * 2 ** Math.min(safeRetry - 1, 12), cfg.maxDelayMs);
  const jittered = exponential * (1 - ratio + 2 * ratio * sample());
  let delay = Math.min(cfg.maxDelayMs, Math.max(200, Math.round(jittered)));
  if (cls?.category === "no-adapter") delay = Math.min(delay, 12000);
  return delay;
}

export function sessionIdOf(session) {
  return String(session?.id ?? session?.header?.id ?? "");
}

export function isAuxiliarySession(session) {
  const h = session?.header;
  if (!h || typeof h !== "object") return false;
  if (h.origin === "subagent" || h.origin === "side") return true;
  return typeof h.delegationDepth === "number" && h.delegationDepth > 0;
}

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

/**
 * Build a frozen UserMessage matching official session-controller conventions.
 * Empty text => `content: []` + `source: { kind: 'retry', rpcId }` (official failed-turn continuation).
 * Non-empty text => text block + `source: { kind: 'user', rpcId }`.
 */
export function makeContinuationMessage(text, idGen = randomUUID) {
  const trimmed = String(text ?? "").trim();
  const id = String(idGen());
  const rpcId = String(idGen());
  if (trimmed.length > 0) {
    return deepFreeze({
      id,
      role: "user",
      content: [{ type: "text", text: trimmed }],
      source: { kind: "user", rpcId }
    });
  }
  return deepFreeze({
    id,
    role: "user",
    content: [],
    source: { kind: "retry", rpcId }
  });
}

const MAX_TOKENS_DEFAULT_PROMPT = "Continue from where you left off.";

export class AutoContinueController {
  #options;
  #lifetime = new AbortController();
  #inTurnAttempts = new Map(); // `${sessionId}:${turn}:${step}` -> { count, retryId, lastAt }
  #pendingFollowups = new Map(); // sessionId -> { timer, epoch, kind }
  #followupHistory = new Map(); // sessionId -> timestamp[]
  #epochs = new Map(); // sessionId -> monotonically increasing revision on external inbox/session activity
  #recentSessions = new Map(); // sessionId -> { lastActionAt, lastAction, lastCategory }
  #disposed = false;
  #loadedAtMs = null;

  stats = {
    inTurnRetries: 0,
    inTurnRecovered: 0,
    inTurnCancelled: 0,
    officialHandled: 0,
    skippedPermanent: 0,
    followupsSent: 0,
    followupsSkipped: 0,
    followupsRateLimited: 0,
    events: []
  };

  constructor(options = {}) {
    this.#options = options || {};
    this.#loadedAtMs = (this.#options.now ?? Date.now)();
  }

  #settings() {
    const raw = typeof this.#options.getSettings === "function"
      ? this.#options.getSettings()
      : (this.#options.settings || {});
    return sanitizeSettings(raw);
  }

  #now() {
    return (this.#options.now ?? Date.now)();
  }

  #rand() {
    return (this.#options.rand ?? Math.random)();
  }

  #id() {
    return typeof this.#options.randomId === "function" ? String(this.#options.randomId()) : randomUUID();
  }

  #setTimer(fn, ms) {
    return (this.#options.setTimeout ?? setTimeout)(fn, ms);
  }

  #clearTimer(h) {
    (this.#options.clearTimeout ?? clearTimeout)(h);
  }

  #log(level, msg) {
    try {
      this.#options.log?.(level, `dsh-auto-continue: ${msg}`);
    } catch {
      // Logging must never break recovery.
    }
  }

  #record(kind, detail, extra = {}) {
    const nowMs = this.#now();
    if (extra.sessionId) this.#touchSession(extra.sessionId, kind, extra.category, nowMs);
    this.stats.events.unshift({ time: new Date(nowMs).toISOString(), kind, detail, ...extra });
    if (this.stats.events.length > MAX_EVENTS) this.stats.events.length = MAX_EVENTS;
  }

  #touchSession(sessionId, lastAction, category, nowMs = this.#now()) {
    if (!sessionId || sessionId === "unknown") return;
    if (!this.#recentSessions.has(sessionId) && this.#recentSessions.size >= MAX_TRACKED_SESSIONS) {
      // Drop the oldest-updated entry so active sessions stay fresh in bounded memory.
      let oldestKey = null, oldestAt = Infinity;
      for (const [k, v] of this.#recentSessions) {
        if (v.lastActionAt < oldestAt) { oldestAt = v.lastActionAt; oldestKey = k; }
      }
      if (oldestKey !== null) this.#recentSessions.delete(oldestKey);
    }
    this.#recentSessions.set(sessionId, { lastActionAt: nowMs, lastAction, lastCategory: category || null });
  }

  getStatus() {
    const nowMs = this.#now();
    const cutoff = nowMs - 30 * 60 * 1000;
    const activeSessions = [];
    for (const [sid, info] of this.#recentSessions) {
      if (info.lastActionAt < cutoff) continue;
      const hist = (this.#followupHistory.get(sid) ?? []).filter((t) => nowMs - t < WINDOW_MS);
      activeSessions.push({
        sessionId: sid,
        lastAction: info.lastAction,
        lastCategory: info.lastCategory,
        lastActionAt: new Date(info.lastActionAt).toISOString(),
        followupsInWindow: hist.length,
        pending: this.#pendingFollowups.has(sid)
      });
    }
    activeSessions.sort((a, b) => Date.parse(b.lastActionAt) - Date.parse(a.lastActionAt));
    return {
      version: PLUGIN_VERSION,
      disposed: this.#disposed,
      loadedAt: new Date(this.#loadedAtMs).toISOString(),
      preset: detectPreset(this.#settings()),
      settings: this.#settings(),
      pendingByKind: {
        error: [...this.#pendingFollowups.values()].filter((p) => p.kind === "error").length,
        "max-tokens": [...this.#pendingFollowups.values()].filter((p) => p.kind === "max-tokens").length
      },
      pendingFollowups: this.#pendingFollowups.size,
      activeSessions: activeSessions.slice(0, 20),
      stats: { ...this.stats, events: this.stats.events.slice(0, MAX_EVENTS) }
    };
  }

  #auxAllowed(sessionObj) {
    if (isAuxiliarySession(sessionObj)) return this.#settings().includeSubagents;
    return true;
  }

  #epochOf(sessionId) {
    return this.#epochs.get(sessionId) ?? 0;
  }

  #bumpEpoch(sessionId) {
    this.#epochs.set(sessionId, this.#epochOf(sessionId) + 1);
    if (this.#epochs.size > MAX_TRACKED_SESSIONS * 2) {
      // Bound memory in long-lived Host processes by dropping zero-epoch bookkeeping only
      // when keys grow extreme (epochs are tiny numbers, so simple oldest-style clear of idle keys).
      for (const k of this.#epochs.keys()) {
        if (!this.#pendingFollowups.has(k)) this.#epochs.delete(k);
        if (this.#epochs.size <= MAX_TRACKED_SESSIONS) break;
      }
    }
  }

  #clearInTurnForSession(sessionId) {
    const prefix = `${sessionId}:`;
    for (const k of this.#inTurnAttempts.keys()) {
      if (k.startsWith(prefix)) this.#inTurnAttempts.delete(k);
    }
  }

  #pruneInTurn(nowMs) {
    for (const [k, v] of this.#inTurnAttempts) {
      if (nowMs - v.lastAt > ATTEMPT_TTL_MS) this.#inTurnAttempts.delete(k);
    }
    if (this.#inTurnAttempts.size <= MAX_IN_TURN_KEYS) return;
    const oldestFirst = [...this.#inTurnAttempts.entries()].sort((a, b) => a[1].lastAt - b[1].lastAt);
    for (const [k] of oldestFirst.slice(0, this.#inTurnAttempts.size - MAX_IN_TURN_KEYS)) {
      this.#inTurnAttempts.delete(k);
    }
  }

  cancelAllPending(reason = "config-disabled") {
    for (const sid of [...this.#pendingFollowups.keys()]) {
      this.#cancelFollowup(sid, reason);
    }
  }

  cancelPendingByKind(kind, reason = "kind switch disabled") {
    for (const [sid, entry] of [...this.#pendingFollowups.entries()]) {
      if (entry.kind === kind) this.#cancelFollowup(sid, reason);
    }
  }

  #cancelFollowup(sessionId, reasonText) {
    const entry = this.#pendingFollowups.get(sessionId);
    if (entry !== undefined) {
      this.#clearTimer(entry.timer);
      this.#pendingFollowups.delete(sessionId);
      if (reasonText) this.#log("info", `Cancelled pending followup for session ${sessionId} (${reasonText})`);
    }
  }

  #appendSessionEvent(sessionObj, type, data) {
    if (!sessionObj || typeof sessionObj.append !== "function") return false;
    try {
      sessionObj.append(type, data);
      return true;
    } catch (e) {
      this.#log("warn", `session.append(${type}) skipped: ${e?.message ?? e}`);
      return false;
    }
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

  /**
   * `agent/request-finish` waterfall handler.
   * Always delegates to `await next()` first so official llm-retry (or any downstream plugin)
   * keeps full priority. Only when downstream declines (`undefined`) do we classify and fill in.
   */
  async handle(payload, next) {
    if (this.#disposed) return next();
    const reason = payload?.reason;

    const downstream = await next();

    // Any explicit downstream decision object (e.g. official `{ kind: 'retry' }`) wins untouched.
    if (downstream && typeof downstream === "object") {
      if (downstream.kind === "retry") this.stats.officialHandled += 1;
      return downstream;
    }
    if (this.#disposed) return downstream;

    const sessionObj = payload?.agent?.session ?? payload?.session;
    const sessionId = sessionIdOf(sessionObj) || String(payload?.agent?.id ?? "");
    if (!sessionId) return downstream;

    const cfg = this.#settings();
    const turn = Number.isInteger(payload?.turn) && payload.turn >= 0 ? payload.turn : 0;
    const step = Number.isInteger(payload?.step) && payload.step >= 0 ? payload.step : 0;
    const attemptKey = `${sessionId}:${turn}:${step}`;

    if (reason?.kind !== "error") {
      if (reason?.kind === "aborted") {
        this.#clearInTurnForSession(sessionId);
        return downstream;
      }
      const prev = this.#inTurnAttempts.get(attemptKey);
      if (prev && prev.count > 0) {
        this.#inTurnAttempts.delete(attemptKey);
        this.stats.inTurnRecovered += 1;
        this.#record(
          "in-turn-recovered",
          `In-turn recovery succeeded after ${prev.count} gap-fill retry(ies) (turn ${turn}, step ${step}).`,
          { sessionId, turn, step, retry: prev.count, category: prev.category }
        );
      }
      return downstream;
    }

    if (!cfg.enabled || payload?.signal?.aborted || !this.#auxAllowed(sessionObj)) return downstream;

    const cls = classifyFailure(reason);
    if (!cls) return downstream;

    if (cls.group === "never") {
      this.stats.skippedPermanent += 1;
      this.#record("skip-permanent", `Skipped non-recoverable failure: ${cls.label}`, {
        sessionId,
        category: cls.category,
        labelKey: `cat${cls.category.split("-").map((s) => s[0].toUpperCase() + s.slice(1)).join("")}`,
        label: cls.label,
        turn,
        step
      });
      return downstream;
    }

    if (!cfg.inTurnRetry || !inTurnGroupEnabled(cls, cfg)) return downstream;

    const maxRetries = Math.max(0, cfg.maxInTurnRetries);
    if (maxRetries === 0) return downstream;

    const nowMs = this.#now();
    this.#pruneInTurn(nowMs);
    let entry = this.#inTurnAttempts.get(attemptKey);
    if (!entry || nowMs - entry.lastAt > ATTEMPT_TTL_MS) {
      entry = { count: 0, retryId: this.#id(), lastAt: 0, category: cls.category };
    }
    if (entry.count >= maxRetries) return downstream;

    const retry = entry.count + 1;
    const delayMs = computeDelayMs(cls, retry, cfg, () => this.#rand());
    // policyKey identifies our policy family and MUST NOT include per-attempt jittered delayMs.
    const policyKey = JSON.stringify(["dsh-auto-continue", maxRetries, cfg.initialDelayMs, cfg.maxDelayMs, cfg.jitterRatio]);
    const failure = reason.failure ?? reason.error ?? { code: cls.code || "UNKNOWN", message: cls.message };

    this.#inTurnAttempts.set(attemptKey, { count: retry, retryId: entry.retryId, lastAt: nowMs, category: cls.category });
    this.stats.inTurnRetries += 1;
    this.#record(
      "in-turn-retry",
      `${cls.label} -> in-turn gap-fill retry ${retry}/${maxRetries} in ${(delayMs / 1000).toFixed(1)}s.`,
      { sessionId, turn, step, category: cls.category, label: cls.label, retry, maxRetries, delayMs }
    );
    this.#log("info", `in-turn retry session=${sessionId} turn=${turn} step=${step} category=${cls.category} retry=${retry}/${maxRetries} delayMs=${delayMs}`);

    // Durable retry record BEFORE the cancellable wait, matching official dsh-llm-retry.
    this.#appendSessionEvent(sessionObj, "llm/retry", {
      retryId: entry.retryId,
      turn,
      step,
      provider: String(payload?.config?.provider ?? "unknown"),
      mode: "normal",
      policyKey,
      retry,
      maxRetries,
      delayMs,
      failure
    });

    const slept = await this.#sleepCancellable(delayMs, payload?.signal);
    if (!slept || this.#disposed || payload?.signal?.aborted) return downstream;

    // Re-read volatile switches after the wait: turning off mid-backoff must not fire a retry.
    const live = this.#settings();
    if (!live.enabled || !live.inTurnRetry || retry > live.maxInTurnRetries || !inTurnGroupEnabled(cls, live)) {
      this.stats.inTurnCancelled += 1;
      this.#record("in-turn-cancelled", "In-turn retry cancelled because settings changed during backoff.", {
        sessionId,
        turn,
        step,
        category: cls.category
      });
      return downstream;
    }

    this.#appendSessionEvent(sessionObj, "llm/retry-started", { retryId: entry.retryId, turn, step, retry });
    return { kind: "retry" };
  }

  /** Observe durable session events to schedule or cancel post-turn continuation. */
  onSessionEvent(session, event) {
    if (this.#disposed || !event) return;
    const sid = sessionIdOf(session);
    if (!sid) return;
    const cfg = this.#settings();

    if (event.type === "turn/start") {
      this.#bumpEpoch(sid);
      this.#cancelFollowup(sid);
      this.#clearInTurnForSession(sid);
      return;
    }

    if (event.type === "user/message") {
      this.#bumpEpoch(sid);
      this.#cancelFollowup(sid, "new user message in session log");
      return;
    }

    // Inbox insertion happens immediately when a prompt, steering message, or subagent-settled
    // notification is queued, BEFORE a turn/user/message event commits. Treat external insertions
    // as existing work so our timer never piles an extra turn behind them.
    if (event.type === "agent/inbox/spliced") {
      const inserted = event.data?.inserted;
      if (Array.isArray(inserted) && inserted.length > 0) {
        this.#bumpEpoch(sid);
        this.#cancelFollowup(sid, "external work already inserted into session inbox");
      }
      return;
    }

    if (event.type !== "turn/end") return;

    this.#cancelFollowup(sid);
    this.#clearInTurnForSession(sid);
    this.#bumpEpoch(sid);

    const reason = event.data?.reason;
    const kind = reason?.kind;

    // User cancellation, forks, hook/policy rejections (blocked), host-shutdown markers
    // (interrupted), and normal completions never trigger automatic continuation.
    if (kind === "completed" || kind === "aborted" || kind === "forked" || kind === "blocked" || kind === "interrupted") {
      return;
    }

    if (!cfg.enabled || !this.#auxAllowed(session)) return;

    if (kind === "max-tokens") {
      if (!cfg.autoContinueMaxTokens) return;
      this.#touchSession(sid, "turn-end-max-tokens", "max-tokens");
      this.#scheduleFollowup(sid, {
        kind: "max-tokens",
        why: "Output hit max-tokens limit",
        retryAfterMs: 0,
        isMaxTokens: true
      }, cfg);
      return;
    }

    if (kind !== "error") return;
    if (!cfg.autoFollowup) return;

    const cls = classifyFailure(reason);
    if (!cls) return;
    if (cls.group === "never") {
      this.stats.skippedPermanent += 1;
      this.#record("skip-permanent", `Skipped post-turn continuation for non-recoverable failure: ${cls.label}`, {
        sessionId: sid,
        category: cls.category,
        labelKey: `cat${cls.category.split("-").map((s) => s[0].toUpperCase() + s.slice(1)).join("")}`,
        label: cls.label,
        turn: event.data?.turn
      });
      return;
    }
    if (!followupGroupEnabled(cls, cfg)) return;

    this.#scheduleFollowup(sid, {
      kind: "error",
      category: cls.category,
      label: cls.label,
      why: cls.label,
      retryAfterMs: cls.retryAfterMs,
      isMaxTokens: false
    }, cfg);
  }

  onAgentRunning(agent) {
    const sid = sessionIdOf(agent?.session) || String(agent?.id ?? "");
    if (!sid) return;
    this.#bumpEpoch(sid);
    this.#cancelFollowup(sid, "session is already running");
  }

  #scheduleFollowup(sessionId, info, cfg, depth = 0) {
    if (this.#disposed) return;
    const nowMs = this.#now();
    const hist = (this.#followupHistory.get(sessionId) ?? []).filter((t) => nowMs - t < WINDOW_MS);
    this.#followupHistory.set(sessionId, hist);
    this.#pruneHistory();

    if (hist.length >= cfg.maxFollowupsPerWindow || cfg.maxFollowupsPerWindow <= 0) {
      this.stats.followupsSkipped += 1;
      this.stats.followupsRateLimited += 1;
      this.#record("followup-skipped", `Post-turn continuation limit reached (${cfg.maxFollowupsPerWindow} per 15 minutes).`, {
        sessionId,
        reason: "rate-limit"
      });
      this.#log("warn", `session ${sessionId} hit maxFollowupsPerWindow=${cfg.maxFollowupsPerWindow}; auto-continuation paused for this window`);
      return;
    }

    // Escalate consecutive automatic continuations that keep failing within the window
    // (5-12s -> 10-24s -> 20-48s ...) so an extended outage is not hammered every few seconds.
    const factor = 2 ** Math.min(hist.length, 4);
    let minD;
    let maxD;
    if (info.isMaxTokens) {
      minD = Math.min(cfg.followupMinDelayMs, 3000);
      maxD = Math.min(Math.max(minD, 6000), cfg.followupMaxDelayMs);
    } else {
      const capMax = Math.max(cfg.followupMaxDelayMs, cfg.maxDelayMs);
      minD = Math.min(capMax, cfg.followupMinDelayMs * factor);
      maxD = Math.min(capMax, Math.max(minD, cfg.followupMaxDelayMs * factor));
    }

    const rand = () => Math.min(1, Math.max(0, Number(this.#rand()) || 0));
    let delayMs = Math.round(minD + rand() * Math.max(0, maxD - minD));

    if (info.retryAfterMs > 0) {
      const capped = Math.min(info.retryAfterMs, cfg.retryAfterCapMs);
      delayMs = Math.max(delayMs, Math.round(capped * (1 + 0.05 * rand())));
    }

    const epoch = this.#epochOf(sessionId);
    const entry = { timer: undefined, epoch, kind: info.kind };
    this.#record("followup-scheduled", `Scheduled post-turn continuation after ${info.why} in ${(delayMs / 1000).toFixed(1)}s.`, {
      sessionId,
      delayMs,
      reasonKind: info.kind,
      category: info.category
    });

    entry.timer = this.#setTimer(() => {
      if (this.#pendingFollowups.get(sessionId) !== entry) return;
      this.#pendingFollowups.delete(sessionId);
      this.#fireFollowup(sessionId, entry, depth).catch((err) => {
        this.#log("warn", `unexpected followup error for ${sessionId}: ${err?.message ?? err}`);
      });
    }, delayMs);
    this.#pendingFollowups.set(sessionId, entry);
  }

  #pruneHistory() {
    if (this.#followupHistory.size <= MAX_TRACKED_SESSIONS) return;
    const nowMs = this.#now();
    for (const [sid, list] of this.#followupHistory) {
      const fresh = list.filter((t) => nowMs - t < WINDOW_MS);
      if (fresh.length === 0) this.#followupHistory.delete(sid);
      else this.#followupHistory.set(sid, fresh);
    }
  }

  async #fireFollowup(sessionId, entry, depth) {
    if (this.#disposed) return;
    const live = this.#settings();
    const switchStillOn = entry.kind === "max-tokens"
      ? live.enabled && live.autoContinueMaxTokens
      : live.enabled && live.autoFollowup;

    if (!switchStillOn || this.#epochOf(sessionId) !== entry.epoch) return;

    const nowMs = this.#now();
    const histNow = (this.#followupHistory.get(sessionId) ?? []).filter((t) => nowMs - t < WINDOW_MS);
    if (histNow.length >= live.maxFollowupsPerWindow) return;

    const agent = this.#resolveAgent(sessionId);
    if (!agent || typeof agent.followup !== "function" || agent.status !== "idle") {
      this.stats.followupsSkipped += 1;
      this.#record("followup-skipped", "No idle agent available to continue; skipped automatic continuation.", {
        sessionId,
        reason: !agent ? "no-agent" : "not-idle"
      });
      return;
    }

    // When messageText is empty:
    // - failed turns use official empty retry continuation (`content: []`, source kind 'retry');
    // - max-tokens turns need a real non-empty instruction because provider serializers drop
    //   empty user messages after an assistant message.
    const effectiveText = live.messageText.trim()
      ? live.messageText
      : (entry.kind === "max-tokens" ? MAX_TOKENS_DEFAULT_PROMPT : "");
    const message = makeContinuationMessage(effectiveText, () => this.#id());

    const deliver = () => {
      if (this.#disposed || agent.status !== "idle") return false;
      const inbox = agent.inbox;
      if (inbox && typeof inbox === "object") {
        if (Array.isArray(inbox.nextTurn) && inbox.nextTurn.length > 0) return false;
        if (Array.isArray(inbox.nextStep) && inbox.nextStep.some((m) => m?.source?.kind === "user")) return false;
      }
      agent.followup(message);
      return true;
    };

    let admitted = false;
    let busyReason = "busy";
    try {
      if (typeof agent.runMaintenance === "function") {
        // runMaintenance claims the idle phase synchronously and runs task immediately,
        // preventing any prompt/maintenance race between checks and followup().
        const p = agent.runMaintenance(() => {
          admitted = deliver();
          if (!admitted) busyReason = "inbox-busy";
          return Promise.resolve(admitted);
        });
        if (p && typeof p.catch === "function") {
          p.catch((err) => this.#log("warn", `followup maintenance task rejected: ${err?.message ?? err}`));
        }
      } else {
        admitted = deliver();
      }
    } catch (err) {
      admitted = false;
      busyReason = `maintenance-rejected: ${err?.message ?? err}`;
      this.#log("info", `followup admission declined for session ${sessionId}: ${err?.message ?? err}`);
    }

    if (!admitted) {
      this.stats.followupsSkipped += 1;
      this.#record("followup-skipped", "Session became busy or had pending input; automatic continuation cancelled safely.", {
        sessionId,
        reason: busyReason
      });
      return;
    }

    histNow.push(this.#now());
    this.#followupHistory.set(sessionId, histNow);
    this.stats.followupsSent += 1;
    this.#record("followup-sent", "Sent automatic continuation via agent.followup.", {
      sessionId,
      reasonKind: entry.kind,
      format: effectiveText.trim() ? "text" : "empty-retry"
    });
    this.#log("info", `sent auto followup for session ${sessionId} (${effectiveText.trim() ? "text" : "empty-retry"})`);
  }

  #resolveAgent(sessionId) {
    if (typeof this.#options.findAgent === "function") {
      try {
        const found = this.#options.findAgent(sessionId);
        if (found) return found;
      } catch {
        // Registry lookup failures are treated as unavailable agent.
      }
    }
    return null;
  }

  dispose() {
    this.#disposed = true;
    this.#lifetime.abort();
    for (const entry of this.#pendingFollowups.values()) this.#clearTimer(entry.timer);
    this.#pendingFollowups.clear();
    this.#inTurnAttempts.clear();
    this.#followupHistory.clear();
    this.#epochs.clear();
    this.#recentSessions.clear();
  }
}

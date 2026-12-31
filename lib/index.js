// Host entry for dsh-auto-continue. Independent third-party DSH bundle:
// uses only public Cordis/DSH extension points and never modifies official files.

import Schema from "@deepseek-ai/schemastery";
import {
  AutoContinueController,
  DEFAULT_SETTINGS,
  SETTINGS_BOUNDS,
  PLUGIN_VERSION,
  sanitizeSettings,
  validateSettingsPatch,
  presetPatch
} from "./recovery.js";

const name = "dsh-auto-continue";
const inject = ["agents"];
const API_PATH = "/api/dsh-auto-continue/status";
const ENTRY_ID = "dsh-auto-continue";
const MAX_BODY_BYTES = 16 * 1024;

const n = (key, description) => {
  const b = SETTINGS_BOUNDS[key];
  return Schema.number().min(b.min).max(b.max).default(b.default).description(description).volatile();
};

const Config = Schema.object({
  enabled: Schema.boolean().default(DEFAULT_SETTINGS.enabled).description("Master switch for automatic model failure recovery").volatile(),
  inTurnRetry: Schema.boolean().default(DEFAULT_SETTINGS.inTurnRetry).description("Retry failed steps in-turn without inserting chat messages").volatile(),
  maxInTurnRetries: n("maxInTurnRetries", "Maximum in-turn gap-fill retries per failed step (0-40)"),
  retryNonOfficial: Schema.boolean().default(DEFAULT_SETTINGS.retryNonOfficial).description("Retry failures official retry defaults ignore (gateway HTML block pages, socket cuts under UNKNOWN, NO_ADAPTER)").volatile(),
  retryAfterOfficialExhausted: Schema.boolean().default(DEFAULT_SETTINGS.retryAfterOfficialExhausted).description("Step in after official llm-retry declines or exhausts (Retry-After above official cap, timeout/5xx budget exhausted)").volatile(),
  retryUnknownErrors: Schema.boolean().default(DEFAULT_SETTINGS.retryUnknownErrors).description("Advanced: also retry unclassified errors in-turn (default off)").volatile(),
  autoFollowup: Schema.boolean().default(DEFAULT_SETTINGS.autoFollowup).description("After a recoverable turn failure ends, send a post-turn continuation via agent.followup").volatile(),
  autoContinueMaxTokens: Schema.boolean().default(DEFAULT_SETTINGS.autoContinueMaxTokens).description("Continue output automatically when a turn ends with max-tokens").volatile(),
  followupOnOtherErrors: Schema.boolean().default(DEFAULT_SETTINGS.followupOnOtherErrors).description("Advanced: also auto-continue turns that ended with unclassified errors (default off)").volatile(),
  includeSubagents: Schema.boolean().default(DEFAULT_SETTINGS.includeSubagents).description("Also guard subagent and side sessions (default off to avoid interfering with parent orchestration)").volatile(),
  maxFollowupsPerWindow: n("maxFollowupsPerWindow", "Maximum automatic continuations per session per 15-minute window"),
  initialDelayMs: n("initialDelayMs", "Initial in-turn backoff delay in milliseconds"),
  maxDelayMs: n("maxDelayMs", "Maximum in-turn backoff delay per retry in milliseconds"),
  jitterRatio: n("jitterRatio", "Symmetric jitter ratio for exponential backoff (0 to 1)"),
  retryAfterCapMs: n("retryAfterCapMs", "Maximum honored provider Retry-After wait in milliseconds"),
  followupMinDelayMs: n("followupMinDelayMs", "Minimum random delay before post-turn continuation in milliseconds"),
  followupMaxDelayMs: n("followupMaxDelayMs", "Maximum random delay before post-turn continuation in milliseconds"),
  messageText: Schema.string().max(200).default(DEFAULT_SETTINGS.messageText).description("Continuation text; empty uses official empty retry continuation for errors").volatile()
});

const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS);

function readLive(live, key) {
  const v = live?.[key];
  return v !== null && typeof v === "object" && typeof v.get === "function" ? v.get() : v;
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders
    }
  });
}

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function apply(ctx, raw) {
  const live = raw !== undefined && raw !== null && typeof raw === "object" ? raw : Config({});
  const getSettings = () => {
    const merged = {};
    for (const k of SETTING_KEYS) {
      const v = readLive(live, k);
      if (v !== undefined) merged[k] = v;
    }
    return sanitizeSettings(merged);
  };

  const getEditor = () => {
    try {
      return ctx.get?.("configEditor") ?? ctx.configEditor ?? null;
    } catch {
      return null;
    }
  };

  const findEditorEntry = (editor) => {
    if (!editor || typeof editor.entries !== "function") return null;
    const list = editor.entries();
    if (!Array.isArray(list)) return null;
    // Always pick an entry from editor.entries(): ConfigEditor.synchronize() checks reference
    // membership with that exact array of Entry instances.
    return list.find((e) => e?.options?.id === ENTRY_ID || e?.id === ENTRY_ID) ??
      list.find((e) => e?.options?.name === name) ??
      null;
  };

  const persistSettings = async (patch) => {
    const validated = validateSettingsPatch(patch);
    if (!validated.ok) throw httpError(400, validated.error);

    let incoming = { ...validated.value };
    if (typeof incoming.preset === "string") {
      const pp = presetPatch(incoming.preset);
      if (!pp.ok) throw httpError(400, pp.error);
      delete incoming.preset;
      // Explicit sibling fields in the same patch win over preset defaults.
      incoming = { ...pp.value, ...incoming };
    }
    // Never persist messageText via preset unless explicitly supplied (preserve custom text on preset switch).
    const keys = Object.keys(incoming);
    if (keys.length === 0) return getSettings();

    const sanitized = sanitizeSettings({ ...getSettings(), ...incoming });
    const out = {};
    for (const k of keys) out[k] = sanitized[k];

    const editor = getEditor();
    const entry = findEditorEntry(editor);
    if (!editor || typeof editor.edit !== "function" || !entry) {
      throw httpError(503, "Official configEditor is unavailable; edit settings in the plugin's Config form instead.");
    }

    await editor.edit(entry, (currentRaw) => ({
      ...(currentRaw && typeof currentRaw === "object" && !Array.isArray(currentRaw) ? currentRaw : {}),
      ...out
    }));

    if (out.enabled === false) controller.cancelAllPending("master switch disabled");
    else {
      if (out.autoFollowup === false) controller.cancelPendingByKind("error", "autoFollowup disabled");
      if (out.autoContinueMaxTokens === false) controller.cancelPendingByKind("max-tokens", "autoContinueMaxTokens disabled");
    }
    return getSettings();
  };

  const controller = new AutoContinueController({
    getSettings,
    log: (level, msg) => {
      const logger = ctx.logger;
      if (logger && typeof logger[level] === "function") logger[level](msg);
    },
    findAgent: (sessionId) => {
      const agents = ctx.get?.("agents") ?? ctx.agents;
      return agents && typeof agents.get === "function" ? agents.get(sessionId) : undefined;
    }
  });

  ctx.on("agent/request-finish", (payload, next) => controller.handle(payload, next));
  ctx.on("session/event", (session, event) => controller.onSessionEvent(session, event));
  ctx.on("agent/status", (payload) => {
    if (payload?.status === "running") controller.onAgentRunning(payload.agent);
  });

  ctx.inject(["connection"], (cctx) => {
    const conn = cctx.connection ?? cctx.get?.("connection");
    if (!conn || typeof conn.fetch?.register !== "function") return;
    cctx.effect(() => conn.fetch.register({
      path: API_PATH,
      methods: ["GET", "POST"],
      requestBody: "buffered",
      fetch: async (request) => {
        try {
          if (request.method === "GET") {
            return jsonResponse(controller.getStatus());
          }
          if (request.method === "POST") {
            const contentType = String(request.headers.get("content-type") || "").toLowerCase();
            if (contentType && !contentType.includes("application/json")) {
              throw httpError(415, "Content-Type must be application/json.");
            }
            const contentLength = Number(request.headers.get("content-length") || 0);
            if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
              throw httpError(413, "Request body too large (16 KiB limit).");
            }
            const text = await request.text();
            if (text.length > MAX_BODY_BYTES) throw httpError(413, "Request body too large (16 KiB limit).");
            let body;
            try {
              body = JSON.parse(text);
            } catch {
              throw httpError(400, "Request body must be valid JSON.");
            }
            const settings = await persistSettings(body);
            const status = controller.getStatus();
            status.settings = settings;
            return jsonResponse(status);
          }
          return jsonResponse({ error: "Method not allowed." }, 405, { allow: "GET, POST" });
        } catch (error) {
          const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
          const message = statusCode >= 500
            ? String(error?.message || "Internal settings error").slice(0, 300)
            : String(error?.message || "Invalid request").slice(0, 300);
          return jsonResponse({ error: message }, statusCode);
        }
      }
    }), "dsh-auto-continue: status route");
  });

  ctx.effect(() => () => controller.dispose(), "dsh-auto-continue: dispose");
  ctx.logger?.info?.(`dsh-auto-continue v${PLUGIN_VERSION} loaded: official-first layered model recovery`);
}

export { Config, apply, inject, name, DEFAULT_SETTINGS, sanitizeSettings };

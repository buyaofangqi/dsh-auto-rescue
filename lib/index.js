// dsh-auto-continue 宿主入口（独立第三方插件：只使用 DSH 公开扩展点，不修改任何官方源码）。
import { mkdirSync, writeFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import Schema from "@deepseek-ai/schemastery";
import { AutoContinueController, DEFAULT_SETTINGS, sanitizeSettings } from "./recovery.js";

const name = "dsh-auto-continue";
const inject = ["agents"];
const API_PATH = "/api/dsh-auto-continue/status";
const ENTRY_ID = "dsh-auto-continue";

const Config = Schema.object({
  enabled: Schema.boolean().default(DEFAULT_SETTINGS.enabled).description("启用模型中断自动继续守护（总开关）").volatile(),
  inTurnRetry: Schema.boolean().default(DEFAULT_SETTINGS.inTurnRetry).description("轮内无感补位重试：在当前轮次内重跑失败步骤（不往对话里插入消息）").volatile(),
  maxInTurnRetries: Schema.number().default(DEFAULT_SETTINGS.maxInTurnRetries).description("轮内补位重试的最大次数（同一失败步骤）").volatile(),
  retryNonOfficial: Schema.boolean().default(DEFAULT_SETTINGS.retryNonOfficial).description("处理官方默认不覆盖的错误（Cloudflare 403 拦截页、流式断连 terminated、NO_ADAPTER 适配器重载竞态）").volatile(),
  retryAfterOfficialExhausted: Schema.boolean().default(DEFAULT_SETTINGS.retryAfterOfficialExhausted).description("补位官方 llm-retry 放弃或跳过的错误（如 5xx/504/521 携带超过官方 maxDelayMs 的 Retry-After、或官方 5 次重试耗尽）").volatile(),
  retryUnknownErrors: Schema.boolean().default(DEFAULT_SETTINGS.retryUnknownErrors).description("高级：对其他未识别的 error 也尝试轮内重试（默认关闭）").volatile(),
  autoFollowup: Schema.boolean().default(DEFAULT_SETTINGS.autoFollowup).description("整轮失败结束后的自动续跑兜底（调用官方 agent.followup，不依赖窗口焦点）").volatile(),
  autoContinueMaxTokens: Schema.boolean().default(DEFAULT_SETTINGS.autoContinueMaxTokens).description("输出因 max-tokens 上限被截断（未说完就停）时自动续写").volatile(),
  followupOnOtherErrors: Schema.boolean().default(DEFAULT_SETTINGS.followupOnOtherErrors).description("高级：整轮因未分类的其他错误失败时也自动续跑（默认关闭）").volatile(),
  maxFollowupsPerWindow: Schema.number().default(DEFAULT_SETTINGS.maxFollowupsPerWindow).description("防死循环：15 分钟内每个会话最多自动续跑的次数").volatile(),
  initialDelayMs: Schema.number().default(DEFAULT_SETTINGS.initialDelayMs).description("轮内补位重试的初始退避延迟（毫秒）").volatile(),
  maxDelayMs: Schema.number().default(DEFAULT_SETTINGS.maxDelayMs).description("轮内补位重试单次退避上限（毫秒）").volatile(),
  retryAfterCapMs: Schema.number().default(DEFAULT_SETTINGS.retryAfterCapMs).description("尊重服务端 Retry-After 冷却建议的最长等待上限（毫秒），避免官方因 Retry-After 过长而直接放弃").volatile(),
  followupMinDelayMs: Schema.number().default(DEFAULT_SETTINGS.followupMinDelayMs).description("整轮结束自动续跑的最小随机延迟（毫秒）").volatile(),
  followupMaxDelayMs: Schema.number().default(DEFAULT_SETTINGS.followupMaxDelayMs).description("整轮结束自动续跑的最大随机延迟（毫秒）").volatile(),
  messageText: Schema.string().default(DEFAULT_SETTINGS.messageText).description("自动续跑发送的文本：留空 = 官方同款空内容断点续跑（对话里不出现多余文字，推荐）；也可填「继续」").volatile()
});

const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS);

function readLive(live, key) {
  const v = live?.[key];
  return v !== null && typeof v === "object" && typeof v.get === "function" ? v.get() : v;
}

function runtimeStatusPath() {
  return join(homedir(), ".dsh", "dsh-auto-continue", "runtime-status.json");
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}

function apply(ctx, raw) {
  const live = raw !== void 0 && typeof raw === "object" ? raw : Config({});
  const getSettings = () => {
    const merged = {};
    for (const k of SETTING_KEYS) {
      const v = readLive(live, k);
      if (v !== undefined) merged[k] = v;
    }
    return sanitizeSettings(merged);
  };

  let configEditorSvc = null;
  ctx.inject(["configEditor"], (cctx) => {
    configEditorSvc = cctx.configEditor ?? cctx.get?.("configEditor") ?? null;
  });

  const persistSettings = async (patch) => {
    const clean = {};
    for (const k of SETTING_KEYS) {
      if (k in patch) clean[k] = patch[k];
    }
    // 先经 schema 校验清洗，只保留已知且合法的键
    const sanitized = sanitizeSettings({ ...getSettings(), ...clean });
    const out = {};
    for (const k of Object.keys(clean)) out[k] = sanitized[k];

    const editor = configEditorSvc;
    const entry = ctx.fiber?.entry ?? (typeof editor?.entries === "function"
      ? editor.entries().find((e) => (e?.options?.id ?? e?.id) === ENTRY_ID || e?.options?.name === name)
      : undefined);
    if (editor && typeof editor.edit === "function" && entry) {
      await editor.edit(entry, (currentRaw) => ({ ...(currentRaw || {}), ...out }));
      return out;
    }
    throw new Error("官方配置编辑器（configEditor）当前不可用，请改用「设置 → 插件 → dsh-auto-continue → 配置」修改。");
  };

  const controller = new AutoContinueController({
    getSettings,
    log: (level, msg) => {
      const logger = ctx.logger;
      if (logger && typeof logger[level] === "function") logger[level](msg);
      else console.log(msg);
    },
    findAgent: (sessionId) => {
      const agents = ctx.get?.("agents") ?? ctx.agents;
      return agents && typeof agents.get === "function" ? agents.get(sessionId) : undefined;
    }
  });

  ctx.on("agent/request-finish", (payload, next) => controller.handle(payload, next));
  ctx.on("session/event", (session, event) => controller.onSessionEvent(session, event));
  ctx.on("agent/status", ({ agent, status }) => {
    if (status === "running") controller.onAgentRunning(agent);
  });

  try {
    const p = runtimeStatusPath();
    mkdirSync(dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ loadedAt: new Date().toISOString(), pid: process.pid, version: "1.1.0" }, null, 2), "utf8");
    renameSync(tmp, p);
  } catch {}

  ctx.inject(["connection"], (cctx) => {
    const conn = cctx.connection;
    if (!conn || typeof conn.fetch?.register !== "function") return;
    cctx.effect(() => conn.fetch.register({
      path: API_PATH,
      methods: ["GET", "POST"],
      requestBody: "buffered",
      fetch: async (request) => {
        try {
          if (request.method === "POST") {
            const body = await request.json();
            await persistSettings(body && typeof body === "object" ? body : {});
            const nowCfg = getSettings();
            if (!nowCfg.enabled || !nowCfg.autoFollowup) controller.cancelAllPending("开关已关闭");
          }
          return jsonResponse(controller.getStatus());
        } catch (error) {
          return jsonResponse({ error: String(error?.message || error) }, 500);
        }
      }
    }), "dsh-auto-continue: status route");
  });

  ctx.effect(() => () => controller.dispose(), "dsh-auto-continue: dispose");
  ctx.logger?.info?.("dsh-auto-continue: 已加载（官方优先、分层补位的模型中断自动恢复）");
}

export { Config, apply, inject, name, DEFAULT_SETTINGS, sanitizeSettings };

window.__ModuleLoader__.load({ id: "dsh-auto-continue", factory: (require) => {
var module = { exports: {} };
var exports = module.exports;
const React = require("react");
const { useState, useEffect, useCallback } = React;
const h = React.createElement;

const API_URL = "/api/dsh-auto-continue/status";

const s = {
  wrap: { padding: "16px 0 28px", maxWidth: 860, color: "var(--dsw-alias-label-primary)" },
  card: { background: "var(--dsw-alias-card-fill)", border: "1px solid var(--dsw-alias-border-l2)", borderRadius: 12, padding: 20, marginBottom: 14 },
  title: { fontSize: 16, fontWeight: 600, marginBottom: 6 },
  desc: { fontSize: 13, color: "var(--dsw-alias-label-secondary)", lineHeight: 1.6, margin: "6px 0 14px" },
  row: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 0", borderTop: "1px solid var(--dsw-alias-border-l1)" },
  rowText: { flex: 1, paddingRight: 16 },
  label: { fontSize: 14, fontWeight: 500 },
  hint: { fontSize: 12, color: "var(--dsw-alias-label-secondary)", marginTop: 3, lineHeight: 1.5 },
  input: { width: 160, padding: "6px 8px", borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2)", background: "var(--dsw-alias-bg-layer-1)", color: "inherit", fontSize: 13 },
  statGrid: { display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginBottom: 6 },
  stat: { background: "var(--dsw-alias-bg-layer-2)", borderRadius: 8, padding: "10px 12px" },
  statNum: { fontSize: 22, fontWeight: 700 },
  statLabel: { fontSize: 12, color: "var(--dsw-alias-label-secondary)", marginTop: 2 },
  evItem: { fontSize: 12, padding: "7px 0", borderTop: "1px solid var(--dsw-alias-border-l1)", color: "var(--dsw-alias-label-secondary)" },
  badgeOk: { fontSize: 12, color: "var(--dsw-alias-state-business-primary)", fontWeight: 600 }
};

function Toggle({ checked, onChange, disabled }) {
  return h("button", {
    type: "button",
    role: "switch",
    "aria-checked": checked ? "true" : "false",
    disabled: !!disabled,
    onClick: () => onChange(!checked),
    style: {
      width: 42, height: 24, borderRadius: 12, border: "none", cursor: disabled ? "default" : "pointer",
      background: checked ? "var(--dsw-alias-state-business-primary)" : "var(--dsw-alias-border-l2)",
      position: "relative", flexShrink: 0, transition: "background .15s"
    }
  }, h("span", {
    style: {
      position: "absolute", top: 2, left: checked ? 20 : 2, width: 20, height: 20, borderRadius: "50%",
      background: "#fff", transition: "left .15s"
    }
  }));
}

function ToggleRow({ label, hint, checked, onChange, disabled }) {
  return h("div", { style: s.row },
    h("div", { style: s.rowText }, h("div", { style: s.label }, label), h("div", { style: s.hint }, hint)),
    h(Toggle, { checked: !!checked, disabled, onChange }));
}

function AutoContinueSettings() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(API_URL, { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const d = await r.json();
      setData(d); setErr(null);
    } catch (e) {
      setErr(String(e?.message || e));
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  const update = async (patch) => {
    setBusy(true);
    try {
      const r = await fetch(API_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch)
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error || ("HTTP " + r.status));
      setData(d); setErr(null);
    } catch (e) {
      setErr(String(e?.message || e));
    } finally { setBusy(false); }
  };

  const settings = data?.settings || {};
  const stats = data?.stats || { inTurnRetries: 0, inTurnRecovered: 0, officialHandled: 0, followupsSent: 0, events: [] };
  const dis = busy || !settings.enabled;

  return h("div", { style: s.wrap },
    h("div", { style: s.card },
      h("div", { style: s.title }, "模型自动继续（dsh-auto-continue）"),
      h("div", { style: s.desc },
        "定位：基于 Harness 官方机制的中断恢复外挂，不修改任何官方源码，也不与官方 llm-retry 重复。顺序永远是「官方先重试 → 官方不管或放弃时本插件轮内补位 → 整轮仍失败结束才自动断点续跑」。用户手动停止、真正的 401 密钥失效、欠费与模型名配错一律不自动触发。"),
      err ? h("div", { style: { ...s.hint, marginBottom: 10, color: "#e11d48" } }, "状态提示：", err, "（若刚安装插件，请重启一次 DeepSeek Harness 使后端与前端加载）") : null,
      h(ToggleRow, { label: "启用自动继续守护", hint: "总开关。关闭后立即停止一切自动重试与待发送的自动续跑。", checked: settings.enabled, disabled: busy, onChange: (v) => update({ enabled: v }) }),
      h(ToggleRow, { label: "轮内补位重试（无感恢复）", hint: "在当前打开的轮次内重跑失败步骤，不往对话里插入消息。官方 llm-retry 正在处理的步骤绝不插手。", checked: settings.inTurnRetry, disabled: dis, onChange: (v) => update({ inTurnRetry: v }) }),
      h(ToggleRow, { label: "处理官方不覆盖的错误类型", hint: "包含：Cloudflare 403 拦截页（误报密钥无效）、流式断连 terminated / socket 断开、NO_ADAPTER 适配器重载竞态。", checked: settings.retryNonOfficial, disabled: dis, onChange: (v) => update({ retryNonOfficial: v }) }),
      h(ToggleRow, { label: "补位官方跳过或耗尽的重试（5xx / 超时）", hint: "典型场景：521/504 携带 Retry-After: 120 秒导致官方 llm-retry 一次都不重试直接放弃；或连接超时官方重试 5 次后仍失败。本插件尊重 Retry-After 冷却（上限可配）后再补位重试。", checked: settings.retryAfterOfficialExhausted, disabled: dis, onChange: (v) => update({ retryAfterOfficialExhausted: v }) }),
      h(ToggleRow, { label: "整轮失败后的自动续跑兜底", hint: "整轮真正结束后（而非轮内失败时）延迟几秒自动调用官方续跑接口。一旦用户发新消息、手动停止或模型已在运行，立即取消待发续跑。", checked: settings.autoFollowup, disabled: dis, onChange: (v) => update({ autoFollowup: v }) }),
      h(ToggleRow, { label: "max-tokens 输出截断自动续写", hint: "模型因单次输出 token 上限没说完就停下（kind=max-tokens）时，自动让它接着写完。", checked: settings.autoContinueMaxTokens, disabled: dis, onChange: (v) => update({ autoContinueMaxTokens: v }) }),
      h("div", { style: s.row },
        h("div", { style: s.rowText },
          h("div", { style: s.label }, "单步最大补位重试次数 / 每 15 分钟自动续跑上限"),
          h("div", { style: s.hint }, "防止死循环的安全阀。默认单步最多补位 8 次，自动续跑 15 分钟内最多 4 次。")),
        h("div", { style: { display: "flex", gap: 8, alignItems: "center" } },
          h("input", {
            type: "number", min: 1, max: 40, style: { ...s.input, width: 70 }, value: settings.maxInTurnRetries ?? 8, disabled: dis,
            onChange: (e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 1) update({ maxInTurnRetries: v }); }
          }),
          h("span", { style: s.hint }, "/"),
          h("input", {
            type: "number", min: 1, max: 30, style: { ...s.input, width: 70 }, value: settings.maxFollowupsPerWindow ?? 4, disabled: dis,
            onChange: (e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 1) update({ maxFollowupsPerWindow: v }); }
          }))),
      h("div", { style: s.row },
        h("div", { style: s.rowText },
          h("div", { style: s.label }, "自动续跑消息文本（留空为推荐）"),
          h("div", { style: s.hint }, "留空时使用官方「继续生成」按钮同款的 content: [] 断点续跑消息——对话里不会多出一条「继续」文字，模型直接接着上文干。也可以改成「继续」。")),
        h("input", {
          type: "text", placeholder: "留空（推荐）", style: s.input, value: settings.messageText ?? "", disabled: dis,
          onBlur: (e) => update({ messageText: e.target.value })
        }))
    ),
    h("div", { style: s.card },
      h("div", { style: { ...s.title, display: "flex", justifyContent: "space-between" } },
        h("span", null, "自动恢复运行统计"),
        data && !err ? h("span", { style: s.badgeOk }, "运行中 · 实时生效") : null),
      h("div", { style: s.statGrid },
        h("div", { style: s.stat }, h("div", { style: s.statNum }, stats.inTurnRetries || 0), h("div", { style: s.statLabel }, "轮内补位重试次数")),
        h("div", { style: s.stat }, h("div", { style: s.statNum }, stats.inTurnRecovered || 0), h("div", { style: s.statLabel }, "轮内成功恢复步数")),
        h("div", { style: s.stat }, h("div", { style: s.statNum }, stats.followupsSent || 0), h("div", { style: s.statLabel }, "自动续跑会话次数"))),
      h("div", { style: { ...s.hint, marginBottom: 6 } }, `官方 llm-retry 已接管次数：${stats.officialHandled || 0}（证明未与官方重复重试）；跳过不可恢复永久错误：${stats.skippedPermanent || 0}`),
      (stats.events || []).length === 0
        ? h("div", { style: s.hint }, "尚未触发过自动恢复——任务跑得很顺。")
        : (stats.events || []).slice(0, 20).map((ev, i) => h("div", { key: i, style: s.evItem },
            h("span", { style: { opacity: 0.75, marginRight: 8 } }, String(ev.time || "").replace("T", " ").slice(11, 19)),
            h("span", null, ev.detail || "")))
    )
  );
}

function apply(ctx) {
  ctx.effect(() => {
    try {
      return ctx.slots.inject("settings.section", () => ctx.slots.register({
        name: "settings.section",
        id: "dsh-auto-continue",
        order: 33,
        label: () => "模型自动继续"
      }, AutoContinueSettings));
    } catch (e) {
      console.error("dsh-auto-continue: register settings.section failed", e);
      return () => {};
    }
  }, "dsh-auto-continue: settings section");

  ctx.effect(() => {
    try {
      return ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
        name: "plugins.bundle.config",
        key: "dsh-auto-continue"
      }, (props) => {
        if (props && props.view !== "page") return h("span", null, "在「设置 → 模型自动继续」中调整详细策略，或在插件配置表单中修改参数。");
        return h(AutoContinueSettings);
      }));
    } catch (e) {
      console.error("dsh-auto-continue: register bundle config failed", e);
      return () => {};
    }
  }, "dsh-auto-continue: bundle config");
}

const inject = ["slots"];
const index_default = { inject, apply };
module.exports = { apply, inject, default: index_default };
return module.exports; } });

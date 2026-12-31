// 离线单元测试：验证 dsh-auto-continue v1.1.0（不连真实模型、不发网络请求，全部用虚拟时钟与桩对象）
import assert from "node:assert/strict";

const { AutoContinueController, classifyFailure, computeDelayMs, sanitizeSettings } = await import("../lib/recovery.js");

function makeClock(startMs = 1_800_000_000_000) {
  let now = startMs;
  let seq = 1;
  const timers = new Map();
  const setTimeoutFake = (fn, ms) => {
    const id = seq++;
    timers.set(id, { at: now + Math.max(0, ms), fn });
    return id;
  };
  const clearTimeoutFake = (id) => timers.delete(id);
  const advance = async (targetMs) => {
    const end = now + targetMs;
    for (;;) {
      let bestId = null, best = null;
      for (const [id, t] of timers) {
        if (t.at <= end && (!best || t.at < best.at || (t.at === best.at && id < bestId))) { best = t; bestId = id; }
      }
      if (!best) break;
      now = best.at;
      timers.delete(bestId);
      best.fn();
      await Promise.resolve();
      await Promise.resolve();
    }
    now = end;
    await Promise.resolve();
  };
  return { now: () => now, setTimeout: setTimeoutFake, clearTimeout: clearTimeoutFake, advance, pendingCount: () => timers.size };
}

// 1. 真实历史错误签名分类验证
const CF_HTML = `403 <!DOCTYPE html> <html><head><title>Attention Required! | Cloudflare</title></head><body>Sorry, you have been blocked Cloudflare Ray ID: abc</body></html>`;
const cases = [
  ["CF403-AUTH", { kind: "error", failure: { code: "AUTH", status: 403, message: CF_HTML } }, "cf-block", true, true],
  ["CF403-GO包装", { kind: "error", failure: { code: "AUTH", message: "OpenDesign authentication failed (403): " + CF_HTML } }, "cf-block", true, true],
  ["521 RetryAfter120s", { kind: "error", failure: { code: "SERVER", status: 521, message: '521 {"title":"Error 521: Web server is down"}', providerRetryAfterMs: 120000 } }, "official-retryable", true, true],
  ["504 RetryAfter120s", { kind: "error", failure: { code: "SERVER", status: 504, message: '504 {"title":"Error 504: Gateway time-out"}', providerRetryAfterMs: 120000 } }, "official-retryable", true, true],
  ["TIMEOUT Connect", { kind: "error", failure: { code: "TIMEOUT", message: "Request timed out.: Connect Timeout Error (UND_ERR_CONNECT_TIMEOUT)" } }, "official-retryable", true, true],
  ["SERVER Connect Timeout", { kind: "error", failure: { code: "SERVER", message: "OpenDesign transport failure: fetch failed: Connect Timeout Error" } }, "official-retryable", true, true],
  ["NO_ADAPTER", { kind: "error", failure: { code: "NO_ADAPTER", message: 'no adapter registered for provider "dsh-opendesign-go"' } }, "no-adapter", true, true],
  ["UNKNOWN terminated", { kind: "error", failure: { code: "UNKNOWN", message: "terminated" } }, "transport-cut", true, true],
  ["UNKNOWN_MODEL", { kind: "error", failure: { code: "UNKNOWN_MODEL", message: 'pi-ai provider "opendesign" has no configured model "x"' } }, "unknown-model", false, false],
  ["401真密钥失效", { kind: "error", failure: { code: "AUTH", status: 401, message: '401: {"code":"invalid_api_key","message":"Invalid or revoked API key"}' } }, "auth-permanent", false, false],
  ["欠费QUOTA", { kind: "error", failure: { code: "ACCOUNT_QUOTA", message: "Insufficient Balance" } }, "quota", false, false]
];
for (const [name, reason, cat, rOk, fOk] of cases) {
  const cls = classifyFailure(reason);
  assert.equal(cls?.category, cat, `${name} 分类应为 ${cat}，实际 ${cls?.category}`);
  assert.equal(cls.retryAllowed, rOk, `${name} retryAllowed`);
  assert.equal(cls.followupAllowed, fOk, `${name} followupAllowed`);
}
console.log("PASS 1: 11 类真实历史错误签名分类全部正确（真 401/欠费/未知模型绝不重试也不自动续跑）");

const cfgDefault = sanitizeSettings({});
const d120 = computeDelayMs(classifyFailure(cases[2][1]), 1, cfgDefault, () => 0.5);
assert.ok(d120 >= 110000 && d120 <= 130000, `120s Retry-After 应约 120s，实际 ${d120}`);
const dCap = computeDelayMs({ retryAfterMs: 300000 }, 1, sanitizeSettings({ retryAfterCapMs: 60000 }), () => 0.5);
assert.ok(dCap >= 55000 && dCap <= 65000, `300s Retry-After 在 cap=60s 时应封顶约 60s，实际 ${dCap}`);
console.log("PASS 2: Retry-After 冷却尊重与封顶计算正确");

// 2. 官方优先：next() 返回 { kind: 'retry' } 时官方全权处理，本插件不插手
{
  const clock = makeClock();
  const c = new AutoContinueController({ settings: { initialDelayMs: 1000, maxDelayMs: 4000 }, ...clock, log: () => {} });
  const sessionObj = { id: "s1", append: () => {} };
  const nextOfficialRetry = async () => ({ kind: "retry" });
  const r = await c.handle({ agent: { session: sessionObj }, turn: 1, step: 3, reason: cases[4][1], signal: { aborted: false } }, nextOfficialRetry);
  assert.deepEqual(r, { kind: "retry" });
  assert.equal(c.stats.inTurnRetries, 0, "官方已接管重试时插件轮内重试次数必须为 0");
  assert.equal(c.stats.officialHandled, 1);
  c.dispose();
  console.log("PASS 3: 官方 llm-retry 接管时不重复重试（official-first 去重有效）");
}

// 3. 官方放弃 521（Retry-After 超官方上限，next() 返回 { kind: 'continue' }）→ 插件补位重试并恢复
{
  const clock = makeClock();
  const events = [];
  const sessionObj = { header: { id: "s2" }, append: (t, d) => events.push([t, d]) };
  const c = new AutoContinueController({ settings: { maxInTurnRetries: 3, initialDelayMs: 5000, maxDelayMs: 20000 }, ...clock, log: () => {} });
  const payload = (reason) => ({ agent: { session: sessionObj }, turn: 1, step: 5, reason, signal: { aborted: false } });
  const p = c.handle(payload(cases[2][1]), async () => ({ kind: "continue" }));
  await clock.advance(0);
  await clock.advance(135000);
  const r = await p;
  assert.deepEqual(r, { kind: "retry" }, "官方放弃 521 后插件应返回 retry");
  assert.equal(events[0][0], "llm/retry");
  assert.equal(events[1][0], "llm/retry-started");
  await c.handle(payload({ kind: "completed" }), async () => ({ kind: "continue" }));
  assert.equal(c.stats.inTurnRecovered, 1);
  assert.equal(clock.pendingCount(), 0, "轮内恢复后不应有任何残留定时器");
  c.dispose();
  console.log("PASS 4: 官方因 Retry-After 跳过的 521 由插件轮内补位恢复成功，无残留计时器");
}

// 4. 轮内耗尽后不提前调度 followup，只有 turn/end 触发；且用官方空 content 断点续跑格式
{
  const clock = makeClock();
  const followed = [];
  const agent = { status: "idle", session: { id: "s3" }, followup: (m) => followed.push(m) };
  const c = new AutoContinueController({
    settings: { maxInTurnRetries: 2, initialDelayMs: 1000, maxDelayMs: 2000, followupMinDelayMs: 5000, followupMaxDelayMs: 8000 },
    ...clock, log: () => {}, findAgent: () => agent
  });
  const mkP = () => ({ agent, turn: 2, step: 1, reason: { kind: "error", failure: { code: "UNKNOWN", message: "terminated" } }, signal: { aborted: false } });
  for (let i = 0; i < 2; i++) {
    const p = c.handle(mkP(), async () => ({ kind: "continue" }));
    await clock.advance(0);
    await clock.advance(5000);
    assert.deepEqual(await p, { kind: "retry" });
  }
  const r3 = await c.handle(mkP(), async () => ({ kind: "continue" }));
  assert.deepEqual(r3, { kind: "continue" });
  assert.equal(clock.pendingCount(), 0, "turn/end 之前不能提前挂 followup 定时器");
  c.onSessionEvent({ id: "s3" }, { type: "turn/end", data: { reason: { kind: "error", error: { code: "UNKNOWN", message: "terminated" } } } });
  assert.equal(clock.pendingCount(), 1);
  await clock.advance(15000);
  assert.equal(followed.length, 1, "耗尽后整轮结束应自动续跑一次");
  assert.equal(followed[0].role, "user");
  assert.deepEqual(followed[0].content, [], "默认应发官方同款空 content 续跑消息");
  assert.equal(followed[0].source.kind, "user");
  assert.ok(followed[0].id);
  c.dispose();
  console.log("PASS 5: turn/end 时才触发兜底续跑，且消息格式与官方断点续跑一致（content: []）");
}

// 5. 手动停止 / 新消息 / 运行中立即取消待发续跑；401/欠费/模型配错永不触发
{
  const clock = makeClock();
  let followed = 0;
  const agent = { status: "idle", followup: () => { followed++; } };
  const c = new AutoContinueController({
    settings: { followupMinDelayMs: 5000, followupMaxDelayMs: 6000, autoContinueMaxTokens: true },
    ...clock, log: () => {}, findAgent: () => agent
  });
  const termReason = { kind: "error", error: { code: "UNKNOWN", message: "terminated" } };
  c.onSessionEvent({ id: "x1" }, { type: "turn/end", data: { reason: { kind: "aborted", reason: { kind: "user" } } } });
  assert.equal(clock.pendingCount(), 0);
  c.onSessionEvent({ id: "x2" }, { type: "turn/end", data: { reason: termReason } });
  assert.equal(clock.pendingCount(), 1);
  c.onSessionEvent({ id: "x2" }, { type: "user/message", data: {} });
  assert.equal(clock.pendingCount(), 0);
  c.onSessionEvent({ id: "x3" }, { type: "turn/end", data: { reason: termReason } });
  c.onAgentRunning({ session: { id: "x3" } });
  assert.equal(clock.pendingCount(), 0);
  for (const r of cases.slice(8, 11)) {
    c.onSessionEvent({ id: "perm" }, { type: "turn/end", data: { reason: { kind: "error", error: r[1].failure } } });
  }
  assert.equal(clock.pendingCount(), 0);
  c.onSessionEvent({ id: "mt" }, { type: "turn/end", data: { reason: { kind: "max-tokens" } } });
  assert.equal(clock.pendingCount(), 1);
  await clock.advance(10000);
  assert.equal(followed, 1, "max-tokens 截断应自动续写一次");
  c.dispose();
  console.log("PASS 6: 手动停止/新消息/运行中取消保护、永久错误屏蔽、max-tokens 自动续写全部正确");
}

// 6. 防循环上限：15 分钟内最多 maxFollowupsPerWindow 次
{
  const clock = makeClock();
  let followed = 0;
  const agent = { status: "idle", followup: () => { followed++; } };
  const c = new AutoContinueController({
    settings: { maxFollowupsPerWindow: 2, followupMinDelayMs: 1000, followupMaxDelayMs: 1500, inTurnRetry: false },
    ...clock, log: () => {}, findAgent: () => agent
  });
  const ev = { type: "turn/end", data: { reason: { kind: "error", error: { code: "NO_ADAPTER", message: "no adapter registered" } } } };
  for (let i = 0; i < 5; i++) {
    c.onSessionEvent({ id: "loop" }, ev);
    await clock.advance(5000);
  }
  assert.equal(followed, 2, `15 分钟内最多应触发 2 次续跑，实际 ${followed}`);
  c.dispose();
  console.log("PASS 7: 防死循环上限生效（5 次连续失败只触发 2 次自动续跑）");
}

console.log("\nALL dsh-auto-continue v1.1.0 unit tests PASSED!");

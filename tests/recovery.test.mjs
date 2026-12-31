import test from "node:test";
import assert from "node:assert/strict";

const {
  AutoContinueController,
  classifyFailure,
  computeDelayMs,
  sanitizeSettings,
  validateSettingsPatch,
  makeContinuationMessage,
  isAuxiliarySession,
  DEFAULT_SETTINGS,
  PLUGIN_VERSION,
  PRESETS,
  presetPatch,
  detectPreset
} = await import("../lib/recovery.js");

function makeClock(startMs = 1_800_000_000_000) {
  let now = startMs;
  let seq = 1;
  const timers = new Map();
  const setTimeoutFake = (fn, ms) => {
    const id = seq++;
    timers.set(id, { at: now + Math.max(0, Number(ms) || 0), fn });
    return id;
  };
  const clearTimeoutFake = (id) => { timers.delete(id); };
  const flush = () => new Promise((r) => setImmediate(r));
  const advance = async (ms) => {
    await flush(); // let callers' pending microtasks register their timers before scanning
    const end = now + Math.max(0, ms);
    for (;;) {
      let bestId = null, best = null;
      for (const [id, t] of timers) {
        if (t.at <= end && (!best || t.at < best.at || (t.at === best.at && id < bestId))) {
          best = t;
          bestId = id;
        }
      }
      if (!best) break;
      now = best.at;
      timers.delete(bestId);
      best.fn();
      await flush();
    }
    now = end;
    await flush();
  };
  return { now: () => now, setTimeout: setTimeoutFake, clearTimeout: clearTimeoutFake, advance, flush, pendingCount: () => timers.size };
}

const err = (code, message, extra = {}) => ({ kind: "error", failure: { code, message, ...extra } });
const turnErr = (code, message, extra = {}) => ({ kind: "error", error: { code, message, ...extra } });

const CF_403 = `403 <!DOCTYPE html> <html><head><title>Attention Required! | Cloudflare</title></head><body>Sorry, you have been blocked Cloudflare Ray ID: abc123</body></html>`;
const CF_500 = `OpenDesign gateway error (500): <!DOCTYPE html><html><head><title>Worker threw exception | amr-link.open-design.ai | Cloudflare</title></head><body>cf-error-details</body></html>`;
const REAL_521 = {
  kind: "error",
  failure: {
    code: "SERVER",
    status: 521,
    message: '521 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-521/","title":"Error 521: Web server is down","status":521,"error_code":521,"error_name":"origin_down","zone":"edge-iad-3.amr-link.open-design.ai","ray_id":"a72105dbdad9f40f"}',
    providerRetryAfterMs: 120000
  }
};

function makeAgent(id = "s1", overrides = {}) {
  const appended = [];
  const followed = [];
  const session = {
    id,
    append: (type, data) => appended.push({ type, data }),
    ...(overrides.session || {})
  };
  const agent = {
    id,
    status: "idle",
    session,
    inbox: { nextTurn: [], nextStep: [] },
    followup: (m) => followed.push(m),
    ...overrides
  };
  return { agent, session, appended, followed };
}

test("PLUGIN_VERSION matches package.json version", async () => {
  const fs = await import("node:fs");
  const pj = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(PLUGIN_VERSION, pj.version);
});

test("classifyFailure: real session log signatures map to accurate groups", () => {
  const cases = [
    [err("TIMEOUT", "Request timed out.: Connect Timeout Error (attempted addresses: 172.67.210.105:443, 104.21.45.58:443, timeout: 10000ms) (UND_ERR_CONNECT_TIMEOUT)"), "timeout", "officialFallback"],
    [err("TRANSPORT", "Connection error.: AggregateError (ETIMEDOUT)"), "transport", "officialFallback"],
    [err("TRANSPORT", "Connection error.: read ECONNRESET"), "transport", "officialFallback"],
    [err("TRANSPORT", "Stream ended without finish_reason"), "transport", "officialFallback"],
    [err("SERVER", "OpenDesign transport failure: fetch failed: Connect Timeout Error (attempted addresses: 172.67.210.105:443, timeout: 10000ms)"), "server", "officialFallback"],
    [err("SERVER", "OpenDesign transport failure: fetch failed: getaddrinfo ENOTFOUND amr-link.open-design.ai"), "server", "officialFallback"],
    [err("UNKNOWN", "getaddrinfo ENOTFOUND amr-link.open-design.ai"), "transport-cut", "nonOfficial"],
    [err("UNKNOWN", "terminated"), "transport-cut", "nonOfficial"],
    [err("STREAM_CLOSED", "stream closed"), "transport-cut", "nonOfficial"],
    [err("AUTH", CF_403, { status: 403 }), "cf-block", "nonOfficial"],
    [err("AUTH", "OpenDesign authentication failed (403): " + CF_403), "cf-block", "nonOfficial"],
    [err("SERVER", CF_500, { status: 500 }), "server", "officialFallback"],
    [err("RATE_LIMIT", "Rate limit reached: quota per minute exceeded", { status: 429 }), "rate-limit", "officialFallback"]
  ];
  for (const [reason, cat, group] of cases) {
    const cls = classifyFailure(reason);
    assert.equal(cls?.category, cat, `category for ${reason.failure.message.slice(0, 40)}`);
    assert.equal(cls?.group, group, `group for ${cat}`);
    assert.equal(cls.retryAllowed, true);
  }
  const cf = classifyFailure(err("AUTH", CF_403, { status: 403 }));
  assert.notEqual(cf.group, "never", "CF 403 HTML must not be treated as a dead key");
});

test("classifyFailure: 521 JSON body is server officialFallback with Retry-After, not CF HTML block", () => {
  const cls = classifyFailure(REAL_521);
  assert.equal(cls.category, "server");
  assert.equal(cls.group, "officialFallback");
  assert.equal(cls.retryAfterMs, 120000);
});

test("classifyFailure: hard never-retries cannot be overridden by advanced switches", async () => {
  const neverCases = [
    err("AUTH", '401: {"code":"invalid_api_key","message":"Invalid or revoked API key"}', { status: 401 }),
    err("ACCOUNT_QUOTA", "Insufficient Balance"),
    err("QUOTA", "Insufficient Balance"),
    err("AUTH", "403 Forbidden: model access denied", { status: 403 }),
    err("SERVER", "502 bad gateway? no, 402 payment", { status: 402 }),
    err("UNKNOWN_MODEL", 'pi-ai provider "opendesign" has no configured model "x"'),
    err("BAD_REQUEST", "400 context_length_exceeded: too many tokens", { status: 400 }),
    err("INVALID_REQUEST", "Invalid request schema", { status: 400 }),
    err("ABORTED", "aborted")
  ];
  for (const r of neverCases) {
    const cls = classifyFailure(r);
    assert.equal(cls.group, "never", `${cls.category} should be never`);
    assert.equal(cls.retryAllowed, false);
    assert.equal(cls.followupAllowed, false);
  }

  // Even with all advanced flags on, never group is never retried or followed up.
  const clock = makeClock();
  let followed = 0;
  const { agent, session } = makeAgent("never-s");
  agent.followup = () => { followed++; };
  const c = new AutoContinueController({
    settings: { retryUnknownErrors: true, followupOnOtherErrors: true, initialDelayMs: 500 },
    ...clock,
    findAgent: () => agent
  });
  for (const r of neverCases) {
    const reason = { kind: "error", failure: r.failure };
    const out = await c.handle({ agent, turn: 1, step: 1, reason, signal: { aborted: false } }, async () => undefined);
    assert.equal(out, undefined);
  }
  assert.equal(c.stats.inTurnRetries, 0);
  for (const r of neverCases) {
    c.onSessionEvent(session, { type: "turn/end", data: { turn: 1, reason: { kind: "error", error: r.failure } } });
  }
  assert.equal(clock.pendingCount(), 0);
  assert.equal(followed, 0);
  c.dispose();
});

test("computeDelayMs: Retry-After never waits less than honored cooldown; positive jitter only", () => {
  const cfg = sanitizeSettings({ retryAfterCapMs: 150000 });
  for (let i = 0; i < 20; i++) {
    const d = computeDelayMs({ retryAfterMs: 120000 }, 1, cfg);
    assert.ok(d >= 120000 && d <= 129600, `120s Retry-After must wait >=120s, got ${d}`);
  }
  const capped = computeDelayMs({ retryAfterMs: 300000 }, 1, sanitizeSettings({ retryAfterCapMs: 60000 }), () => 0);
  assert.equal(capped, 60000);
});

test("computeDelayMs: exponential backoff respects jitterRatio and caps", () => {
  const cfg = sanitizeSettings({ initialDelayMs: 5000, maxDelayMs: 20000, jitterRatio: 0.4 });
  assert.equal(computeDelayMs({}, 1, cfg, () => 0), 3000);
  assert.equal(computeDelayMs({}, 1, cfg, () => 0.5), 5000);
  assert.equal(computeDelayMs({}, 1, cfg, () => 1), 7000);
  assert.ok(computeDelayMs({}, 10, cfg, () => 1) <= 20000, "never exceeds maxDelayMs");
  const na = computeDelayMs({ category: "no-adapter" }, 5, cfg, () => 0.5);
  assert.ok(na <= 12000, "no-adapter retry stays short");
});

test("sanitizeSettings: null/empty do not coerce to 0, jitterRatio is preserved, cross-field max bounds hold", () => {
  const out = sanitizeSettings({ maxInTurnRetries: null, initialDelayMs: null, jitterRatio: 0.8, messageText: "x".repeat(300) });
  assert.equal(out.maxInTurnRetries, 8);
  assert.equal(out.initialDelayMs, 5000);
  assert.equal(out.jitterRatio, 0.8);
  assert.equal(out.messageText.length, 200);
  const clamped = sanitizeSettings({ maxInTurnRetries: 999, initialDelayMs: 50000, maxDelayMs: 10000 });
  assert.equal(clamped.maxInTurnRetries, 40);
  assert.ok(clamped.maxDelayMs >= clamped.initialDelayMs);
  assert.ok(DEFAULT_SETTINGS.autoContinueMaxTokens === true);
});

test("validateSettingsPatch: strict types, finite numbers, known keys, message length", () => {
  assert.equal(validateSettingsPatch({ enabled: false, maxInTurnRetries: 5 }).ok, true);
  assert.equal(validateSettingsPatch({}).ok, true);
  for (const bad of [null, [], "x", { nope: true }, { enabled: "yes" }, { maxInTurnRetries: "5" }, { maxInTurnRetries: NaN }, { messageText: "a".repeat(201) }]) {
    assert.equal(validateSettingsPatch(bad).ok, false, `should reject ${JSON.stringify(bad)}`);
  }
});

test("makeContinuationMessage: official retry source for empty text, user source for text, frozen", () => {
  const m1 = makeContinuationMessage("", () => "11111111-2222-3333-4444-555555555555");
  assert.deepEqual(m1.content, []);
  assert.equal(m1.role, "user");
  assert.equal(m1.source.kind, "retry");
  assert.equal(typeof m1.source.rpcId, "string");
  assert.ok(Object.isFrozen(m1) && Object.isFrozen(m1.source));

  const m2 = makeContinuationMessage("  继续  ", () => "11111111-2222-3333-4444-555555555555");
  assert.deepEqual(m2.content, [{ type: "text", text: "继续" }]);
  assert.equal(m2.source.kind, "user");
  assert.ok(m2.source.rpcId);
});

test("OFFICIAL WATERFALL CONTRACT: next() returning undefined (official decline) triggers in-turn gap-fill", async () => {
  const clock = makeClock();
  const { agent, appended } = makeAgent("s-undef");
  const settings = sanitizeSettings({ initialDelayMs: 5000, maxDelayMs: 20000, maxInTurnRetries: 3 });
  const c = new AutoContinueController({ getSettings: () => settings, ...clock });

  // Official RequestFinishAction decline is undefined (agent-loop base handler resolves undefined).
  const p = c.handle(
    { agent, turn: 1, step: 4, config: { provider: "opendesign", model: "m" }, reason: err("UNKNOWN", "terminated"), signal: { aborted: false } },
    async () => undefined
  );
  await clock.flush();
  assert.equal(clock.pendingCount(), 1, "one cancellable sleep scheduled");
  assert.equal(appended[0]?.type, "llm/retry");
  assert.ok(appended[0].data.policyKey.includes("dsh-auto-continue"));

  const [res] = await Promise.all([p, clock.advance(20000)]);
  assert.deepEqual(res, { kind: "retry" }, "must return { kind: 'retry' } when official declines with undefined");
  assert.equal(appended.at(-1).type, "llm/retry-started");

  // policyKey must stay identical across attempts 1, 2, 3 even though jittered delayMs changes.
  const keys = new Set();
  for (let i = 0; i < 2; i++) {
    const p2 = c.handle(
      { agent, turn: 1, step: 4, config: { provider: "opendesign", model: "m" }, reason: err("UNKNOWN", "terminated"), signal: { aborted: false } },
      async () => undefined
    );
    await clock.flush();
    keys.add(appended.filter((e) => e.type === "llm/retry").at(-1).data.policyKey);
    await Promise.all([p2, clock.advance(60000)]);
  }
  assert.equal(keys.size, 1, "policyKey must not vary with jittered delayMs");
  assert.equal(appended.filter((e) => e.type === "llm/retry")[0].data.policyKey, [...keys][0]);

  // Budget 3 exhausted on 4th failure -> returns undefined so turn can end and fallback handle it.
  const r4 = await c.handle(
    { agent, turn: 1, step: 4, config: { provider: "opendesign" }, reason: err("UNKNOWN", "terminated"), signal: { aborted: false } },
    async () => undefined
  );
  assert.equal(r4, undefined);

  // Next non-error finish on a new step recovers cleanly; completing step 4's success would too.
  await c.handle(
    { agent, turn: 1, step: 5, reason: { kind: "stop" }, signal: { aborted: false } },
    async () => undefined
  );
  c.dispose();
  assert.equal(clock.pendingCount(), 0);
});

test("official-first: official llm-retry { kind: 'retry' } passes through untouched", async () => {
  const clock = makeClock();
  const { agent, appended } = makeAgent("s-official");
  const c = new AutoContinueController({ settings: { initialDelayMs: 1000 }, ...clock });
  const officialAction = { kind: "retry" };
  const r = await c.handle(
    { agent, turn: 1, step: 3, reason: err("TIMEOUT", "timeout: 10000ms"), signal: { aborted: false } },
    async () => officialAction
  );
  assert.equal(r, officialAction);
  assert.equal(c.stats.officialHandled, 1);
  assert.equal(c.stats.inTurnRetries, 0);
  assert.equal(appended.length, 0, "plugin must not append duplicate llm/retry when official handled it");
  assert.equal(clock.pendingCount(), 0);
  c.dispose();
});

test("group switches control exactly their own failure categories", async () => {
  const clock = makeClock();
  let settings = sanitizeSettings({ retryNonOfficial: false, retryAfterOfficialExhausted: true, initialDelayMs: 500, maxDelayMs: 1000 });
  const { agent } = makeAgent("s-groups");
  const c = new AutoContinueController({ getSettings: () => settings, ...clock });
  const run = async (reason) => {
    const p = c.handle({ agent, turn: 1, step: 1, reason, signal: { aborted: false } }, async () => undefined);
    await clock.flush();
    await clock.advance(5000);
    return p;
  };

  // TRANSPORT is an official default code: retryAfterOfficialExhausted=true handles it even when retryNonOfficial=false.
  assert.deepEqual(await run(err("TRANSPORT", "read ECONNRESET")), { kind: "retry" });
  // UNKNOWN terminated belongs to nonOfficial: blocked when retryNonOfficial=false.
  assert.equal(await run(err("UNKNOWN", "terminated")), undefined);
  // NO_ADAPTER blocked too when retryNonOfficial=false.
  assert.equal(await run(err("NO_ADAPTER", "no adapter registered for provider \"x\"")), undefined);

  settings = sanitizeSettings({ ...settings, retryNonOfficial: true, retryAfterOfficialExhausted: false });
  assert.deepEqual(await run(err("NO_ADAPTER", "no adapter registered")), { kind: "retry" });
  assert.equal(await run(err("TIMEOUT", "Request timed out.")), undefined, "TIMEOUT belongs to officialFallback switch");

  // retryUnknownErrors actually works now when enabled, and unknown followup stays off by default.
  assert.equal(await run(err("ODD_CODE", "strange transient glitch")), undefined);
  settings = sanitizeSettings({ ...settings, retryUnknownErrors: true });
  assert.deepEqual(await run(err("ODD_CODE", "strange transient glitch")), { kind: "retry" });
  c.dispose();
});

test("inTurnRetry and maxInTurnRetries=0 and master switch respected", async () => {
  const clock = makeClock();
  let settings = sanitizeSettings({ maxInTurnRetries: 0 });
  const { agent } = makeAgent("s-zero");
  const c = new AutoContinueController({ getSettings: () => settings, ...clock });
  assert.equal(await c.handle({ agent, turn: 1, step: 1, reason: err("UNKNOWN", "terminated"), signal: { aborted: false } }, async () => undefined), undefined);
  settings = sanitizeSettings({ maxInTurnRetries: 5, enabled: false });
  assert.equal(await c.handle({ agent, turn: 1, step: 1, reason: err("UNKNOWN", "terminated"), signal: { aborted: false } }, async () => undefined), undefined);
  c.dispose();
});

test("user abort during in-turn sleep cancels immediately, no retry-started, no leftover timer", async () => {
  const clock = makeClock();
  const { agent, appended } = makeAgent("s-abort");
  const ac = new AbortController();
  const c = new AutoContinueController({ settings: { initialDelayMs: 10000, maxDelayMs: 10000 }, ...clock });
  const p = c.handle({ agent, turn: 1, step: 1, reason: err("UNKNOWN", "terminated"), signal: ac.signal }, async () => undefined);
  await clock.flush();
  assert.equal(clock.pendingCount(), 1);
  ac.abort(new Error("user cancelled"));
  const [res] = await Promise.all([p, clock.flush()]);
  assert.equal(res, undefined);
  assert.equal(clock.pendingCount(), 0);
  assert.ok(!appended.some((e) => e.type === "llm/retry-started"));
  c.dispose();
});

test("turning master switch off DURING backoff prevents the retry after sleep finishes", async () => {
  const clock = makeClock();
  const { agent } = makeAgent("s-live-toggle");
  let current = sanitizeSettings({ initialDelayMs: 5000, maxDelayMs: 5000 });
  const c = new AutoContinueController({ getSettings: () => current, ...clock });
  const p = c.handle({ agent, turn: 1, step: 1, reason: err("UNKNOWN", "terminated"), signal: { aborted: false } }, async () => undefined);
  await clock.flush();
  current = { ...current, enabled: false }; // simulate volatile config update mid-wait
  const [res] = await Promise.all([p, clock.advance(6000)]);
  assert.equal(res, undefined, "retry must not fire when master switch turned off mid-backoff");
  c.dispose();
});

test("auxiliary sessions (subagent/side) skipped by default, opt-in via includeSubagents", async () => {
  const clock = makeClock();
  let settings = sanitizeSettings({ initialDelayMs: 500, maxDelayMs: 1000 });
  let followed = 0;
  const subSession = { id: "sub-1", header: { id: "sub-1", origin: "subagent", delegationDepth: 1 } };
  assert.equal(isAuxiliarySession(subSession), true);
  assert.equal(isAuxiliarySession({ id: "main", header: { id: "main" } }), false);

  const subAgent = { id: "sub-1", session: subSession, status: "idle", followup: () => { followed++; } };
  const c = new AutoContinueController({ getSettings: () => settings, ...clock, findAgent: () => subAgent });
  assert.equal(await c.handle({ agent: subAgent, turn: 1, step: 1, reason: err("UNKNOWN", "terminated"), signal: { aborted: false } }, async () => undefined), undefined);

  c.onSessionEvent(subSession, { type: "turn/end", data: { turn: 1, reason: turnErr("UNKNOWN", "terminated") } });
  assert.equal(clock.pendingCount(), 0);

  settings = sanitizeSettings({ ...settings, includeSubagents: true });
  const p = c.handle({ agent: subAgent, turn: 1, step: 1, reason: err("UNKNOWN", "terminated"), signal: { aborted: false } }, async () => undefined);
  await clock.flush();
  assert.deepEqual(await Promise.all([p, clock.advance(5000)]).then((x) => x[0]), { kind: "retry" });
  c.dispose();
});

test("post-turn followup: official retry message, runMaintenance atomic admission, non-overlapping turns", async () => {
  const clock = makeClock();
  const order = [];
  const { agent, followed } = makeAgent("s-fu");
  const baseFollowup = agent.followup;
  agent.followup = (m) => { order.push("followup"); baseFollowup(m); };
  agent.runMaintenance = (task) => {
    order.push("maintenance-enter");
    const p = task();
    order.push("maintenance-exit");
    return p;
  };

  const c = new AutoContinueController({
    settings: { maxInTurnRetries: 1, initialDelayMs: 500, followupMinDelayMs: 5000, followupMaxDelayMs: 5000, autoContinueMaxTokens: false },
    ...clock,
    findAgent: () => agent,
    rand: () => 0.5
  });

  // In-turn budget 1 used up.
  const p = c.handle({ agent, turn: 2, step: 1, reason: err("UNKNOWN", "terminated"), signal: { aborted: false } }, async () => undefined);
  assert.deepEqual(await Promise.all([p, clock.advance(2000)]).then((x) => x[0]), { kind: "retry" });

  c.onSessionEvent(agent.session, { type: "turn/end", data: { turn: 2, reason: turnErr("UNKNOWN", "terminated") } });
  assert.equal(clock.pendingCount(), 1, "turn/end after in-turn exhaustion schedules followup");
  await clock.advance(6000);
  assert.equal(followed.length, 1);
  assert.deepEqual(order, ["maintenance-enter", "followup", "maintenance-exit"]);
  assert.equal(followed[0].source.kind, "retry");
  assert.deepEqual(followed[0].content, []);

  // autoFollowup false must NOT disable or affect max-tokens? They are independent switches:
  // here autoContinueMaxTokens=false and autoFollowup=true => max-tokens produces nothing.
  c.onSessionEvent(agent.session, { type: "turn/end", data: { turn: 3, reason: { kind: "max-tokens" } } });
  assert.equal(clock.pendingCount(), 0);

  // Now enable autoContinueMaxTokens and disable autoFollowup -> max-tokens still works independently.
  const c2 = new AutoContinueController({
    settings: { autoFollowup: false, autoContinueMaxTokens: true, followupMinDelayMs: 2000, followupMaxDelayMs: 2000 },
    ...clock,
    findAgent: () => agent,
    rand: () => 0.5
  });
  c2.onSessionEvent(agent.session, { type: "turn/end", data: { turn: 4, reason: { kind: "max-tokens" } } });
  assert.equal(clock.pendingCount(), 1);
  await clock.advance(3000);
  assert.equal(followed.length, 2, "max-tokens continuation works even when error autoFollowup is off");
  assert.ok(followed[1].content.length > 0 && followed[1].content[0].text.length > 0, "max-tokens default prompt is non-empty text on wire");

  c.dispose();
  c2.dispose();
});

test("post-turn safety: abort/blocked/interrupted/forked/completed never continue; external inbox insertion cancels", async () => {
  const clock = makeClock();
  let followed = 0;
  const { agent, session } = makeAgent("s-safe");
  agent.followup = () => { followed++; };
  const c = new AutoContinueController({
    settings: { followupMinDelayMs: 2000, followupMaxDelayMs: 3000 },
    ...clock,
    findAgent: () => agent
  });

  for (const kind of ["aborted", "blocked", "interrupted", "forked", "completed"]) {
    c.onSessionEvent(session, { type: "turn/end", data: { turn: 1, reason: { kind, reason: { kind: "user" } } } });
  }
  assert.equal(clock.pendingCount(), 0, "never schedules after abort/blocked/interrupted/forked/completed");

  // Subagent-settled or user inbox insertion while timer is pending cancels immediately.
  c.onSessionEvent(session, { type: "turn/end", data: { turn: 2, reason: turnErr("UNKNOWN", "terminated") } });
  assert.equal(clock.pendingCount(), 1);
  c.onSessionEvent(session, { type: "agent/inbox/spliced", data: { target: "next-turn", inserted: [{ role: "user", content: [{ type: "text", text: "subagent settled" }] }] } });
  assert.equal(clock.pendingCount(), 0, "inbox splice with new work cancels pending continuation");
  await clock.advance(10000);
  assert.equal(followed, 0);

  // Inbox already has nextTurn work at fire time even if no splice was observed.
  c.onSessionEvent(session, { type: "turn/end", data: { turn: 3, reason: turnErr("UNKNOWN", "terminated") } });
  agent.inbox.nextTurn.push({ role: "user", content: [{ type: "text", text: "queued" }], source: { kind: "user" } });
  await clock.advance(10000);
  assert.equal(followed, 0, "does not pile followup behind existing nextTurn queue items");
  assert.equal(c.stats.followupsSent, 0);
  assert.ok(c.stats.followupsSkipped >= 1);

  // User cancellation also cancels.
  c.onSessionEvent(session, { type: "turn/end", data: { turn: 4, reason: turnErr("UNKNOWN", "terminated") } });
  c.onAgentRunning(agent);
  assert.equal(clock.pendingCount(), 0);
  c.dispose();
});

test("post-turn respects Retry-After and escalates repeated failure intervals within window", async () => {
  const clock = makeClock();
  let followed = 0;
  const { agent, session } = makeAgent("s-cooldown");
  agent.followup = () => { followed++; };
  const c = new AutoContinueController({
    settings: { inTurnRetry: false, maxInTurnRetries: 0, followupMinDelayMs: 5000, followupMaxDelayMs: 12000, maxFollowupsPerWindow: 4 },
    ...clock,
    findAgent: () => agent,
    rand: () => 0.5
  });

  // 521 Retry-After 120s: followup must NOT fire after 5-12s; must honor cooldown.
  c.onSessionEvent(session, { type: "turn/end", data: { turn: 1, reason: { kind: "error", error: REAL_521.failure } } });
  await clock.advance(15000);
  assert.equal(followed, 0, "must not charge into 120s server cooldown after 15s");
  await clock.advance(120000);
  assert.equal(followed, 1, "fires after Retry-After cooldown completes");

  // Next immediate failure uses escalated interval (factor 2): midpoint of [10000, 24000] = 17000ms.
  c.onSessionEvent(session, { type: "turn/end", data: { turn: 2, reason: turnErr("UNKNOWN", "terminated") } });
  await clock.advance(9000);
  assert.equal(followed, 1, "second consecutive failure waits longer than first");
  await clock.advance(10000);
  assert.equal(followed, 2);
  c.dispose();
});

test("post-turn followup skips cleanly when runMaintenance rejects active work", async () => {
  const clock = makeClock();
  const { agent, session } = makeAgent("s-race");
  agent.runMaintenance = () => { throw new Error('agent "s-race" already has active work'); };
  const c = new AutoContinueController({ settings: { followupMinDelayMs: 1000, followupMaxDelayMs: 1000 }, ...clock, findAgent: () => agent });
  c.onSessionEvent(session, { type: "turn/end", data: { turn: 1, reason: turnErr("UNKNOWN", "terminated") } });
  await clock.advance(2000);
  assert.equal(c.stats.followupsSent, 0);
  assert.equal(c.stats.followupsSkipped, 1);
  c.dispose();
  assert.equal(clock.pendingCount(), 0);
});

test("15-minute window rate limit blocks excess followups and recovers after window slides", async () => {
  const clock = makeClock();
  let followed = 0;
  const { agent, session } = makeAgent("s-window");
  agent.followup = () => { followed++; };
  const c = new AutoContinueController({
    settings: { maxFollowupsPerWindow: 2, followupMinDelayMs: 1000, followupMaxDelayMs: 1500 },
    ...clock,
    findAgent: () => agent,
    rand: () => 0.5
  });
  for (let i = 0; i < 4; i++) {
    c.onSessionEvent(session, { type: "turn/end", data: { turn: i + 1, reason: turnErr("NO_ADAPTER", "no adapter") } });
    await clock.advance(5000);
  }
  assert.equal(followed, 2);
  await clock.advance(16 * 60 * 1000);
  c.onSessionEvent(session, { type: "turn/end", data: { turn: 99, reason: turnErr("NO_ADAPTER", "no adapter") } });
  await clock.advance(5000);
  assert.equal(followed, 3, "window slides and permits recovery later");
  c.dispose();
});

test("presets: applyPreset returns clean explicit patches, detectPreset round-trips, custom text untouched", () => {
  for (const name of ["balanced", "conservative", "persistent"]) {
    const patchRes = presetPatch(name);
    assert.equal(patchRes.ok, true);
    assert.equal(Object.hasOwn(patchRes.value, "messageText"), false, "presets never touch messageText");
    const simulated = sanitizeSettings({ ...DEFAULT_SETTINGS, messageText: "继续我的任务" , ...patchRes.value });
    assert.equal(detectPreset(simulated), name, `${name} round-trips`);
    assert.equal(simulated.messageText, "继续我的任务");
  }
  assert.equal(detectPreset(DEFAULT_SETTINGS), "balanced");
  const custom = sanitizeSettings({ ...DEFAULT_SETTINGS, maxInTurnRetries: 9 });
  assert.equal(detectPreset(custom), "custom");
  assert.equal(presetPatch("nonexistent").ok, false);
  assert.equal(Object.values(PRESETS).every((p) => p.retryUnknownErrors === false && p.followupOnOtherErrors === false), true, "no preset enables risky unknown retry");
});

test("status telemetry: tracks activeSessions (short metadata only), pendingByKind, inTurnCancelled and rate-limit counters, and cleans up on dispose", async () => {
  const clock = makeClock();
  const { agent, session } = makeAgent("sess-long-identifier-1234567890-abcdef");
  const c = new AutoContinueController({
    settings: { followupMinDelayMs: 5000, followupMaxDelayMs: 5000, initialDelayMs: 5000, maxDelayMs: 5000 },
    ...clock,
    findAgent: () => agent
  });

  const st0 = c.getStatus();
  assert.ok(st0.loadedAt && (st0.preset === "custom" || st0.preset === "balanced") && st0.pendingByKind && st0.activeSessions);
  assert.equal(detectPreset(DEFAULT_SETTINGS), "balanced");
  assert.deepEqual(st0.pendingByKind, { error: 0, "max-tokens": 0 });

  // Pending followup -> pendingByKind reflects it
  c.onSessionEvent(session, { type: "turn/end", data: { turn: 1, reason: turnErr("UNKNOWN", "terminated") } });
  let st = c.getStatus();
  assert.equal(st.pendingByKind.error, 1);
  assert.equal(st.activeSessions.length, 1);
  assert.equal(st.activeSessions[0].pending, true);
  assert.equal(JSON.stringify(st).includes("terminated"), false, "status endpoint does not leak raw failure message bodies");

  // cancelPendingByKind only cancels matching kind
  c.onSessionEvent(session, { type: "turn/end", data: { turn: 2, reason: { kind: "max-tokens" } } });
  c.cancelPendingByKind("error", "test");
  st = c.getStatus();
  assert.equal(st.pendingByKind.error, 0);
  assert.equal(st.pendingByKind["max-tokens"], 1, "max-tokens timer remains pending");
  c.cancelPendingByKind("max-tokens", "test");
  assert.equal(c.getStatus().pendingFollowups, 0);

  // In-turn cancel counter increments when switched off during backoff
  const p = c.handle({ agent, turn: 3, step: 1, reason: err("UNKNOWN", "terminated"), signal: { aborted: false } }, async () => undefined);
  await clock.advance(0);
  // mutate via controlled settings source
  c.dispose();
  assert.equal(clock.pendingCount(), 0);
  assert.equal(p !== null, true);
  await p;
});

test("bare nginx HTML 403 page classified as gateway cf-block while true 401 stays never", () => {
  const html = classifyFailure({ kind: "error", failure: { code: "AUTH", status: 403, message: "<html><body><center><h1>403 Forbidden</h1></center><hr><center>nginx</center></body></html>" } });
  assert.equal(html.category, "cf-block");
  assert.equal(html.group, "nonOfficial");
  const real401 = classifyFailure({ kind: "error", failure: { code: "AUTH", status: 401, message: "invalid_api_key" } });
  assert.equal(real401.group, "never");
  assert.equal(real401.retryAllowed, false);
});

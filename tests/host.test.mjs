import test from "node:test";
import assert from "node:assert/strict";

const { Config, apply, inject, name } = await import("../lib/index.js");
const { DEFAULT_SETTINGS } = await import("../lib/recovery.js");

function createHarness({ withEditor = true, userOverride = { autoContinueMaxTokens: false }, volatileRefs = true } = {}) {
  const handlers = new Map();
  const effects = [];
  const refs = {};
  const initial = { ...DEFAULT_SETTINGS, ...userOverride };
  for (const [k, v] of Object.entries(initial)) {
    refs[k] = volatileRefs ? { value: v, get() { return this.value; } } : v;
  }

  const rawEntry = { options: { id: "dsh-auto-continue", name: "dsh-auto-continue", config: { ...userOverride } }, fiber: {} };
  let savedRaw = { ...userOverride };
  const editorEdits = [];

  const editor = {
    entries: () => [rawEntry],
    async edit(entry, change) {
      assert.ok(this.entries().includes(entry), "entry must come from editor.entries() by reference");
      const next = change({ ...savedRaw }, {});
      savedRaw = next;
      editorEdits.push(next);
      for (const k of Object.keys(next)) {
        if (refs[k] && typeof refs[k] === "object" && typeof refs[k].get === "function") {
          refs[k].value = next[k];
        }
      }
    }
  };

  let route = null;
  const disposers = [];
  const makeSubCtx = (services) => {
    const sub = {
      ...ctx,
      ...services,
      get: (k) => services[k] ?? ctx.get(k),
      effect: (fn, label) => {
        const d = fn();
        if (typeof d === "function") disposers.push(d);
        return d;
      },
      inject: () => {}
    };
    return sub;
  };

  const ctx = {
    fiber: { entry: { options: { id: "different-wrapper-entry" } } }, // deliberately not the editor Entry instance
    logger: { info() {}, warn() {}, debug() {} },
    agents: { get: () => undefined },
    get: (service) => {
      if (service === "configEditor") return withEditor ? editor : undefined;
      if (service === "agents") return ctx.agents;
      if (service === "connection") return undefined;
      return undefined;
    },
    on: (event, fn) => {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event).push(fn);
      return () => {};
    },
    effect: (fn) => {
      const d = fn();
      if (typeof d === "function") disposers.push(d);
      return d;
    },
    inject: (deps, fn) => {
      if (deps.includes("connection")) {
        fn(makeSubCtx({
          connection: {
            fetch: {
              register: (r) => {
                route = r.fetch;
                return async () => {};
              }
            }
          }
        }));
      } else if (deps.includes("configEditor")) {
        if (withEditor) fn(makeSubCtx({ configEditor: editor }));
      }
    }
  };

  apply(ctx, refs);
  return {
    refs,
    handlers,
    editorEdits,
    getRoute: () => route,
    getSavedRaw: () => savedRaw,
    dispose: () => { for (const d of disposers) d(); }
  };
}

const postReq = (body, headers = { "content-type": "application/json" }) =>
  new Request("http://localhost/api/dsh-auto-continue/status", {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body)
  });

test("Host Config schema matches DEFAULT_SETTINGS keys and defaults", () => {
  assert.equal(name, "dsh-auto-continue");
  assert.ok(inject.includes("agents"));
  const parsed = Config({});
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    assert.ok(Object.hasOwn(parsed, key), `Config default output includes ${key}`);
    const val = parsed[key] && typeof parsed[key].get === "function" ? parsed[key].get() : parsed[key];
    assert.equal(val, DEFAULT_SETTINGS[key], `default matches for ${key}`);
  }
});

test("GET status works and reflects volatile ref updates without plugin restart", async () => {
  const h = createHarness({ volatileRefs: true });
  const route = h.getRoute();
  assert.equal(typeof route, "function");
  const r = await route(new Request("http://localhost/api/dsh-auto-continue/status"));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const body = await r.json();
  assert.equal(body.settings.enabled, true);
  assert.equal(body.settings.autoContinueMaxTokens, false, "user's autoContinueMaxTokens=false preserved");

  h.refs.maxInTurnRetries.value = 12; // simulate Loader volatile commit
  const body2 = await (await route(new Request("http://localhost/api/dsh-auto-continue/status"))).json();
  assert.equal(body2.settings.maxInTurnRetries, 12);
  h.dispose();
});

test("POST settings persists only known sanitized keys through configEditor and preserves unrelated user config", async () => {
  const h = createHarness({ userOverride: { autoContinueMaxTokens: false, unknownFutureField: "keep-me" } });
  const route = h.getRoute();

  const res = await route(postReq({ maxInTurnRetries: 999, jitterRatio: 0.25 }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.settings.maxInTurnRetries, 40, "clamped to documented max 40");
  assert.equal(body.settings.jitterRatio, 0.25);

  const saved = h.getSavedRaw();
  assert.equal(saved.autoContinueMaxTokens, false, "unrelated user override untouched");
  assert.equal(saved.unknownFutureField, "keep-me", "existing config fields not dropped by partial merge");
  assert.equal(saved.maxInTurnRetries, 40);
  assert.equal(saved.jitterRatio, 0.25);
  assert.equal(Object.hasOwn(saved, "enabled"), false, "untouched keys not copied into override");
  h.dispose();
});

test("POST validation rejects malformed input with exact HTTP status codes", async () => {
  const h = createHarness();
  const route = h.getRoute();

  assert.equal((await route(postReq({ unknownKey: 1 }))).status, 400);
  assert.equal((await route(postReq({ enabled: "yes" }))).status, 400);
  assert.equal((await route(postReq("not json"))).status, 400);
  assert.equal((await route(postReq([1, 2]))).status, 400);
  assert.equal((await route(postReq({ enabled: false }, { "content-type": "text/plain" }))).status, 415);
  assert.equal((await route(postReq("x".repeat(17000)))).status, 413);

  const putRes = await route(new Request("http://localhost/api/dsh-auto-continue/status", { method: "PUT" }));
  assert.equal(putRes.status, 405);
  assert.equal(putRes.headers.get("allow"), "GET, POST");
  h.dispose();
});

test("POST returns 503 cleanly when configEditor is unavailable", async () => {
  const h = createHarness({ withEditor: false });
  const res = await h.getRoute()(postReq({ enabled: false }));
  assert.equal(res.status, 503);
  h.dispose();
});

test("turning enabled=false via POST cancels pending followups and disables retries", async () => {
  const h = createHarness();
  const route = h.getRoute();
  const session = { id: "live-1", append() {} };
  const agent = { id: "live-1", session, status: "idle", inbox: { nextTurn: [], nextStep: [] }, followup() {} };

  const sessionHandler = h.handlers.get("session/event")[0];
  sessionHandler(session, { type: "turn/end", data: { turn: 1, reason: { kind: "error", error: { code: "UNKNOWN", message: "terminated" } } } });

  const off = await (await route(postReq({ enabled: false }))).json();
  assert.equal(off.settings.enabled, false);
  assert.equal(off.pendingFollowups, 0, "POST disable immediately clears pending followup timers");
  h.dispose();
});

test("POST preset applies explicit strategy fields while preserving messageText and non-included fields, and updates activeSessions", async () => {
  const h = createHarness({ userOverride: { messageText: "继续干活" } });
  const route = h.getRoute();

  const bad = await route(postReq({ preset: "not-a-preset" }));
  assert.equal(bad.status, 400);

  const res = await route(postReq({ preset: "conservative" }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.preset, "conservative");
  assert.equal(body.settings.autoFollowup, false, "conservative disables post-turn continuation");
  assert.equal(body.settings.maxInTurnRetries, 4);
  assert.equal(body.settings.messageText, "继续干活", "custom messageText preserved across preset apply");

  // Switch back to balanced with sibling override
  const res2 = await route(postReq({ preset: "balanced", maxInTurnRetries: 10 }));
  const body2 = await res2.json();
  assert.equal(body2.settings.maxInTurnRetries, 10);
  assert.equal(body2.preset, "custom", "sibling override makes preset resolve to custom");

  // Cancel specific kind when its switch is disabled via POST
  const session = { id: "kind-sess", append() {} };
  const sessionHandler = h.handlers.get("session/event")[0];
  sessionHandler(session, { type: "turn/end", data: { turn: 1, reason: { kind: "max-tokens" } } });
  const before = await (await route(new Request("http://localhost/api/dsh-auto-continue/status"))).json();
  assert.equal(before.pendingByKind["max-tokens"], 1);

  const afterDisable = await (await route(postReq({ autoContinueMaxTokens: false }))).json();
  assert.equal(afterDisable.pendingByKind["max-tokens"], 0, "turning off autoContinueMaxTokens immediately clears its timers");
  assert.equal(afterDisable.pendingByKind.error, 0);
  h.dispose();
});

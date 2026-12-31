# dsh-auto-continue

[简体中文](README.zh.md) | English

[![CI](https://github.com/buyaofangqi/dsh-auto-continue/actions/workflows/ci.yml/badge.svg)](https://github.com/buyaofangqi/dsh-auto-continue/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Version](https://img.shields.io/badge/version-2.1.0-blue)

A resilience bundle for **DeepSeek Harness (DSH)** that keeps model tasks moving after transient upstream failures — without modifying any official or third-party files, and **without duplicating `@deepseek-ai/dsh-llm-retry`**.

It acts strictly in the gaps official `llm-retry` leaves behind:

1. **Official first:** always calls `await next()` on the official `agent/request-finish` waterfall. If official retry (or any downstream plugin) returns `{ kind: "retry" }`, it is passed through untouched.
2. **In-turn gap-fill:** when official declines (`undefined`) — because the code is not in `retryableCodes`, `Retry-After` exceeds official `maxDelayMs`, or the official retry budget is exhausted — retries the failed step **inside the open turn** with cancellable backoff. **No messages are inserted into the chat.**
3. **Guarded post-turn continuation:** only if the turn still ends in failure does it schedule a post-turn continuation via `agent.followup(...)`, using official `agent.runMaintenance(...)` atomic admission and inbox checks.

![Model auto continue recovery pipeline](docs/preview.svg)

---

## Installation

> **Supply-chain warning — read before installing by package name**
> The unscoped npm package `dsh-auto-continue` on `registry.npmjs.org` is **already owned by an unrelated third party**. Also on dsh.so, the bare artifact slug `dsh-auto-continue` belongs to a different author's project. Do **not** run `dsh plugin add dsh-auto-continue` from npm. Install from this repository (`buyaofangqi/dsh-auto-continue`)'s **GitHub Releases** instead.

### Option A — Plugins UI (Desktop / Web GUI)

1. Open **Settings → Plugins → Add plugin**.
2. Paste a pinned spec (release `.tgz` URL recommended):
   - Release tarball: `https://github.com/buyaofangqi/dsh-auto-continue/releases/download/v2.1.0/dsh-auto-continue-2.1.0.tgz`
   - Git tag: `github:buyaofangqi/dsh-auto-continue#v2.1.0`
3. Confirm and enable the bundle. Upgrading from v2.0.x keeps your existing profile settings.

### Option B — Official CLI

```bash
# Standard default profile install (dsh plugin add ...)
dsh plugin add https://github.com/buyaofangqi/dsh-auto-continue/releases/download/v2.1.0/dsh-auto-continue-2.1.0.tgz

# Desktop profile explicitly (use web for a web profile)
dsh plugin --profile desktop add https://github.com/buyaofangqi/dsh-auto-continue/releases/download/v2.1.0/dsh-auto-continue-2.1.0.tgz

# Or from a Git tag
dsh plugin --profile desktop add github:buyaofangqi/dsh-auto-continue#v2.1.0
```

`dsh.bundle.patch` in `package.json` registers the row automatically into `dsh.profile.bundles`.

### Activate after installing into a running app

DSH composes bundle patches and client module manifests during profile recomposition. After installing:

- Open **Settings → Plugins**, toggle `dsh-auto-continue` **off and on** (`publishAndReload`), then reopen Settings; **or**
- Restart DeepSeek Harness once for the cleanest load of both host and client halves.

To uninstall: `dsh plugin --profile desktop remove dsh-auto-continue` or remove it on the Plugins page.

---

## What failures it handles (and what it never touches)

Verified against real session logs on DSH `0.4.0-rc.2`:

| Real-world symptom | Example code / message | Official `llm-retry` default | This plugin (default settings) |
| --- | --- | --- | --- |
| **TCP connect timeout** | `TIMEOUT`, `Connect Timeout Error (..., timeout: 10000ms) (UND_ERR_CONNECT_TIMEOUT)` | Retries 5 times with ~0.5–10s backoff, then gives up | Lets official finish first, then **in-turn gap-fill** up to `maxInTurnRetries` (default 8) with longer 5s→60s backoff |
| **5xx / origin down with long cooldown** | `SERVER`, HTTP `521` / `504` / `502` with `providerRetryAfterMs: 120000` | `Retry-After` above official `maxDelayMs` (default 10s) is **skipped immediately, 0 retries** | Honors `Retry-After` up to `retryAfterCapMs` (default 150s, never waiting less) and retries **in-turn** |
| **Gateway HTML 500 (Worker crash)** | `SERVER`, `500 ... Worker threw exception` HTML | Retries as `SERVER` up to 5 times | Official first; backs up in-turn after exhaustion |
| **Socket cuts & stream drops** | `UNKNOWN` / `STREAM_CLOSED` with `terminated`, `ECONNRESET`, `other side closed`, `Stream ended without finish_reason`, `ENOTFOUND` | `UNKNOWN` is not retried | Retries in-turn under `retryNonOfficial` |
| **Official-covered transport errors** | `TRANSPORT` `ECONNRESET` / `ETIMEDOUT`, `TIMEOUT` | Retried by official up to budget | Backed up only by `retryAfterOfficialExhausted` after official stops (groups never cross-contaminate) |
| **Cloudflare WAF HTML block** | `AUTH` / `403` HTML `Attention Required!` / `Sorry, you have been blocked` (UI displays all `AUTH` as "API key invalid") | `AUTH` not retried | Recognized by HTML markers as `cf-block`, retried in-turn under `retryNonOfficial` (never treats it as a dead key) |
| **Adapter reload race** | `NO_ADAPTER` `no adapter registered for provider ...` | Not retried by default | Short backoff (≤12s) in-turn under `retryNonOfficial` |
| **Output truncation** | `turn/end` `max-tokens` | Not an error; manual button has no continuation here | Auto-continues when `autoContinueMaxTokens` is on (independent of `autoFollowup`) |
| **Real permanent / user-intent endings** | True `401 invalid_api_key`, `402` / `ACCOUNT_QUOTA` / insufficient balance, non-CF `403`, `UNKNOWN_MODEL`, **context length exceeded**, deterministic `4xx`, explicit `ABORTED`, user/hook abort, `turn/end` `blocked` or `interrupted` or `forked` | Not retried | **Never retried or auto-followed up** (not even with advanced switches enabled) |

### Unclassified errors (opt-in only)

- `retryUnknownErrors` (default `false`): also tries in-turn retries for errors in the `unknown` group.
- `followupOnOtherErrors` (default `false`): also tries post-turn continuation for `unknown` group turn failures.
- Neither switch can ever override the `never` group (401/403/402/4xx, context overflow, unknown model, cancellation, blocks).

---

## Why you sometimes see `timeout: 10000ms` and `~1000ms` together

If your UI shows repeated "Request timed out" cards, there are two different numbers in play — they are easy to confuse:

1. **`timeout: 10000ms` (10 seconds) is a TCP connect timeout, not a model timeout.**
   - It comes from Node's HTTP client (undici) default connect timeout when `fetch` tries to open a TCP socket to the provider's IP (for example Cloudflare edge IPs).
   - Your provider `requestTimeoutMs` (e.g. 1,800,000 ms = 30 min) and stream idle timeout (e.g. 300,000 ms = 5 min) never get a chance to apply, because **the TCP connection was never established**.
2. **A ~`1000ms` number on a retry card is usually the backoff delay before the next attempt, not a 1-second timeout.**
   - Official `retryPolicy` defaults start at `initialDelayMs: 500` with exponential growth (`0.5s → 1s → 2s → 4s → 8s`) and ±10% jitter, so the 2nd retry often waits `~963–1080ms`.

And if you experience **repeated failed turns in a row**, check how many failed turns were started by:
- queued **subagent failure settlement notifications** (`subagent-settled` messages automatically wake a new turn when a child agent fails), plus
- blind follow-up timers from a recovery plugin opening new turns before the network recovers.

`v2.0.0` directly addresses the amplification loop: in-turn retries keep recovery **inside the failing turn**, followups respect server cooldowns, consecutive followups back off progressively, and any external inbox insertion cancels a pending timer.

### Honest limits — what this plugin cannot fix

- **Persistent network routing or packet loss between you and the provider.** Retrying bridges multi-second to few-minute outages, not a permanently unreachable route. If TCP connects consistently time out, a closer/better network route or a working proxy/relay for your network is the real fix (note: Node `fetch` connects directly unless configured to use a proxy).
- **An offline provider origin (`521 origin_down`) or broken gateway Worker.** It waits and retries politely without hammering, but only the provider can restore service.
- **A genuinely revoked API key (real `401`).** Update your key in provider settings — this plugin deliberately never masks real 401s.

---

## How continuation messages work

- **Failed turns with empty `messageText` (default):** sends `content: []` with `source: { kind: 'retry', rpcId }` — the exact format used by the official "continue generation" action. It renders as a compact continuation marker, not a blank user bubble.
- **Custom `messageText`:** sends `[{ type: 'text', text }]` with `source: { kind: 'user', rpcId }`.
- **`max-tokens` with empty `messageText`:** uses a short non-empty prompt (`"Continue from where you left off."`), because provider serializers omit empty user content blocks that follow an assistant message.
- **Atomic admission:** before sending, the timer re-checks live switches, session activity epoch, rate limits, and claims the idle agent via `agent.runMaintenance(...)`, verifying `agent.inbox` has no pending `nextTurn` items or queued user messages in `nextStep`.

---

## Settings UI (redesigned in v2.1.0)

Three surfaces backed by the same live config persisted via `configEditor` into your profile patch (`cordis.patch.yml`), with **all 18 fields volatile** (changes apply immediately without restarting):

1. **Settings → Model auto continue (`模型自动继续`)** — full dashboard in English or Chinese (follows DSH locale), built with official theme tokens only:
   - **Hero overview card**: pulsing live/paused dot badge, large master on/off button, and a live **three-layer pipeline diagram** (official handled → in-turn retries & recoveries → followups sent & pending).
   - **Three one-click presets**:
     - **Balanced (`balanced`, default)**: in-turn retry on (budget 8), post-turn error followup on, max-tokens auto-write on, 4 followups/15min, backoff 5s→60s.
     - **Conservative (`conservative`)**: in-turn retry on (budget 4, backoff 8s→90s, 180s Retry-After cap), **post-turn error followup OFF and max-tokens auto-write OFF**, 2 followups/15min. Best if you never want the plugin to start new turns.
     - **Persistent (`persistent`)**: in-turn budget 16, backoff 4s→90s, 180s Retry-After cap, 8 followups/15min, post-turn followups on.
     - Presets apply only strategy fields (`PRESET_KEYS`): they **never overwrite your `messageText`** and never turn on `retryUnknownErrors`, `followupOnOtherErrors`, or `includeSubagents`. Editing any preset field marks the preset badge as **Custom** (`detectPreset`).
   - **Tab 1 · Policy (`守护策略`)**: three role-grouped cards for Layer 2 in-turn retry, Layer 3 post-turn continuation, and pacing/backoff, plus a collapsible **Advanced** disclosure (subagent guard, unknown-error opt-ins, `messageText` editor with draft/commit semantics) and a persistent safety red-line footer.
   - **Tab 2 · Monitor (`运行实况`)**: 4 KPI stat cards, a **Recent active sessions** card (short ID, localized action, local time, pending badge — never raw error bodies), and a **filterable event stream** (`All / In-turn / Followup / Skip`).
   - **Clear error semantics**: load failures suggest reloading; save failures explicitly state *your edit was not written and previous settings remain active*.
2. **Composer dock pause pill (`conversation.composer.dock`)** — lightweight pill below the chat input showing guard state and pending count, with one-click pause/resume (optimistic UI, immediate cancellation of pending followups when pausing).
3. **Settings → Plugins → `dsh-auto-continue`** — bundle detail configuration view (`plugins.bundle.config`) with icon and official localized card description.

### Configuration reference

All 18 fields are editable in `Config` and via the custom panel:

| Field | Default | Range / type | Description |
| --- | --- | --- | --- |
| `enabled` | `true` | boolean | Master switch. Turning it off cancels pending followups immediately and prevents in-turn retries even mid-backoff. |
| `inTurnRetry` | `true` | boolean | Enable in-turn gap-fill retries after official declines. |
| `maxInTurnRetries` | `8` | int `0–40` | Max in-turn gap-fill retries per `(session, turn, step)`. `0` disables. |
| `retryNonOfficial` | `true` | boolean | Handle `cf-block`, `transport-cut` (`UNKNOWN`/`STREAM_CLOSED`), `no-adapter`. |
| `retryAfterOfficialExhausted` | `true` | boolean | Handle `officialFallback` (`timeout`, `server`, `transport`, `rate-limit`, `official-retryable`) after official declines. |
| `autoFollowup` | `true` | boolean | Post-turn continuation after recoverable `turn/end` `error`. Independent of `autoContinueMaxTokens`. |
| `autoContinueMaxTokens` | `true` | boolean | Post-turn continuation after `turn/end` `max-tokens`. Independent of `autoFollowup`. |
| `includeSubagents` | `false` | boolean | Also guard subagent and side sessions (`header.origin` `subagent`/`side` or `delegationDepth > 0`). Off by default. |
| `retryUnknownErrors` | `false` | boolean | Advanced: in-turn retry for `unknown` group errors (never group stays excluded). |
| `followupOnOtherErrors` | `false` | boolean | Advanced: post-turn continuation for `unknown` group turn errors (never group stays excluded). |
| `maxFollowupsPerWindow` | `4` | int `0–30` | Max automatic continuations per session in a rolling 15-minute window (`0` blocks all post-turn continuations, in-turn retries unaffected). |
| `initialDelayMs` | `5000` | int `500–60000` | Initial exponential backoff for in-turn retries (ms). |
| `maxDelayMs` | `60000` | int `1000–300000` | Per-retry backoff cap and post-turn escalation cap (ms). Raised to `initialDelayMs` if lower. |
| `jitterRatio` | `0.4` | number `0–1` | Symmetric jitter ratio for exponential backoff. |
| `retryAfterCapMs` | `150000` | int `5000–600000` | Upper cap on honored server `Retry-After` waits (ms). Default 150s covers `Retry-After: 120`. |
| `followupMinDelayMs` | `5000` | int `1000–60000` | Minimum base random delay for post-turn continuations (ms). |
| `followupMaxDelayMs` | `12000` | int `1500–120000` | Maximum base random delay for post-turn continuations (ms). |
| `messageText` | `""` | string (≤200 chars) | Continuation text; empty uses official empty retry for failures and a short prompt for max-tokens. |

---

## Privacy and security

- **Zero filesystem writes**, no install scripts, no `child_process`, no `eval`, no remote code loading.
- No telemetry or analytics endpoints. It sends model requests **only through your existing provider configuration** by triggering official DSH retry/followup APIs.
- Settings and status are served on `/api/dsh-auto-continue/status` through the host's authenticated `connection.fetch` route (bare unauthenticated requests are rejected by the host), protected by host origin checks, input validation and a 16 KiB body limit.
- In-memory counters and event history are process-local and bounded (last 50 events).

---

## Compatibility

- Tested on **DeepSeek Harness `0.4.0-rc.2`** (Desktop profile).
- `engines.dsh`: `>=0.3.0` (DSH evaluates this with `includePrerelease: true`).
- Node.js: `^22.19.0 || >=24.0.0`.

## Development

Requires Node.js ≥ 22.19.

```bash
npm ci
npm test            # 37 node:test suites: recovery state machine, presets, host/HTTP/configEditor, UI dictionaries & marketplace scanner
npm run check       # node --check on all lib files + tests
npm pack            # produces dsh-auto-continue-<version>.tgz
```

Layout:

- `lib/recovery.js` — pure failure classifier, backoff computation, and `AutoContinueController` (Node built-ins only).
- `lib/index.js` — Host entry: `Config` Schemastery schema (all fields `.volatile()`), official event wiring, `configEditor` persistence, authenticated HTTP route.
- `lib/client.js` — browser module (`window.__ModuleLoader__.load`), localized `settings.section`, `plugins.bundle.config` and `conversation.composer.dock` registrations.
- `locale/` — plugin display `meta.title` / `meta.description` / `meta.detail` in English and Chinese.
- `docs/` — single-image detail documents and preview illustration.
- `tests/` — offline deterministic tests with virtual clock (no network, no live model calls).


## dsh.so marketplace

- Market site: <https://www.dsh.so/zh/> · Official submission portal: <https://dsh.so/zh/submit> · Browse/search listings: <https://www.dsh.so/zh/artifacts/?q=dsh-auto-continue>
- This repository carries the `dsh-plugin` GitHub topic for automated topic indexing, and its releases were submitted through the official `POST /api/submit` inspector (server-side re-fetch, schema, `dsh.bundle` and security checks all returned `ok: true` on release `v2.0.1`).
- Per dsh.so policy, new entries first enter the backend review queue and are indexed into the public registry / CDN indexes (`https://cdn.dsh.so/plugins-index.zh.json` and `plugins-index.en.json`) after maintainer merge or scheduled topic indexing. Initial compatibility is `Declared` (`unverified`) until independently tested on specific DSH versions.
- Once listed, you can find it in the **dsh.so** website search and in the local **dsh-market-next** panel inside DSH (use the market panel's "Update data / Revalidate index" action to refresh its local index cache immediately).

## License

[MIT](LICENSE) © buyaofangqi

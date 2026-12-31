# dsh-auto-continue

[简体中文](README.zh.md) | English

A DeepSeek Harness (DSH) resilience plugin that keeps model tasks running smoothly across transient upstream failures — **without modifying any official or third-party plugin source code** and **without duplicating the built-in retry plugin**.

It recovers steps that fail because of:
- **Cloudflare WAF HTML blocks** (`Attention Required! | Cloudflare` / `Sorry, you have been blocked`) mislabeled by the client as `AUTH` "API key invalid" (when the real API key is still valid);
- **HTTP 521 / 504 / 5xx with large `Retry-After` hints** (e.g. `providerRetryAfterMs: 120000`) that official `dsh-llm-retry` skips completely because `Retry-After > maxDelayMs`;
- **Official retry budget exhaustion** on connect timeouts / 5xx after official `llm-retry` gives up;
- **Mid-stream socket cuts** (`terminated`, `ECONNRESET`, `EPIPE`, `UND_ERR_SOCKET`, etc.) mapped to non-retryable codes like `UNKNOWN`;
- **Adapter registration races** (`NO_ADAPTER` — "no adapter registered for provider ...") during plugin reload / provider hot-swap;
- **`max-tokens` output truncation** (model stopped mid-sentence because it hit the token cap).

## Design principles

1. **Official-first composition (no double retries)**: Registered on the official `agent/request-finish` waterfall alongside `@deepseek-ai/dsh-llm-retry`. Our handler **always calls `await next()` first**. If official `llm-retry` returns `{ kind: "retry" }`, we pass it straight through untouched (`officialHandled` stat). We only step in when official declines (`continue`).
2. **In-turn recovery before conversation continuation**: Preferred recovery returns `{ kind: "retry" }` inside the open turn (same mechanism as official `llm-retry`) with cancellable exponential backoff + jitter or capped `Retry-After` waiting. **No messages are inserted into the chat.**
3. **Post-turn fallback via official continuation**: If the turn still ends in failure, we listen on the official `session/event` bus for `turn/end` and call the official `agent.followup(...)` API. By default it sends **`content: []`** — the exact same empty-content generation-continuation message used by Harness's own "continue generation" button (`session-controller`), so no literal "继续"/"continue" bubble pollutes your history.
4. **Hard safety rails**:
   - Never auto-continues user-initiated stops (`aborted`) or forks (`forked`).
   - Never retries or auto-continues permanent failures: real `401 invalid_api_key`, quota/balance exhaustion (`ACCOUNT_QUOTA` / `Insufficient Balance`), or `UNKNOWN_MODEL`.
   - Cancels pending followups immediately if a new user message arrives, a new turn starts, the user aborts, or `agent.status !== "idle"`.
   - Rate-limited per session (`maxFollowupsPerWindow` per 15 minutes) and per step (`maxInTurnRetries`) to prevent loops.

## How it relates to official packages

| Mechanism | What official does | What this plugin adds |
| --- | --- | --- |
| `@deepseek-ai/dsh-llm-retry` | Retries configured `retryableCodes` up to `maxRetries` (default 5); gives up immediately when `providerRetryAfterMs > maxDelayMs` | Runs strictly **after** official declines. Honors `Retry-After` up to `retryAfterCapMs` (default 150s) and classifies error bodies (e.g. CF HTML vs real 401). |
| `@deepseek-ai/dsh-session-auto-resume` | Resumes sessions interrupted by **Host process restart/crash** | Handles **live model API/gateway/stream interruptions** inside a running session. Different concern, no overlap. |

## Installation

This package follows standard DSH bundle conventions (`dsh.bundle.patch`, `dsh.client` with slot/UI injects, `Config` schema export, `./client` export, `icon.svg`).

Using the official DSH CLI (registers `dsh.profile.bundles` automatically):

```bash
# From a local checkout or unpacked release
dsh plugin --profile desktop add /path/to/dsh-auto-continue

# From a packed tarball (npm pack)
dsh plugin --profile desktop add ./dsh-auto-continue-1.1.0.tgz

# From npm (once published)
dsh plugin --profile desktop add dsh-auto-continue
```

### Activating after install

DSH resolves bundles and client module manifests at boot. After installing into a running app:

1. Open **Settings → Plugins (设置 → 插件)**, find `dsh-auto-continue`, and toggle it **off then on**. Official `setBundleEnabled` runs `publishAndReload`, hot-mounting both the host row and client modules. Close and reopen the Settings window.
2. Or simply **restart DeepSeek Harness** once at a convenient time.

## Settings UI

Two official entry points, both backed by the same live config persisted via official `configEditor` into profile `cordis.patch.yml`:

- **Settings → 模型自动继续** (`settings.section` slot): toggles, retry budgets, max-tokens continuation, custom message text, plus live runtime statistics and the latest recovery event log.
- **Settings → Plugins → `dsh-auto-continue` → Config** (`Config` schema form + `plugins.bundle.config` slot).

### Configuration reference

| Field | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Master switch; turning off cancels all pending auto-continuations |
| `inTurnRetry` | `true` | Enable in-turn step retries (no chat messages inserted) |
| `maxInTurnRetries` | `8` | Max in-turn retries per failed step (0–40) |
| `retryNonOfficial` | `true` | Handle codes official ignores: CF 403 HTML, `terminated`/socket cuts, `NO_ADAPTER` |
| `retryAfterOfficialExhausted` | `true` | Step in on official-skipped or exhausted `SERVER`/`TIMEOUT`/`RATE_LIMIT` etc. (including `Retry-After` skips) |
| `retryUnknownErrors` | `false` | Also retry uncategorized errors in-turn (off by default) |
| `autoFollowup` | `true` | Post-turn fallback continuation for recoverable failures |
| `autoContinueMaxTokens` | `true` | Auto-continue when a turn ends with `max-tokens` |
| `followupOnOtherErrors` | `false` | Post-turn continuation for uncategorized errors (off by default) |
| `maxFollowupsPerWindow` | `4` | Max auto-followups per session per 15-minute window (1–30) |
| `initialDelayMs` / `maxDelayMs` | `5000` / `60000` | Exponential backoff bounds (ms) with jitter |
| `jitterRatio` | `0.4` | Backoff jitter ratio |
| `retryAfterCapMs` | `150000` | Cap on honored `Retry-After` (`providerRetryAfterMs`) waits (ms) |
| `followupMinDelayMs` / `followupMaxDelayMs` | `5000` / `12000` | Random delay range before post-turn continuation (ms) |
| `messageText` | `""` | Empty = official `content: []` continuation format (cleanest); or any prompt text such as `"继续"` |

## Development & tests

Requires Node.js >= 22. No test dependencies.

```bash
npm test          # runs tests/recovery.test.mjs (virtual clock, mocked agents)
npm pack          # produces a distributable .tgz for dsh plugin add
```

Layout:
- `lib/recovery.js` — pure recovery state machine, failure classifier, backoff computation (host-agnostic).
- `lib/index.js` — DSH host entry exporting `Config` (Schemastery), `apply`, `inject`, `name`; wires official events and local JSON status/config route.
- `lib/client.js` — browser half wrapped with `window.__ModuleLoader__.load`, `inject = ["slots"]`.
- `tests/recovery.test.mjs` — offline test suite.

## License

MIT

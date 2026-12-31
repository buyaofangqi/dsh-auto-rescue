# Changelog

All notable changes to `dsh-auto-rescue` are documented here. (Named `dsh-auto-continue` prior to v2.2.0.)

## [2.2.0] - 2026-12-31

- **Breaking rename**: package name, GitHub repository, bundle entry id, settings slot, locale namespace (`dshAutoRescue`), and API route (`/api/dsh-auto-rescue/status`) renamed to `dsh-auto-rescue` to avoid collision with unrelated third-party packages. Remove the legacy `dsh-auto-continue` plugin before installing `dsh-auto-rescue`.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.1.0] - 2026-12-31

### Added (new UI, presets and ergonomics)

- **Redesigned settings dashboard (`settings.section`) and bundle config view (`plugins.bundle.config`)**:
  - **Hero overview card**: pulsing live/paused status dot with a dedicated badge (connection/save errors no longer reuse the run-status badge), one-click master toggle, and a live **three-layer pipeline diagram** showing official-handled count → in-turn retries and recoveries → followups sent and currently pending.
  - **Three one-click strategy presets**: `balanced` (均衡守护), `conservative` (保守安静 — in-turn recovery only, post-turn continuations off), and `persistent` (持久攻坚 — higher in-turn budget and longer Retry-After tolerance). `detectPreset(settings)` automatically reports `custom` when fields are individually tuned, and applying a preset **never overwrites `messageText`** or enables `retryUnknownErrors` / `followupOnOtherErrors` / `includeSubagents`.
  - **Two clean tabs** instead of one long settings form:
    - `守护策略` (Policy): three role-grouped cards for Layer 2 in-turn retry, Layer 3 post-turn continuation, and rate-limit/backoff pacing, plus a collapsible `Advanced` disclosure for subagent guarding, unknown-error switches and `messageText`, and a persistent safety red-line notice.
    - `运行实况` (Monitor): 4 KPI stat cards (in-turn retries, recoveries, followups sent, permanent skips), a **Recent active sessions** card (short session ID, localized last action, local timestamp, pending badge — never raw failure message bodies), and a **filterable event stream** (`All / In-turn / Followup / Skip` chip filters).
  - **Ambient composer dock pill (`conversation.composer.dock`)**: an optional lightweight pill rendered below the message composer showing live guard status (active/paused) and pending continuation count, with a one-click pause/resume toggle that updates immediately via optimistic local state.
- **`POST /api/dsh-auto-rescue/status` accepts `{"preset": "balanced" | "conservative" | "persistent"}`** (combinable with explicit field overrides, validated and merged atomically through `configEditor`).
- **Richer status telemetry**: `getStatus()` now exposes `preset`, `pendingByKind` (`error` vs `max-tokens` pending timers), `activeSessions` (last 30 minutes of recovery activity, sorted by recency, capped by retention), and `stats.inTurnCancelled`.
- **Surgical timer cancellation**: turning off `autoFollowup`, `autoContinueMaxTokens`, or `enabled` immediately cancels only the matching pending continuation timers rather than leaving stale timers running until fire time.

### Fixed (additional core review findings)

- **Preset application isolated from text and advanced risk toggles**: `applyPreset` uses an explicit allowlist (`PRESET_KEYS`) of strategy fields, preventing preset changes from clobbering user prompt customization.
- **Structural UI rendering cleanup**: refactored deeply nested element construction into flat panel variables (`heroCard`, `tabBar`, `policyPanel`, `monitorPanel`) and verified DOM tree closure via `node --check` and UI structure tests (all `details` disclosures keep content outside `summary`).
- **Expanded offline test suite to 37 tests**: added preset round-trip/merge tests, `POST preset` HTTP integration tests, kind-specific timer cancellation tests, telemetry assertions, EN/ZH dictionary key & placeholder parity tests, and CSS token checks.

## [2.0.1] - 2026-12-31

### Improved (settings UX from independent review)

- Separated load/connectivity errors from save/validation errors: save failures now explicitly state that **the edit was not written and previous settings remain active**, and no longer suggest restarting/reinstalling the plugin. Non-JSON POST error bodies are handled gracefully instead of leaking a raw JSON parse error.
- Status badge now reflects only run/pause/loading state; connection or save errors display in their own `role="alert"` banner.
- Draft inputs track a `dirty` flag set only by user edits, so background polling updates never get overwritten by an untouched stale draft on blur, and a blur without edits never POSTs back old values.
- Added `aria-label` to all `role="switch"` toggles, `aria-live="polite"` status text with a brief localized "Saved and applied" confirmation, local-timezone event timestamps, and accurate empty-event wording.

## [2.0.0] - 2026-12-31

### Fixed (critical)

- **In-turn recovery never ran in production.** `handle()` returned early whenever `next()` resolved `undefined`, treating `undefined` as "do not handle". In DSH's `agent/request-finish` waterfall, `undefined` is precisely how official `llm-retry` and the loop's terminal handler report **"declined / not retried"**. The old unit tests hid this by mocking `next()` with a non-existent `{ kind: 'continue' }` decision. Tests now use the real contract and verify in-turn gap-fill fires when `next()` resolves `undefined`.
- **Duplicate/ineffective retry state keys.** `llm/retry` `policyKey` included per-attempt jittered `delayMs`, so every retry produced a different policy key and broke `llmRetry` projection accounting. `policyKey` is now a stable function of policy parameters only, and `retryId` is a fresh `randomUUID()` per chain.
- **Wrong continuation message source.** Empty continuation messages were sent as `source: { kind: 'user' }` with `content: []`, which rendered like a blank user bubble and failed `conversationContinuation` admission. Empty error continuations now use official `{ kind: 'retry', rpcId }` (rendered as the compact "continue generation" marker), and non-empty prompts use `{ kind: 'user', rpcId }`, deep-frozen like `createUserMessage`.
- **`retryUnknownErrors` was a dead switch.** `handle()` short-circuited on `cls.retryAllowed === false` before evaluating `retryUnknownErrors`, so unclassified errors could never be retried in-turn. Group permissions are now evaluated explicitly per stage (`inTurnGroupEnabled` / `followupGroupEnabled`).
- **`jitterRatio` was ignored and missing from `Config`.** `sanitizeSettings()` never read `jitterRatio` and `Config` did not declare it. Both are fixed and bounds-checked (`0..1`).
- **`Number(null)` turned cleared numeric config into `0`.** `sanitizeSettings()` coerced `null`/`""` to numbers; it now requires `typeof value === 'number'` and `Number.isFinite` strictly.

### Fixed (safety and concurrency)

- **Post-turn followups could race or pile up behind queued work.** Followup admission now uses official `agent.runMaintenance(...)` (atomic idle-phase claim) plus `agent.inbox` checks (`nextTurn` empty and no user messages in `nextStep`), matching `session-controller`.
- **Subagent failure notifications collided with auto-followup.** The plugin now observes `agent/inbox/spliced` with inserted items and cancels any pending followup timer immediately when external work (queued user prompt, steering, `subagent-settled` wake-up) enters the inbox, so a plugin timer never bundles behind or stacks on top of other wake-ups.
- **Repeated failures were retried too aggressively in followup.** Consecutive post-turn continuations inside the 15-minute window now escalate their delay (`1x -> 2x -> 4x ...`, capped at `maxDelayMs`) instead of hammering an unhealthy gateway every 5–12 seconds.
- **`Retry-After` cooldowns were violated.**
  - In-turn `Retry-After` jitter could be **negative** (`0.92x`), retrying a `120s` cooldown after `110.4s`. Jitter on honored cooldowns is now strictly positive (`1.00x` to `1.08x`, capped only by explicit user `retryAfterCapMs`).
  - Followup delays previously ignored `providerRetryAfterMs` entirely (so `521 Retry-After: 120` that reached `turn/end` was retried after 5–12s). Followup delays now never fire before the honored `Retry-After` cooldown.
- **Mid-backoff switch-off still retried.** If `enabled` or a category switch was turned off while an in-turn retry was sleeping, the retry still fired after the sleep. Live settings are now re-read after the wait.
- **Independent switches interfered with each other.**
  - Previously disabling `autoFollowup` also disabled `autoContinueMaxTokens`. They are now independent (`max-tokens` respects `enabled && autoContinueMaxTokens`; failed errors respect `enabled && autoFollowup`).
  - `retryNonOfficial` and `retryAfterOfficialExhausted` no longer cross-match official default codes (e.g. `TRANSPORT` socket cuts now stay in `officialFallback` while `UNKNOWN` `terminated` cuts go to `nonOfficial`).
  - Pending `max-tokens` timers check `autoContinueMaxTokens` at fire time instead of only `autoFollowup`.
- **Deterministic non-recoverable errors were only gated by soft defaults.** Context-window overflow, HTTP 401, non-Cloudflare HTTP 403, HTTP 402 / billing quota, unknown model, plain 4xx request rejections, explicit cancellation, and `turn/end` `blocked` / `interrupted` are now explicitly classified `never` and cannot be re-enabled by advanced switches. `QUOTA` with HTTP 429 or `Retry-After` is treated as rate limit, not billing.
- **Subagent and side sessions were auto-driven.** Sessions with `header.origin` `subagent` or `side` (or `delegationDepth > 0`) are no longer auto-retried or followed up by default. Opt-in setting `includeSubagents` added.
- **Per-turn retry counters and followup history maps could grow unbounded or linger after failed turns.** In-turn attempt state is now cleared on any `turn/end` with TTL/size pruning, and followup history/epoch maps are bounded.

### Improved (host integration, UI and packaging)

- **Safer config persistence.** `persistSettings` validates patches strictly (`400` on wrong types/unknown keys/overlong strings, `413` on bodies over 16 KiB, `415` on non-JSON content types, `405` with `Allow` header), picks entries from `configEditor.entries()` so `ConfigEditor.synchronize()` reference checks always pass, resolves `configEditor` dynamically, and writes inside `editor.edit` with an atomic per-key merge (preserving unrelated user config fields).
- **Removed runtime status file writes.** The plugin no longer writes `~/.dsh/dsh-auto-rescue/runtime-status.json`, needs no filesystem permissions, and leaves no stale PID/version beacon behind.
- **Internationalized settings UI and manifest metadata.**
  - Added `locale/en.json` and `locale/zh.json` with plain-text `meta.title`, `meta.description`, `meta.detail`, exported via `./locale/*.json`.
  - Added single-image detail guides `docs/DETAIL.md` and `docs/DETAIL.zh.md` plus a self-contained 640×360 text-free `docs/preview.svg`.
  - Settings panel and bundle config view now localize all visible strings through `ctx.locale` + slot `locale` namespace (`zh` / `en` with English fallback), including structured recovery events.
  - Fixed invalid CSS variables: only official theme tokens verified from `Theme.listTokens` are used (old code referenced non-existent `--dsw-alias-card-fill` and `--dsw-alias-state-business-primary`).
  - Fixed number inputs committing on every keystroke (typing `20` wrote `2` then `20`): inputs now keep local draft state and commit validated/clamped values on blur or Enter.
  - Polling pauses while the page is hidden and aborts in-flight requests on unmount.
  - Added missing controls for `includeSubagents`, `retryUnknownErrors`, `followupOnOtherErrors`, backoff timings and `jitterRatio`.
- **Icon.** Replaced the 64×64 blue tile with an original 36×36 transparent-background glyph following `artwork.md` (no embedded background tile, no scripts/styles/text).
- **Supply-chain safety in docs.** Removed instructions suggesting installation from the bare npm package name `dsh-auto-rescue`, which is **already owned by an unrelated third party on npm**. All documented installs pin GitHub Releases (`github:buyaofangqi/dsh-auto-rescue#v2.0.0` or the release `.tgz` URL).
- **Engineering and CI.** Replaced script-only tests with `node:test` suites covering recovery contracts, host `Config`/HTTP/configEditor integration, manifest/display rules, theme-token usage, and an offline port of `dsh.so`'s static scanner rules. Added GitHub Actions CI (Node 22.19 and 24) and tag-triggered Release packaging.

## [1.1.0] - 2026-12-30

Initial local-only version (baseline imported into Git history as `chore: import local dsh-auto-rescue v1.1.0 baseline`).

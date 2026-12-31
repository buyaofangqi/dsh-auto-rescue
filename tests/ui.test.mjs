import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const code = fs.readFileSync(path.join(ROOT, "lib/client.js"), "utf8");

function extractObjectLiteral(varName) {
  const start = code.indexOf(`const ${varName} = {`);
  assert.ok(start >= 0, `${varName} literal exists`);
  const open = code.indexOf("{", start);
  let depth = 0, inStr = null, esc = false;
  for (let i = open; i < code.length; i++) {
    const ch = code[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = ch; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        const literal = code.slice(open, i + 1);
        return Function(`"use strict"; return (${literal});`)();
      }
    }
  }
  throw new Error(`Could not parse ${varName}`);
}

test("client dictionaries: EN and ZH keys are identical and non-empty with balanced placeholders", () => {
  const EN = extractObjectLiteral("EN");
  const ZH = extractObjectLiteral("ZH");
  const enKeys = Object.keys(EN).sort();
  const zhKeys = Object.keys(ZH).sort();
  assert.deepEqual(enKeys, zhKeys, "EN and ZH must have identical key sets");

  for (const k of enKeys) {
    assert.equal(typeof EN[k], "string");
    assert.ok(EN[k].length > 0, `EN.${k} non-empty`);
    assert.equal(typeof ZH[k], "string");
    assert.ok(ZH[k].length > 0, `ZH.${k} non-empty`);
    const tokensOf = (s) => [...s.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
    assert.deepEqual(tokensOf(ZH[k]), tokensOf(EN[k]), `placeholder parity for key "${k}"`);
  }
});

test("client UI design: uses composer.dock ambient slot, theme tokens only, no innerHTML/eval/DOM queries", () => {
  assert.ok(code.includes('"conversation.composer.dock"'), "ambient composer dock toggle registered");
  assert.ok(code.includes('"settings.section"') && code.includes('"plugins.bundle.config"'), "settings and bundle config slots retained");
  assert.ok(!code.includes("dangerouslySetInnerHTML") && !code.includes("innerHTML"), "no raw HTML injection");
  assert.ok(!code.includes("document.querySelector") && !code.includes("document.createElement"), "no direct DOM manipulation");
  assert.ok(!/\beval\s*\(/.test(code), "no eval");

  const allowedTokens = new Set([
    "--dsw-alias-bg-base", "--dsw-alias-bg-layer-1", "--dsw-alias-bg-layer-2", "--dsw-alias-bg-overlay",
    "--dsw-alias-border-l1", "--dsw-alias-border-l2", "--dsw-alias-brand-primary",
    "--dsw-alias-label-primary", "--dsw-alias-label-secondary",
    "--dsw-alias-state-error-primary", "--dsw-alias-state-idle-primary",
    "--dsw-alias-state-success-primary", "--dsw-alias-state-warn-primary",
    "--dsw-specific-sidebar-fill", "--dsw-alias-button-primary-fill", "--dsw-alias-button-primary-hover", "--dsw-alias-label-primary-foreground"
  ]);
  const cssVars = new Set();
  for (const m of code.matchAll(/var\((--[a-zA-Z0-9-]+)/g)) {
    if (m[1].startsWith("--dac-")) continue;
    cssVars.add(m[1]);
  }
  for (const token of cssVars) {
    assert.ok(allowedTokens.has(token), `token ${token} must be an official Theme token`);
  }
});

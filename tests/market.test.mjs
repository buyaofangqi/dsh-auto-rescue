import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === ".git" || ent.name === "node_modules") continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else out.push(path.relative(ROOT, full).split(path.sep).join("/"));
  }
  return out;
}

test("package manifest meets DSH bundle and dsh.so marketplace schema requirements", () => {
  assert.match(pkg.name, /^[a-z0-9]+(-[a-z0-9]+)*$/, "package name kebab-case");
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.license, "MIT");
  assert.ok(pkg.dsh?.bundle?.patch, "dsh.bundle.patch declared (required by dsh.so and DSH 0.2.0+)");
  assert.ok(pkg.dsh?.client, "dsh.client declared for settings UI");
  assert.equal(pkg.icon, "./icon.svg");
  assert.ok(typeof pkg.engines?.dsh === "string" && pkg.engines.dsh.trim().length > 0);
  assert.ok(pkg.engines.dsh.includes(">=0.3.0"));

  for (const scriptName of ["preinstall", "install", "postinstall", "prepare"]) {
    assert.equal(pkg.scripts?.[scriptName], undefined, `no install lifecycle script ${scriptName}`);
  }

  const patchPath = path.join(ROOT, pkg.dsh.bundle.patch);
  assert.ok(fs.existsSync(patchPath), "cordis.patch.yml exists");

  for (const exp of [".", "./client", "./icon", "./package.json", "./locale/*.json"]) {
    assert.ok(pkg.exports[exp], `export ${exp} present`);
  }
  for (const f of ["lib", "locale", "docs", "cordis.patch.yml", "icon.svg", "README.md", "README.zh.md", "CHANGELOG.md", "LICENSE"]) {
    assert.ok(pkg.files.includes(f), `files includes ${f}`);
  }

  const files = walk(ROOT);
  assert.ok(files.some((p) => /^readme/i.test(p)), "README file present");
  assert.ok(files.some((p) => /^license(\.|$)/i.test(p)), "LICENSE file present");
  const licenseText = fs.readFileSync(path.join(ROOT, "LICENSE"), "utf8");
  assert.ok(/mit license|permission is hereby granted, free of charge/i.test(licenseText), "MIT license text recognizable");

  const cordisPatch = fs.readFileSync(patchPath, "utf8");
  assert.match(cordisPatch, /id:\s*dsh-auto-continue/);
  assert.match(cordisPatch, /name:\s*dsh-auto-continue/);
});

test("locale meta and detail documents follow DSH display checklist", () => {
  for (const loc of ["en", "zh"]) {
    const data = JSON.parse(fs.readFileSync(path.join(ROOT, `locale/${loc}.json`), "utf8"));
    assert.ok(data.meta?.title && typeof data.meta.title === "string");
    assert.ok(data.meta?.description && typeof data.meta.description === "string");
    for (const field of [data.meta.title, data.meta.description]) {
      assert.ok(!/<[a-z]+>/i.test(field), "plain text, no HTML tags in meta fields");
      assert.ok(!/https?:\/\//.test(field), "no external links in meta fields");
    }
    const detail = data.meta.detail;
    assert.ok(typeof detail === "string" && detail.startsWith("docs/") && !detail.includes("..") && detail.endsWith(".md"));
    const text = fs.readFileSync(path.join(ROOT, detail), "utf8");
    const lines = text.trim().split(/\r?\n/);
    assert.equal(lines.length, 1, `${detail} must contain exactly one image line`);
    const m = /^!\[[^\]]+\]\(([^)]+)\)$/.exec(lines[0]);
    assert.ok(m, `${detail} line is markdown image`);
    const imgPath = path.resolve(path.dirname(path.join(ROOT, detail)), m[1]);
    assert.ok(fs.existsSync(imgPath), "detail image exists beside document");
    const svg = fs.readFileSync(imgPath, "utf8");
    assert.match(svg, /width="640"\s+height="360"\s+viewBox="0 0 640 360"/);
    for (const forbidden of ["<text", "foreignObject", "<script", "<style", "animate"]) {
      assert.ok(!svg.includes(forbidden), `preview SVG must not contain ${forbidden}`);
    }
    assert.ok(svg.length < 1024 * 1024, "preview SVG under 1 MiB");
  }

  const icon = fs.readFileSync(path.join(ROOT, "icon.svg"), "utf8");
  assert.ok(Buffer.byteLength(icon) < 256 * 1024);
  assert.match(icon, /viewBox="0 0 36 36"/);
  for (const forbidden of ["<text", "<script", "<style", "foreignObject", "<image", "onload"]) {
    assert.ok(!icon.includes(forbidden), `icon must not contain ${forbidden}`);
  }
});

test("client.js uses only official Theme tokens and only requires react", () => {
  const officialTokens = new Set([
    "--dsw-alias-bg-base",
    "--dsw-alias-bg-layer-1",
    "--dsw-alias-bg-layer-2",
    "--dsw-alias-bg-overlay",
    "--dsw-alias-border-l1",
    "--dsw-alias-border-l2",
    "--dsw-alias-brand-primary",
    "--dsw-alias-label-primary",
    "--dsw-alias-label-secondary",
    "--dsw-alias-state-error-primary",
    "--dsw-alias-state-idle-primary",
    "--dsw-alias-state-success-primary",
    "--dsw-alias-state-warn-primary",
    "--dsw-specific-sidebar-fill", "--dsw-alias-button-primary-fill", "--dsw-alias-button-primary-hover", "--dsw-alias-label-primary-foreground"
  ]);
  const code = fs.readFileSync(path.join(ROOT, "lib/client.js"), "utf8");
  for (const m of code.matchAll(/var\((--[a-zA-Z0-9-]+)/g)) {
    if (m[1].startsWith("--dac-")) continue; // local CSS custom properties owned by this plugin
    assert.ok(officialTokens.has(m[1]), `theme token ${m[1]} must be an official Theme token`);
  }
  const reqs = [...code.matchAll(/require\(["']([^"']+)["']\)/g)].map((m) => m[1]);
  assert.deepEqual(reqs, ["react"]);
  assert.ok(!code.includes("@deepseek-ai/"), "client.js does not import Harness Client packages");
});

test("README warns about unrelated npm package and uses pinned GitHub release install specs", () => {
  for (const file of ["README.md", "README.zh.md"]) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    assert.ok(!/dsh\s+plugin\s+(?:--profile\s+\S+\s+)?add\s+dsh-auto-continue(?:\s|@)/.test(text), `${file} must not suggest bare npm dsh-auto-continue install`);
    assert.ok(text.includes("github:buyaofangqi/dsh-auto-continue#v"), `${file} documents pinned GitHub tag install`);
    assert.ok(/安装|Install/.test(text));
  }
});

// Faithful offline port of dsh.so's static heuristic scanner (submit page client bundle)
// to guarantee Critical = 0 and Warning = 0 before we ever submit.
test("dsh.so static security rules produce verdict=pass (0 critical, 0 warning)", () => {
  const st = /\bchild[_-]?process\b/i;
  const ct = /(?:(?<!\.)\bexec\b|\bexecSync\b|\bexecFile\b|\bexecFileSync\b|\bspawn\b|\bspawnSync\b|\bfork\b)\s*\(/i;
  const rules = [
    { id: "eval", severity: "critical", category: "code-exec", pattern: /(?<!\.)\beval\s*\(/i, skipInDocs: true },
    { id: "newFunction", severity: "critical", category: "code-exec", pattern: /\bnew\s+Function\s*\(/i, skipInDocs: true },
    { id: "childProcess", severity: "warning", category: "code-exec", pattern: /\b(?:spawnSync|fork)\s*\(|\bspawn\s*\((?![\s\S]*\bshell\s*:\s*true)/i, skipInDocs: true, matchFile: (e) => st.test(e) && ct.test(e) },
    { id: "childProcessImport", severity: "warning", category: "code-exec", pattern: /(?:^\s*import\b[^\n]*\bchild[_-]?process\b|^\s*import\s*['"`](?:node:)?child_process['"`]|\b(?:require|import)\s*\(\s*['"`](?:node:)?child_process['"`]|\bfrom\s+['"`](?:node:)?child_process['"`])/i, skipInDocs: true, matchFile: (e) => st.test(e) && !ct.test(e) },
    { id: "shellExec", severity: "critical", category: "shell", pattern: /\b(?:execSync|execFileSync|execFile)\s*\(|(?<!\.)\bexec\s*\(/i, skipInDocs: true },
    { id: "spawnShell", severity: "critical", category: "shell", pattern: /\bspawn(?:Sync)?\s*\([^)]*shell\s*:\s*true/i, skipInDocs: true },
    { id: "pipeShell", severity: "critical", category: "shell", pattern: /\b(?:curl|wget|iwr)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba)?sh\b/i, skipInDocs: true },
    { id: "osSystem", severity: "critical", category: "shell", pattern: /\bos\.system\s*\(/i, skipInDocs: true },
    { id: "subprocessShell", severity: "critical", category: "shell", pattern: /subprocess\.(?:Popen|call|run|check_call|check_output)\([^)]*shell\s*=\s*True/i, skipInDocs: true },
    { id: "installScript", severity: "critical", category: "install", pattern: /"(?:postinstall|preinstall|install|prepare)"\s*:\s*"[^"]*(?:curl|wget|iwr|https?:\/\/)/i, skipInDocs: true },
    { id: "base64Blob", severity: "critical", category: "obfuscation", pattern: /['"`][A-Za-z0-9+/]{240,}={0,2}['"`]/, skipInDocs: true },
    { id: "fromCharCode", severity: "critical", category: "obfuscation", pattern: /\bString\.fromCharCode\s*\([^)]*(?:,){8,}/i, skipInDocs: true },
    { id: "exfilEndpoint", severity: "critical", category: "network", pattern: /(?:webhook\.site|requestbin\.(?:com|net)|pipe\.pw|pipedream\.net|beeceptor\.com|ngrok\.(?:io|app)|localtunnel\.me|serveo\.net|discord(?:app)?\.com\/api\/webhooks|api\.telegram\.org\/bot[0-9]+:|pastebin\.com\/api\/api_post\.php|transfer\.sh|file\.io|0x0\.st)/i },
    { id: "secretSk", severity: "critical", category: "secrets", pattern: /\bsk-[A-Za-z0-9_-]{20,}/i },
    { id: "secretGhp", severity: "critical", category: "secrets", pattern: /\bghp_[A-Za-z0-9]{30,}/i },
    { id: "secretAws", severity: "critical", category: "secrets", pattern: /\bAKIA[0-9A-Z]{16}\b/i },
    { id: "secretPem", severity: "critical", category: "secrets", pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
    { id: "secretApiKey", severity: "critical", category: "secrets", pattern: /\b(?:api[_-]?key|apikey|secret[_-]?key)\s*[:=]\s*['"][A-Za-z0-9]{16,}['"]/i },
    { id: "destructiveRm", severity: "critical", category: "destructive", pattern: /\brm\s+-rf\s+(?:\/|~|\$HOME|C:\\|\/[a-z]+\/)/i, skipInDocs: true },
    { id: "chmodRoot", severity: "critical", category: "destructive", pattern: /\bchmod\s+-R\s+777\s+[\/\.]/i, skipInDocs: true },
    { id: "sshWrite", severity: "critical", category: "destructive", pattern: /\.ssh[\/\\](?:authorized_keys|id_rsa|id_ed25519)/i, skipInDocs: true },
    { id: "mining", severity: "warning", category: "mining", pattern: /(?:xmrig|nicehash|cryptonight|ethminer|minerd|stratum\+tcp|supportxmr|pool\.minexmr)/i },
    { id: "remoteImport", severity: "warning", category: "network", pattern: /\b(?:import\s*\(|require\s*\()\s*['"`]https?:/i, skipInDocs: true },
    { id: "netIp", severity: "warning", category: "network", pattern: /https?:\/\/\d{1,3}(?:\.\d{1,3}){3}(?::\d{2,5})?/i, skipInDocs: true },
    { id: "fsWrite", severity: "warning", category: "files", pattern: /\bfs\.(?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|chmod|chmodSync|chown)\s*\(/i, skipInDocs: true },
    { id: "base64Decode", severity: "warning", category: "obfuscation", pattern: /\bbase64\s+(?:-d|--decode)\b|\[Convert\]::FromBase64String/i, skipInDocs: true },
    { id: "curlDownload", severity: "warning", category: "network", pattern: /\b(?:curl|wget|iwr|Invoke-WebRequest)\b[^\n]*(?:\s-o\s|\s--output\s|\s>\s|\s-OutFile\s)/i, skipInDocs: true }
  ];

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const groupRe = (words) => new RegExp(`(^|/)(${words.map(escapeRe).join("|")})(/|$)`, "i");
  const skipDirs = groupRe("node_modules,dist,build,coverage,vendor,target,out,__pycache__,.git,.github,.idea,.vscode,.next,.nuxt,.venv,venv,test,tests,__test__,__tests__,testing,spec,specs,__mocks__,__fixtures__,fixtures,testdata,test-data,test_data,e2e,bench,benches,benchmark,benchmarks,example,examples,sample,samples,demo,demos,playground,doc,docs,documentation".split(","));
  const alwaysPick = /^(readme|license|copying|unlicense|package\.json|cordis\.ya?ml|dsh\.plugin\.(?:ya?ml|json))(\.|$)/i;
  const scanExt = new Set(".ts,.js,.mjs,.cjs,.jsx,.tsx,.py,.sh,.bash,.zsh,.rb,.go,.rs,.php,.lua,.pl,.ps1,.bat,.cmd,.java,.cs,.vue,.svelte,.swift,.kt,.scala,.dart,.yml,.yaml,.toml,.json".split(","));
  const pt = /\.(md|markdown|txt|rst|html?|yml|yaml|json|toml|lock|log)$/i;
  const mt = /\.(js|mjs|cjs|ts|mts|cts|jsx|tsx)$/i;
  const ht = /\.(py|sh|rb|pl|php|yaml|yml)$/i;
  const gt = /(?:^|\/)(?:scripts?|tests?|__tests__|specs?|tools?|benchmarks?|dev|examples?|\.github|\.vscode|\.idea|\.husky|\.circleci|\.travis)\/|(?:^|\/)(?:[^/]*[.-])?(?:test|tests|spec|sim|bench|mock)\.(?:js|mjs|cjs|ts|mts|cts|jsx|tsx)$/i;
  const devCats = new Set(["code-exec", "shell", "install", "obfuscation", "files", "env", "browser"]);
  const down = { critical: "warning", warning: "info", info: "info" };

  const stripLine = (line, ext, inBlock) => {
    let r = line, nb = inBlock;
    if (mt.test(ext)) {
      if (nb) {
        const e = r.indexOf("*/");
        if (e >= 0) { r = r.slice(e + 2); nb = false; }
        else return { text: "", inBlock: true };
      }
      r = r.replace(/\/\*[\s\S]*?\*\//g, "");
      const e = r.indexOf("/*");
      if (e >= 0) {
        const t = r.indexOf("*/", e + 2);
        if (t >= 0) r = r.slice(0, e) + r.slice(t + 2);
        else { r = r.slice(0, e); nb = true; }
      }
      r = r.replace(/(^|[^:"'`])\/\/.*$/, "$1");
    } else if (ht.test(ext)) {
      r = r.replace(/(^|\s)#.*$/, "$1");
    }
    return { text: r, inBlock: nb };
  };

  const contents = {};
  for (const rel of walk(ROOT)) {
    if (skipDirs.test(rel)) continue;
    if (fs.statSync(path.join(ROOT, rel)).size > 400000) continue;
    if (alwaysPick.test(rel) || scanExt.has(path.extname(rel).toLowerCase()) || /\.(svg|md|txt)$/i.test(rel)) {
      contents[rel] = fs.readFileSync(path.join(ROOT, rel), "utf8");
    }
  }

  const findings = [];
  for (const [file, text] of Object.entries(contents).sort()) {
    if (!text || text.length > 400000) continue;
    const isDocExt = pt.test(file);
    const ext = file.slice(file.lastIndexOf("."));
    const lines = text.split(/\r?\n/);
    for (const rule of rules) {
      if ((isDocExt && rule.skipInDocs) || (rule.matchFile && !rule.matchFile(text))) continue;
      let count = 0;
      let inBlock = false;
      for (let i = 0; i < lines.length && count < 3; i++) {
        if (lines[i].length > 2000) continue;
        const res = stripLine(lines[i], ext, inBlock);
        inBlock = res.inBlock;
        rule.pattern.lastIndex = 0;
        if (rule.pattern.test(res.text)) {
          count++;
          let sev = rule.severity;
          if (gt.test(file) && devCats.has(rule.category)) sev = down[sev];
          findings.push({ severity: sev, ruleId: rule.id, file, line: i + 1 });
        }
      }
    }
  }

  const critical = findings.filter((f) => f.severity === "critical");
  const warning = findings.filter((f) => f.severity === "warning");
  assert.deepEqual(critical, [], `critical findings: ${JSON.stringify(critical)}`);
  assert.deepEqual(warning, [], `warning findings: ${JSON.stringify(warning)}`);
});

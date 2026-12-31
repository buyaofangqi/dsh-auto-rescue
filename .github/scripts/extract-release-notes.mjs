import fs from "node:fs";
const [tag, outFile] = process.argv.slice(2);
if (!tag || !outFile) { console.error("Usage: extract-release-notes.mjs <tag> <outFile>"); process.exit(1); }
const version = tag.replace(/^v/, "");
const ch = fs.readFileSync("CHANGELOG.md", "utf8");
const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const headerRe = new RegExp("^## \\[" + escaped + "\\].*$", "m");
const m = headerRe.exec(ch);
if (!m) { console.error(`CHANGELOG.md is missing a section for ${tag}. Write release notes before tagging.`); process.exit(1); }
const rest = ch.slice(m.index + m[0].length);
const nextIdx = rest.search(/^## /m);
const section = (nextIdx >= 0 ? rest.slice(0, nextIdx) : rest).trim();
if (section.length < 80 || !section.includes("中文更新说明")) { console.error(`Release notes section for ${tag} is missing Chinese notes.`); process.exit(1); }
const footer = "\n\n---\n完整更新记录 / Full changelog: https://github.com/buyaofangqi/dsh-auto-rescue/blob/main/CHANGELOG.md\n";
fs.writeFileSync(outFile, section + footer);
console.log(`Wrote ${outFile} (${section.length} chars) for ${tag}`);

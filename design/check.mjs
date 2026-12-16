#!/usr/bin/env node
// 检查本仓库 README 与 docs 中的相对链接是否存在。
import fs from "node:fs";
import path from "node:path";
import url from "node:url";

const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), "..");
const files = ["README.md", ...fs.readdirSync(path.join(root, "docs")).filter((n) => n.endsWith(".md")).map((n) => "docs/" + n)];
let checked = 0;
let broken = 0;
for (const rel of files) {
  const body = fs.readFileSync(path.join(root, rel), "utf8");
  for (const m of body.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+[^)]*)?\)/g)) {
    const target = m[1].replace(/^<|>$/g, "");
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const filePart = decodeURIComponent(target.split("#")[0]);
    if (!filePart) continue;
    const absolute = path.resolve(path.dirname(path.join(root, rel)), filePart);
    checked++;
    if (!fs.existsSync(absolute)) { broken++; process.stderr.write("BROKEN " + rel + " -> " + target + "\n"); }
  }
}
console.log("checked " + checked + " links; broken " + broken);
if (broken) process.exit(1);

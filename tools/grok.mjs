#!/usr/bin/env node
// tools/grok.mjs - Artisan-Code's bridge to Grok Build's full toolset, over Larry's
// already-logged-in `grok` CLI (X Premium auth in ~/.grok/auth.json, NO extra API
// key, NO third-party code, NO metered billing). One reliable interface to the
// things Grok can do that Claude cannot: live web + X recon, image generation,
// video generation, and agent fan-out, plus plain text/JSON answers.
//
// Every gotcha we learned the hard way is baked in: capture the FULL envelope (never
// pipe grok through tail/head, it truncates the JSON), the answer is in the `.text`
// field, --agents wants a JSON MAP not an array.
//
// Usage:
//   node tools/grok.mjs ask   "<prompt>"              text answer (web on), prints .text
//   node tools/grok.mjs json  "<prompt>"              forces a JSON answer, prints raw .text
//   node tools/grok.mjs x     "<what to find on X>"   live X recon (handles + dates + slop filter)
//   node tools/grok.mjs web   "<question>"            web answer with sources
//   node tools/grok.mjs image "<description>"         generate an image, reports the saved file(s)
//   node tools/grok.mjs video "<description>"         generate a video, reports the saved file(s)
//   node tools/grok.mjs agents "<task>" '<json map>'  fan out grok sub-agents (max ~3)
// Flags: --no-web (disable web/X), --model <id>, --raw <file> (also write the full envelope there)
import { execFileSync } from "node:child_process";
import { writeFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const argv = process.argv.slice(2);
const [cmd, prompt] = argv;
const flagVal = (name) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : null; };
const noWeb = argv.includes("--no-web");
const model = flagVal("--model");
const rawOut = flagVal("--raw");

function callGrok(p, { agentsMap = null } = {}) {
  const args = ["-p", p, "--output-format", "json", "--always-approve"];
  if (noWeb) args.push("--disable-web-search");
  if (model) args.push("--model", model);
  if (agentsMap) args.push("--agents", agentsMap);
  const out = execFileSync("grok", args, { encoding: "utf-8", maxBuffer: 256 * 1024 * 1024, timeout: 590000 });
  if (rawOut) writeFileSync(rawOut, out, "utf-8");
  try { return JSON.parse(out).text ?? out; } catch { return out; }
}

// grok saves media under ~/.grok/sessions/<encoded-cwd>/<session>/images|videos/.
// Find files created since just before the call, across the likely roots.
const MEDIA_ROOTS = [join(homedir(), ".grok", "sessions"), join(homedir(), ".grok", "downloads"), process.cwd()];
const MEDIA_RE = /\.(jpg|jpeg|png|gif|webp|mp4|mov|webm|wav|mp3)$/i;
function walkMedia(dir, sinceMs, acc = [], depth = 0) {
  if (depth > 8) return acc;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walkMedia(p, sinceMs, acc, depth + 1);
    else if (MEDIA_RE.test(e.name)) { try { if (statSync(p).mtimeMs >= sinceMs) acc.push(p); } catch {} }
  }
  return acc;
}
const newMedia = (sinceMs) => [...new Set(MEDIA_ROOTS.flatMap((d) => walkMedia(d, sinceMs)))];

if (!cmd || !prompt) {
  console.error("usage: node tools/grok.mjs <ask|json|x|web|image|video|agents> \"<prompt>\" [--no-web] [--model id] [--raw file]");
  process.exit(2);
}

const run = () => {
  switch (cmd) {
    case "ask": return console.log(callGrok(prompt));
    case "json": return console.log(callGrok(`Answer with ONLY valid JSON, no prose, no code fences. ${prompt}`));
    case "web": return console.log(callGrok(`Use web search. ${prompt}. Cite every external fact with a source URL.`));
    case "x": return console.log(callGrok(`Use your live X search. ${prompt}. Tag each finding with @handle and a date; at the end, say what you filtered out as low-signal slop.`));
    case "image":
    case "video": {
      const since = Date.now() - 3000;
      const verb = cmd === "image" ? "Generate a photorealistic image of" : "Generate a short video of";
      const text = callGrok(`${verb}: ${prompt}. Save the file to disk and report its absolute path.`);
      console.log(text);
      const made = newMedia(since);
      return console.log(made.length ? `\nNEW MEDIA FILES:\n  ${made.join("\n  ")}` : `\n(no new media file detected in ${MEDIA_DIRS.join(" or ")}; use the path grok reported above)`);
    }
    case "agents": {
      const map = argv[2] && argv[2].startsWith("{") ? argv[2] : null;
      return console.log(callGrok(prompt, { agentsMap: map }));
    }
    default: console.error(`unknown command: ${cmd}`); process.exit(2);
  }
};

try { run(); } catch (e) { console.error(`grok call failed: ${e.message}`); if (e.stdout) console.error(String(e.stdout).slice(0, 500)); process.exit(1); }

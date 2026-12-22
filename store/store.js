#!/usr/bin/env node
// Rex extension store: a two-pane TUI over the community registry.
//   node store.js          browse (↑↓ move, enter install/remove, u update, / search, tab filter, o open repo, s submit, q quit)
//   node store.js --setup  install the store itself
//   node store.js --install NAME | --remove NAME | --update NAME
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const REGISTRY = process.env.REX_STORE_REGISTRY || "https://raw.githubusercontent.com/imkarthikk/rex-registry/main/registry.json";
const CONF = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
const ROOT = path.join(CONF, "rex", "extensions");
const INIT = process.env.REX_CONFIG || path.join(CONF, "rex", "init.lua");
const SUBMIT = "https://github.com/imkarthikk/rex-registry/issues/new?template=submit-extension.yml";

// A failed command throws its first line of output, not node's "Command failed" dump.
function run(cmd, args, cwd, timeout = 120000) {
  try {
    return execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  } catch (err) {
    const lines = `${err.stderr || ""}\n${err.stdout || ""}`.split("\n").map((l) => l.trim()).filter(Boolean);
    throw new Error(`${cmd} ${args.join(" ")}: ${lines.find((l) => /error/i.test(l)) || lines[0] || err.message}`);
  }
}
const lstr = (s) => JSON.stringify(s); // a JSON string is a valid Lua string
const config = () => (fs.existsSync(INIT) ? fs.readFileSync(INIT, "utf8") : "");
const detect = (e) => e.detect || e.lua;
// Lua comment lines don't count: a commented-out dofile is not installed.
const code = () => config().split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
const installed = (e) => !!detect(e) && code().includes(detect(e));
const cloneDir = (e) => path.join(ROOT, e.repo.replace("/", "-"));
const managed = (e) => fs.existsSync(path.join(cloneDir(e), ".git"));
const short = (sha) => String(sha || "").slice(0, 7);

// ---- registry trust ----
const rel = (p) => typeof p === "string" && /^[\w./-]+$/.test(p) && !p.startsWith("/") && !p.split("/").includes("..");
// The first argument is the script file, so later flags go to the script, not node or sh.
const cmdOk = (c) => Array.isArray(c) && (c[0] === "node" || c[0] === "sh") && c.length > 1 && !c[1].startsWith("-")
  && c.slice(1).every(rel) && !(c[0] === "sh" && c.includes("-c"));
function valid(e) {
  return !!e && typeof e === "object" && /^[\w.-]+$/.test(e.name) && /^[\w.-]+\/[\w.-]+$/.test(e.repo)
    && ["dir", "lua"].every((k) => e[k] === undefined || rel(e[k]))
    && ["install", "remove"].every((k) => e[k] === undefined || cmdOk(e[k]))
    && (e.sha === undefined || /^[0-9a-f]{40}$/.test(e.sha));
}
// Registry text never reaches the terminal with control characters (ESC, C1 CSI).
const parse = (text) => JSON.parse(text, (k, v) => (typeof v === "string" ? v.replace(/[\x00-\x1f\x7f-\x9f]/g, "") : v));

// ---- install, remove, update ----
// Check out exactly the registry's commit.
function sync(e) {
  if (!e.sha) throw new Error("entry is not pinned");
  const dir = cloneDir(e);
  if (!managed(e)) {
    fs.mkdirSync(dir, { recursive: true });
    run("git", ["init", "-q"], dir);
    run("git", ["remote", "add", "origin", `https://github.com/${e.repo}.git`], dir);
  }
  run("git", ["fetch", "-q", "--depth", "1", "origin", e.sha], dir, 60000);
  run("git", ["checkout", "-q", e.sha], dir, 60000);
}
const reload = () => { try { run("rex", ["config", "reload"]); } catch {} };
// Any failure puts init.lua back exactly as it was.
function guard(fn) {
  fs.mkdirSync(path.dirname(INIT), { recursive: true });
  const before = fs.existsSync(INIT) ? fs.readFileSync(INIT, "utf8") : null;
  try { fn(); } catch (err) {
    if (before === null) fs.rmSync(INIT, { force: true }); else fs.writeFileSync(INIT, before);
    throw err;
  }
}
const extDir = (e) => path.join(cloneDir(e), e.dir || "");
const runCmd = (e, c) => run(c[0], c.slice(1), extDir(e));

function install(e) {
  if (e.manual) throw new Error(`set up by hand: see github.com/${e.repo}`);
  if (installed(e)) throw new Error("already installed");
  sync(e);
  guard(() => {
    if (e.install) return runCmd(e, e.install);
    const bind = e.key && e.action ? `\nrex.bind(${lstr(e.key)}, ${lstr(e.action)})` : "";
    fs.appendFileSync(INIT, `\n-- rex-store: ${e.name}\ndofile(${lstr(path.join(extDir(e), e.lua))})${bind}\n`);
    try { run("rex", ["config", "check", INIT]); } catch { throw new Error("init.lua failed rex config check"); }
  });
  reload();
}

// Exactly the block install wrote: the marker, then a dofile line, then a rex.bind line.
function removeBlock(text, name) {
  const lines = text.split("\n"), i = lines.indexOf(`-- rex-store: ${name}`);
  if (i < 0) return null;
  let n = 1;
  if ((lines[i + n] || "").startsWith("dofile(")) { n++; if ((lines[i + n] || "").startsWith("rex.bind(")) n++; }
  const from = i > 0 && lines[i - 1] === "" ? i - 1 : i; // the blank line install put before the marker
  lines.splice(from, n + i - from);
  return lines.join("\n");
}
function remove(e) {
  guard(() => {
    if (e.remove) { sync(e); return runCmd(e, e.remove); }
    const next = removeBlock(config(), e.name);
    if (next === null) throw new Error("not managed by the store: remove by hand");
    fs.writeFileSync(INIT, next);
  });
  reload();
}

const heads = new Map();
const head = (e) => {
  if (!heads.has(e.repo)) { let h = null; try { h = run("git", ["rev-parse", "HEAD"], cloneDir(e)).trim(); } catch {} heads.set(e.repo, h); }
  return heads.get(e.repo);
};
const outdated = (e) => !!e.sha && installed(e) && managed(e) && !!head(e) && head(e) !== e.sha;
function update(e) {
  if (!managed(e)) throw new Error("not managed by the store");
  guard(() => { sync(e); if (e.reinstall && e.install) runCmd(e, e.install); });
  heads.clear();
  reload();
}

async function load() {
  if (/^https?:/.test(REGISTRY)) {
    const r = await fetch(REGISTRY, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`registry returned ${r.status}`);
    return parse(await r.text());
  }
  return parse(fs.readFileSync(REGISTRY, "utf8"));
}

// ---- TUI ----
const C = { r: "\x1b[0m", b: "\x1b[1m", d: "\x1b[2m", inv: "\x1b[7m", g: "\x1b[38;5;78m", y: "\x1b[38;5;215m", red: "\x1b[38;5;203m", a: "\x1b[38;5;111m" };
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const fit = (s, n) => { const t = strip(s); return t.length >= n ? t.slice(0, n - 1) + "…" : s + " ".repeat(n - t.length); };
function wrap(text, n) {
  const out = []; let line = "";
  for (const w of text.split(" ")) { if ((line + " " + w).trim().length > n) { out.push(line); line = w; } else line = (line + " " + w).trim(); }
  return out.concat(line ? [line] : []);
}
const FILTERS = ["All", "Installed", "Available"];
const home = (p) => p.replace(os.homedir(), "~");

async function main() {
  const all = (await load()).filter(valid);
  const [flag, name] = process.argv.slice(2);
  if (flag === "--setup") { install(all.find((e) => e.name === "store")); console.log("store installed: cmd+shift+e"); return; }
  const cli = { "--install": [install, "Installed"], "--remove": [remove, "Removed"], "--update": [update, "Updated"] }[flag];
  if (cli) {
    const e = all.find((x) => x.name === name);
    if (!e) throw new Error(`no extension named ${name}`);
    cli[0](e); console.log(`${cli[1]} ${e.name}.`); return;
  }
  const out = process.stdout;
  let sel = 0, top = 0, filter = 0, query = "", searching = false, msg = "", confirm = null, busy = false;
  const view = () => all.filter((e) => {
    const on = installed(e);
    if (filter === 1 && !on) return false;
    if (filter === 2 && on) return false;
    return !query || `${e.name} ${e.title} ${e.author} ${e.description} ${(e.tags || []).join(" ")}`.toLowerCase().includes(query.toLowerCase());
  });
  const action = (e) => (e.manual ? "open page" : installed(e) ? "remove" : "install");

  // Stars and last push for the selected row only: fetched lazily, once per repo.
  const meta = new Map(); let metaTimer;
  const wantMeta = (e) => {
    if (!e || meta.has(e.repo)) return;
    clearTimeout(metaTimer);
    metaTimer = setTimeout(async () => {
      meta.set(e.repo, null);
      try {
        const r = await fetch(`https://api.github.com/repos/${e.repo}`, { signal: AbortSignal.timeout(5000) });
        if (!r.ok) return;
        const j = await r.json();
        meta.set(e.repo, { stars: Number(j.stargazers_count) || 0, days: Math.floor((Date.now() - Date.parse(j.pushed_at)) / 864e5) });
        if (!busy && !confirm) draw();
      } catch {}
    }, 300);
  };

  const confirmText = (c) => {
    const e = c.e, from = `github.com/${e.repo} @ ${short(e.sha)}`;
    if (c.kind === "update") return `Update ${e.repo} ${short(head(e))}..${short(e.sha)}${e.reinstall && e.install ? `, runs: ${e.install.join(" ")}` : ""}.`;
    return e.install ? `Runs: ${e.install.join(" ")} from ${from}.` : `Adds dofile(${home(path.join(extDir(e), e.lua))}) to init.lua, from ${from}.`;
  };

  const draw = () => {
    const W = out.columns || 80, H = out.rows || 24, list = view();
    sel = Math.max(0, Math.min(sel, list.length - 1));
    wantMeta(list[sel]);
    // The confirm prompt names the exact command, so it wraps over as many lines as it needs.
    const ask = confirm ? wrap(confirmText(confirm), W - 2).map((l) => ` ${C.y}${l}${C.r}`).concat(` ${C.b}y${C.r} continue · ${C.b}n${C.r} cancel`) : null;
    const wide = W >= 76, LW = wide ? Math.min(34, Math.floor(W * 0.42)) : W, bodyH = H - 4 - (ask ? ask.length : 1);
    if (sel < top) top = sel; if (sel >= top + bodyH) top = sel - bodyH + 1;
    const lines = [];
    // header: title + filter tabs
    const tabs = FILTERS.map((f, i) => (i === filter ? `${C.inv} ${f} ${C.r}` : `${C.d} ${f} ${C.r}`)).join("");
    lines.push(` ${C.b}Rex Extensions${C.r}  ${C.d}${all.length} available${C.r}   ${tabs}`);
    lines.push(` ${searching ? `${C.a}/${C.r}${query}${C.a}▏${C.r}` : query ? `${C.a}/${C.r}${query}` : `${C.d}/ to search${C.r}`}`);
    lines.push(`${C.d}${"─".repeat(W)}${C.r}`);
    // body rows
    const detail = list[sel] ? detailLines(list[sel], W - LW - 3) : [];
    for (let i = 0; i < bodyH; i++) {
      const e = list[top + i];
      let left = "";
      if (e) {
        const on = installed(e), mark = on ? `${C.g}●${C.r}` : e.manual ? `${C.d}↗${C.r}` : `${C.d}○${C.r}`;
        const txt = `${top + i === sel ? "▸" : " "} ${mark} ${e.title}${outdated(e) ? ` ${C.y}↑ update${C.r}` : ""}`;
        left = top + i === sel ? `${C.inv}${fit(strip(txt), LW)}${C.r}` : fit(txt, LW);
      } else if (i === 0 && !list.length) left = fit(`${C.d}  Nothing matches.${C.r}`, LW);
      else left = " ".repeat(LW);
      lines.push(wide ? `${left} ${C.d}│${C.r} ${detail[i] || ""}` : left);
    }
    lines.push(`${C.d}${"─".repeat(W)}${C.r}`);
    const e = list[sel];
    const keys = busy ? msg : `${C.b}↑↓${C.r} move  ${C.b}enter${C.r} ${e ? action(e) : ""}  ${e && outdated(e) ? `${C.b}u${C.r} update  ` : ""}${C.b}tab${C.r} filter  ${C.b}/${C.r} search  ${C.b}o${C.r} open  ${C.b}s${C.r} submit  ${C.b}q${C.r} quit`;
    if (ask) lines.push(...ask); else lines.push(` ${msg && !busy ? msg : keys}`);
    out.write("\x1b[H\x1b[2J" + lines.slice(0, H).join("\n"));
  };
  function detailLines(e, n) {
    const on = installed(e), l = [], m = meta.get(e.repo);
    l.push(`${C.b}${e.title}${C.r}`);
    l.push(`${C.d}by ${e.author}${C.r}`, `${C.d}github.com/${e.repo}${C.r}`);
    if (m) l.push(`${C.y}★ ${m.stars}${C.r}${C.d} · updated ${m.days}d ago${C.r}`);
    l.push("");
    l.push(...wrap(e.description, n));
    l.push("");
    if (e.shortcut) l.push(`${C.b}Shortcut${C.r}  ${C.y}${e.shortcut}${C.r}`, "");
    if (e.howto) l.push(...wrap(e.howto, n), "");
    if (e.tags && e.tags.length) l.push(e.tags.map((t) => `${C.a}#${t}${C.r}`).join(" "), "");
    l.push(e.manual ? `${C.y}Set up by hand.${C.r} Press o to read its page.` : on ? `${C.g}● Installed${C.r}` : `${C.d}○ Not installed${C.r}`);
    if (outdated(e)) l.push(`${C.y}↑ Update available${C.r} ${C.d}${short(head(e))}..${short(e.sha)}, press u${C.r}`);
    return l.map((x) => (strip(x).length > n ? strip(x).slice(0, n) : x));
  }

  const VERB = { install: ["Installing", "Installed", install], remove: ["Removing", "Removed", remove], update: ["Updating", "Updated", update] };
  const act = (e, kind) => {
    const [ing, ed, fn] = VERB[kind];
    busy = true; msg = `${C.y}${ing} ${e.title}…${C.r}`; draw();
    setImmediate(() => {
      try { fn(e); msg = `${C.g}${ed} ${e.title}.${C.r}`; }
      catch (err) { msg = `${C.red}${String(err.message).split("\n")[0].slice(0, 100)}${C.r}`; }
      heads.clear(); busy = false; draw();
    });
  };
  const open = (url) => { try { run("open", [url]); msg = `${C.d}Opened in your browser.${C.r}`; } catch {} };
  const quit = () => { out.write("\x1b[?1049l\x1b[?25h"); process.exit(0); };
  out.write("\x1b[?1049h\x1b[?25l");
  out.on("resize", draw);
  process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding("utf8");
  process.stdin.on("data", (k) => {
    if (busy) return;
    const list = view(), e = list[sel];
    if (k === "\x03") return quit();
    if (confirm) { const c = confirm; confirm = null; if (k === "y") act(c.e, c.kind); else { msg = ""; draw(); } return; }
    if (searching) {
      if (k === "\r" || k === "\x1b") searching = false;
      else if (k === "\x7f") query = query.slice(0, -1);
      else if (k >= " " && k.length === 1) { query += k; sel = 0; top = 0; }
      return draw();
    }
    msg = "";
    if (k === "q") return quit();
    if (k === "/") searching = true;
    else if (k === "\x1b[A" || k === "k") sel--;
    else if (k === "\x1b[B" || k === "j") sel++;
    else if (k === "\t") { filter = (filter + 1) % 3; sel = 0; top = 0; }
    else if (k === "o" && e) open(`https://github.com/${e.repo}`);
    else if (k === "s") open(SUBMIT);
    else if (k === "u" && e && installed(e)) {
      if (!managed(e)) msg = `${C.d}Not managed by the store.${C.r}`;
      else if (!outdated(e)) msg = `${C.d}Up to date.${C.r}`;
      else confirm = { e, kind: "update" };
    }
    else if (k === "\r" && e) {
      if (e.manual) open(`https://github.com/${e.repo}`);
      else if (installed(e)) return act(e, "remove");
      else if (!e.sha) msg = `${C.red}entry is not pinned${C.r}`;
      else confirm = { e, kind: "install" };
    }
    draw();
  });
  draw();
}
if (require.main === module) main().catch((e) => { console.error("rex-store:", e.message); process.exit(1); });
else module.exports = { valid, removeBlock, parse, installed };

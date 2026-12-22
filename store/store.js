#!/usr/bin/env node
// Rex extension store: a two-pane TUI over the community registry.
//   node store.js          browse (↑↓ move, enter install/remove, / search, tab filter, o open repo, q quit)
//   node store.js --setup  install the store itself
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const REGISTRY = process.env.REX_STORE_REGISTRY || "https://raw.githubusercontent.com/imkarthikk/rex-registry/main/registry.json";
const ROOT = path.join(os.homedir(), ".config", "rex", "extensions");
const INIT = process.env.REX_CONFIG || path.join(os.homedir(), ".config", "rex", "init.lua");
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const lstr = (s) => JSON.stringify(s); // a JSON string is a valid Lua string
const config = () => (fs.existsSync(INIT) ? fs.readFileSync(INIT, "utf8") : "");
const detect = (e) => e.detect || e.lua;
const installed = (e) => !!detect(e) && config().includes(detect(e));
const cloneDir = (e) => path.join(ROOT, e.repo.replace("/", "-"));

function sync(e) {
  const dir = cloneDir(e);
  fs.mkdirSync(ROOT, { recursive: true });
  if (fs.existsSync(path.join(dir, ".git"))) run("git", ["pull", "--ff-only", "-q"], dir);
  else run("git", ["clone", "--depth", "1", "-q", `https://github.com/${e.repo}.git`, dir]);
}
const reload = () => { try { run("rex", ["config", "reload"]); } catch {} };

function install(e) {
  sync(e);
  const dir = path.join(cloneDir(e), e.dir || "");
  if (e.install) run(e.install[0], e.install.slice(1), dir);
  else {
    const bind = e.key && e.action ? `\nrex.bind(${lstr(e.key)}, ${lstr(e.action)})` : "";
    fs.appendFileSync(INIT, `\n-- rex-store: ${e.name}\ndofile(${lstr(path.join(dir, e.lua))})${bind}\n`);
    try { run("rex", ["config", "check", INIT]); } catch (err) { throw new Error("init.lua failed rex config check"); }
  }
  reload();
}
function remove(e) {
  if (e.remove) run(e.remove[0], e.remove.slice(1), path.join(cloneDir(e), e.dir || ""));
  else {
    const keep = config().split("\n").filter((l) => !l.includes(`-- rex-store: ${e.name}`) && !l.includes(detect(e)) && !(e.action && l.includes(`"${e.action}"`)));
    fs.writeFileSync(INIT, keep.join("\n"));
  }
  reload();
}

async function load() {
  if (/^https?:/.test(REGISTRY)) {
    const r = await fetch(REGISTRY, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`registry returned ${r.status}`);
    return r.json();
  }
  return JSON.parse(fs.readFileSync(REGISTRY, "utf8"));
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

async function main() {
  const all = await load();
  if (process.argv[2] === "--setup") { install(all.find((e) => e.name === "store")); console.log("store installed: cmd+shift+e"); return; }
  const out = process.stdout;
  let sel = 0, top = 0, filter = 0, query = "", searching = false, msg = "", confirm = null, busy = false;
  const view = () => all.filter((e) => {
    const on = installed(e);
    if (filter === 1 && !on) return false;
    if (filter === 2 && on) return false;
    return !query || `${e.name} ${e.title} ${e.author} ${e.description} ${(e.tags || []).join(" ")}`.toLowerCase().includes(query.toLowerCase());
  });
  const action = (e) => (e.manual ? "open page" : installed(e) ? "remove" : "install");

  const draw = () => {
    const W = out.columns || 80, H = out.rows || 24, list = view();
    sel = Math.max(0, Math.min(sel, list.length - 1));
    const wide = W >= 76, LW = wide ? Math.min(34, Math.floor(W * 0.42)) : W, bodyH = H - 5;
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
        const txt = `${top + i === sel ? "▸" : " "} ${mark} ${e.title}`;
        left = top + i === sel ? `${C.inv}${fit(strip(txt), LW)}${C.r}` : fit(txt, LW);
      } else if (i === 0 && !list.length) left = fit(`${C.d}  Nothing matches.${C.r}`, LW);
      else left = " ".repeat(LW);
      lines.push(wide ? `${left} ${C.d}│${C.r} ${detail[i] || ""}` : left);
    }
    lines.push(`${C.d}${"─".repeat(W)}${C.r}`);
    const keys = confirm ? `${C.y}Runs code from github.com/${confirm.repo}.${C.r} ${C.b}y${C.r} continue · ${C.b}n${C.r} cancel`
      : busy ? msg : `${C.b}↑↓${C.r} move  ${C.b}enter${C.r} ${list[sel] ? action(list[sel]) : ""}  ${C.b}tab${C.r} filter  ${C.b}/${C.r} search  ${C.b}o${C.r} open  ${C.b}q${C.r} quit`;
    lines.push(` ${msg && !confirm && !busy ? msg : keys}`);
    out.write("\x1b[H\x1b[2J" + lines.slice(0, H).join("\n"));
  };
  function detailLines(e, n) {
    const on = installed(e), l = [];
    l.push(`${C.b}${e.title}${C.r}`);
    l.push(`${C.d}by ${e.author}${C.r}`, `${C.d}github.com/${e.repo}${C.r}`);
    l.push("");
    l.push(...wrap(e.description, n));
    l.push("");
    if (e.shortcut) l.push(`${C.b}Shortcut${C.r}  ${C.y}${e.shortcut}${C.r}`, "");
    if (e.howto) l.push(...wrap(e.howto, n), "");
    if (e.tags && e.tags.length) l.push(e.tags.map((t) => `${C.a}#${t}${C.r}`).join(" "), "");
    l.push(e.manual ? `${C.y}Set up by hand.${C.r} Press o to read its page.` : on ? `${C.g}● Installed${C.r}` : `${C.d}○ Not installed${C.r}`);
    return l.map((x) => (strip(x).length > n ? strip(x).slice(0, n) : x));
  }

  const act = (e) => {
    busy = true; msg = `${C.y}${installed(e) ? "Removing" : "Installing"} ${e.title}…${C.r}`; draw();
    setImmediate(() => {
      const was = installed(e);
      try { was ? remove(e) : install(e); msg = `${C.g}${was ? "Removed" : "Installed"} ${e.title}.${C.r}`; }
      catch (err) { msg = `${C.red}${String(err.message).split("\n")[0].slice(0, 100)}${C.r}`; }
      busy = false; draw();
    });
  };
  const quit = () => { out.write("\x1b[?1049l\x1b[?25h"); process.exit(0); };
  out.write("\x1b[?1049h\x1b[?25l");
  out.on("resize", draw);
  process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding("utf8");
  process.stdin.on("data", (k) => {
    if (busy) return;
    const list = view(), e = list[sel];
    if (k === "\x03") return quit();
    if (confirm) { const c = confirm; confirm = null; if (k === "y") act(c); else { msg = ""; draw(); } return; }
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
    else if (k === "o" && e) { try { run("open", [`https://github.com/${e.repo}`]); msg = `${C.d}Opened in your browser.${C.r}`; } catch {} }
    else if (k === "\r" && e) {
      if (e.manual) { try { run("open", [`https://github.com/${e.repo}`]); msg = `${C.d}Opened in your browser.${C.r}`; } catch {} }
      else if (installed(e)) return act(e);
      else { confirm = e; }
    }
    draw();
  });
  draw();
}
main().catch((e) => { console.error("rex-store:", e.message); process.exit(1); });

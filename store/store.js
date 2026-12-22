#!/usr/bin/env node
// Rex extension store: a keyboard list of extensions from registry.json.
//   node store.js          the list (up/down or j/k, enter install/remove, q quit)
//   node store.js --setup  install the store itself
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const REPO = "https://github.com/imkarthikk/rex-extensions.git";
const REGISTRY = process.env.REX_STORE_REGISTRY || "https://raw.githubusercontent.com/imkarthikk/rex-extensions/main/registry.json";
const ROOT = path.join(os.homedir(), ".config", "rex", "extensions");
const CLONE = path.join(ROOT, "rex-extensions");
const INIT = process.env.REX_CONFIG || path.join(os.homedir(), ".config", "rex", "init.lua");
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const lstr = (s) => JSON.stringify(s); // JSON strings are valid Lua strings for paths

const config = () => (fs.existsSync(INIT) ? fs.readFileSync(INIT, "utf8") : "");
const installed = (e) => config().includes(e.lua);

function sync() {
  fs.mkdirSync(ROOT, { recursive: true });
  if (fs.existsSync(path.join(CLONE, ".git"))) run("git", ["pull", "--ff-only", "-q"], CLONE);
  else run("git", ["clone", "--depth", "1", "-q", REPO, CLONE]);
}

function reload() { try { run("rex", ["config", "reload"]); } catch {} }

function install(e) {
  sync();
  const dir = path.join(CLONE, e.dir);
  if (e.install) run(e.install[0], e.install.slice(1), dir);
  else {
    const bind = e.key && e.action ? `\nrex.bind(${lstr(e.key)}, ${lstr(e.action)})` : "";
    fs.appendFileSync(INIT, `\n-- rex-store: ${e.name}\ndofile(${lstr(path.join(dir, e.lua))})${bind}\n`);
    try { run("rex", ["config", "check", INIT]); } catch (err) { throw new Error("init.lua failed rex config check: " + err.message); }
  }
  reload();
}

function remove(e) {
  if (e.remove) run(e.remove[0], e.remove.slice(1), path.join(CLONE, e.dir));
  else {
    const keep = config().split("\n").filter((l) => !l.includes(`-- rex-store: ${e.name}`) && !l.includes(e.lua) && !(e.action && l.includes(`"${e.action}"`)));
    fs.writeFileSync(INIT, keep.join("\n"));
  }
  reload();
}

async function load() {
  if (/^https?:/.test(REGISTRY)) return (await fetch(REGISTRY)).json();
  return JSON.parse(fs.readFileSync(REGISTRY, "utf8"));
}

async function main() {
  const list = await load();
  if (process.argv[2] === "--setup") { install(list.find((e) => e.name === "store")); console.log("store installed: cmd+shift+e"); return; }
  let sel = 0, msg = "", busy = false;
  const out = process.stdout;
  const draw = () => {
    const w = out.columns || 60;
    let s = "\x1b[H\x1b[2J\x1b[1mRex extensions\x1b[0m\n\n";
    list.forEach((e, i) => {
      const on = installed(e);
      const line = `${i === sel ? "▸" : " "} ${on ? "●" : "○"} ${e.title}`;
      s += (i === sel ? `\x1b[7m${line.padEnd(Math.min(w, 60))}\x1b[0m` : line) + "\n";
      s += `    \x1b[2m${e.description.slice(0, w - 6)}\x1b[0m\n`;
    });
    s += `\n\x1b[2m↑↓ move · enter ${installed(list[sel]) ? "remove" : "install"} · q quit\x1b[0m\n${msg}\n`;
    out.write(s);
  };
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (k) => {
    if (busy) return;
    if (k === "q" || k === "\x03") { out.write("\x1b[?25h"); process.exit(0); }
    if ((k === "\x1b[A" || k === "k") && sel > 0) sel--;
    if ((k === "\x1b[B" || k === "j") && sel < list.length - 1) sel++;
    if (k === "\r") {
      const e = list[sel], was = installed(e);
      busy = true; msg = was ? "Removing…" : "Installing…"; draw();
      setImmediate(() => {
        try { was ? remove(e) : install(e); msg = `\x1b[32m${was ? "Removed" : "Installed"} ${e.title}.\x1b[0m`; }
        catch (err) { msg = `\x1b[31m${String(err.message).split("\n")[0]}\x1b[0m`; }
        busy = false; draw();
      });
      return;
    }
    msg = ""; draw();
  });
  out.write("\x1b[?25l");
  draw();
}
main().catch((e) => { console.error("rex-store:", e.message); process.exit(1); });

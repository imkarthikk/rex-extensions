#!/usr/bin/env node
// npx entry: installs the Rex extension store.
const { spawnSync } = require("node:child_process");
const r = spawnSync(process.execPath, [require("node:path").join(__dirname, "store.js"), "--setup"], { stdio: "inherit" });
process.exit(r.status ?? 1);

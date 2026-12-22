#!/usr/bin/env node
// npx entry: installs the Rex extension store.
process.argv[2] = "--setup";
require("./store.js");

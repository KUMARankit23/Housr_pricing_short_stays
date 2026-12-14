// The extension's own page rules, run logic and pacing, loaded unchanged. The collector only
// replaces the browser part (background.js): every parser, block rule, pace and retry decision
// is the same code the extension runs and its tests cover.
"use strict";
const path = require("node:path");

const EXT = path.join(__dirname, "..", "..", "..", "extension");

const Parse = require(path.join(EXT, "parse.js"));
const A = require(path.join(EXT, "auto_core.js"));
const Sched = require(path.join(EXT, "scheduler.js"));

module.exports = { Parse, A, Sched, EXT };

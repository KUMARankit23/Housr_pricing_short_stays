#!/usr/bin/env node
// Shows the current run, line by line, to devices on the same Wi-Fi. View only. npm run live [-- --port N]
"use strict";
const path = require("node:path");
const { createLiveServer, addresses } = require("../src/live.js");

const STATE_DIR = path.join(__dirname, "..", "state");
const i = process.argv.indexOf("--port");
const port = i > 0 ? Number(process.argv[i + 1]) : 8090;
if (!Number.isInteger(port) || port < 1024 || port > 65535) { console.error("--port must be 1024 to 65535"); process.exit(2); }

const server = createLiveServer({ liveFile: path.join(STATE_DIR, "live.log"), lockFile: path.join(STATE_DIR, "run.lock") });
server.on("error", (e) => {
  console.error(e.code === "EADDRINUSE" ? `Port ${port} is in use: the live view may already be running. Else use --port.` : e.message);
  process.exit(1);
});
server.listen(port, "0.0.0.0", () => {
  console.log("Housr live prices (view only, same Wi-Fi only)\n");
  console.log(`  This computer   http://localhost:${port}`);
  for (const a of addresses()) console.log(`  ${a.name.slice(0, 14).padEnd(15)} http://${a.address}:${port}`);
  console.log("\nKeep this window open. Ctrl+C stops the page, not a price run.");
});

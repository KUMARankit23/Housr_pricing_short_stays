// Lets `node --test extension/test/` work on Node versions that resolve a directory argument
// to its index.js instead of scanning it. Loads every *.test.js file in this folder.
const fs = require("node:fs");
const path = require("node:path");
for (const f of fs.readdirSync(__dirname).filter((n) => n.endsWith(".test.js")).sort()) require(path.join(__dirname, f));

"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { createLiveServer, sameNetwork, hostAllowed, clean } = require("../src/live.js");
const { createReporter } = require("../src/report.js");
const { liveLog } = require("../src/local.js");

const nets = { "Wi-Fi": [{ address: "172.16.16.46", netmask: "255.255.255.0" }], Vm: [{ address: "192.168.25.1", netmask: "255.255.255.0" }] };

test("only this computer and the same subnet may connect", () => {
  assert.equal(sameNetwork("::ffff:127.0.0.1", "127.0.0.1", nets), true);
  assert.equal(sameNetwork("::ffff:172.16.16.9", "::ffff:172.16.16.46", nets), true);
  assert.equal(sameNetwork("172.16.17.9", "172.16.16.46", nets), false);
  assert.equal(sameNetwork("192.168.25.7", "172.16.16.46", nets), false);
  assert.equal(sameNetwork("8.8.8.8", "172.16.16.46", nets), false);
  assert.equal(sameNetwork(undefined, undefined, nets), false);
});

test("the page opens by address only", () => {
  assert.equal(hostAllowed("172.16.16.46:8090", "172.16.16.46"), true);
  assert.equal(hostAllowed("localhost:8090", "127.0.0.1"), true);
  assert.equal(hostAllowed("evil.example:8090", "172.16.16.46"), false);
  assert.equal(hostAllowed(undefined, "172.16.16.46"), false);
});

test("links, folders and tokens are not shown", () => {
  assert.equal(clean("CSV: C:\\Users\\me\\output\\run_1.csv"), "CSV: run_1.csv");
  assert.equal(clean("failed https://script.google.com/macros/s/abc/exec?token=x now"), "failed [link] now");
  assert.equal(clean('{"token":"abc"}'), '{"token":"***"}');
});

test("the live log gets page starts even when the console is not verbose", () => {
  const con = [], live = [];
  const r = createReporter({ now: () => 0, out: { write: (s) => con.push(s) }, live: (s) => live.push(s) });
  r.log({ type: "page_start", n: 1, total: 2, item: { site: "housr", property: "A" } });
  r.log({ type: "info", message: "hi" });
  assert.equal(con.length, 1);
  assert.equal(live.length, 2);
});

test("a screen gets the run so far, new lines, then a new run; nothing can be changed", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "live-"));
  const liveFile = path.join(dir, "live.log"), lockFile = path.join(dir, "run.lock");
  const log = liveLog(liveFile);
  log.write("dropped\n");
  log.start(); log.write("one\n");
  fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid }));
  const server = createLiveServer({ liveFile, lockFile, pollMs: 20 });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = { host: "127.0.0.1", port: server.address().port };
  const code = (o) => new Promise((r) => http.request({ ...base, ...o }, (res) => { res.resume(); r(res.statusCode); }).end());
  const events = []; let got;
  const next = async (n) => { while (events.length < n) await new Promise((r) => { got = r; }); return events[n - 1]; };
  const req = http.get({ ...base, path: "/events" }, (res) => {
    let buf = ""; res.setEncoding("utf8");
    res.on("data", (d) => { buf += d; let k; while ((k = buf.indexOf("\n\n")) >= 0) { const m = /event: (\w+)\ndata: (.*)/.exec(buf.slice(0, k)); buf = buf.slice(k + 2); if (m) events.push([m[1], JSON.parse(m[2])]); } if (got) got(); });
    res.on("error", () => {});
  });
  req.on("error", () => {});
  try {
    let [name, d] = await next(1);
    assert.deepEqual([name, d.lines, d.running], ["reset", ["one"], true]);
    log.write("two\n");
    [name, d] = await next(2);
    assert.deepEqual([name, d.lines], ["more", ["two"]]);
    fs.writeFileSync(liveFile, "new\n");
    [name, d] = await next(3);
    assert.deepEqual([name, d.lines], ["reset", ["new"]]);
    assert.equal(await code({ path: "/" }), 200);
    assert.equal(await code({ path: "/", method: "POST" }), 405);
    assert.equal(await code({ path: "/../.env" }), 404);
    assert.equal(await code({ path: "/", headers: { host: "evil.example" } }), 403);
  } finally {
    req.destroy(); server.closeAllConnections(); await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

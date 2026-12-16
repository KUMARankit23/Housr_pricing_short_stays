// The live view of a run for phones and computers on the same Wi-Fi: a read-only page that follows
// state/live.log. It has no buttons or routes that start, stop or change anything.
"use strict";
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { readJson, alive } = require("./local.js");

const plainIp = (ip) => String(ip || "").replace(/^::ffff:/i, "").replace(/%.*$/, "");
const toInt = (ip) => ip.split(".").reduce((n, p) => n * 256 + Number(p), 0);
const isPrivate = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip);

/** Only this computer, or a device in the same subnet as the (private) address it connected to. */
function sameNetwork(remote, local, interfaces) {
  const r = plainIp(remote), l = plainIp(local);
  if (r === "127.0.0.1" || r === "::1") return true;
  if (!net.isIPv4(r) || !net.isIPv4(l) || !isPrivate(r) || !isPrivate(l)) return false;
  const own = Object.values(interfaces).flat().find((a) => a && a.address === l && net.isIPv4(a.address));
  if (!own) return false;
  const size = 2 ** (32 - toInt(own.netmask).toString(2).replace(/0/g, "").length);
  return Math.floor(toInt(r) / size) === Math.floor(toInt(l) / size);
}

/** The page must be opened by address, so another website cannot point its own name at this server. */
function hostAllowed(host, local) {
  const name = String(host || "").replace(/:\d+$/, "");
  return name === "localhost" || name === "127.0.0.1" || name === plainIp(local);
}

/** No links, folders or tokens on the page: only what was read. */
const clean = (line) => line
  .replace(/https?:\/\/\S+/g, "[link]")
  .replace(/(token["'=:\s]+)[^\s"',}]+/gi, "$1***")
  .replace(/[A-Za-z]:\\(?:[^\\\n]*\\)*/g, "");

function readRun(liveFile, lockFile) {
  let text = "", at = null;
  try { text = fs.readFileSync(liveFile, "utf8"); at = fs.statSync(liveFile).mtimeMs; } catch (e) { /* no run yet */ }
  const lock = readJson(lockFile, null);
  // A half-written last line waits for the next look.
  return { lines: text.split("\n").slice(0, -1).map(clean), running: !!(lock && lock.pid && alive(lock.pid)), at };
}

function createLiveServer({ liveFile, lockFile, pollMs = 500, interfaces = os.networkInterfaces, maxClients = 50 }) {
  const page = fs.readFileSync(path.join(__dirname, "live.html"));
  const clients = new Set();
  let last = readRun(liveFile, lockFile);
  const send = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  const timer = setInterval(() => {
    const now = readRun(liveFile, lockFile);
    const before = last;
    last = now;
    const grew = now.lines.length >= before.lines.length && before.lines.every((l, i) => l === now.lines[i]);
    if (!grew) { for (const c of clients) send(c, "reset", now); return; }
    const added = now.lines.slice(before.lines.length);
    if (added.length || now.running !== before.running) for (const c of clients) send(c, "more", { ...now, lines: added });
  }, pollMs);
  const ping = setInterval(() => { for (const c of clients) c.write(": ping\n\n"); }, 15000);

  const server = http.createServer((req, res) => {
    const end = (code, text) => { res.writeHead(code, { "content-type": "text/plain; charset=utf-8" }); res.end(text); };
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("cache-control", "no-store");
    if (!sameNetwork(req.socket.remoteAddress, req.socket.localAddress, interfaces())) return end(403, "Open this from the same Wi-Fi.");
    if (!hostAllowed(req.headers.host, req.socket.localAddress)) return end(403, "Open this by its address.");
    if (req.method !== "GET") return end(405, "View only.");
    if (req.url === "/") {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'"
      });
      return res.end(page);
    }
    if (req.url === "/events") {
      if (clients.size >= maxClients) return end(503, "Too many screens are open.");
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return send(res, "reset", last);
    }
    return end(404, "Not found");
  });
  server.on("close", () => { clearInterval(timer); clearInterval(ping); });
  return server;
}

/** Addresses to open on another device, the real network adapters first. */
function addresses(interfaces = os.networkInterfaces()) {
  const virtual = /vethernet|vmware|virtualbox|wsl|docker|bluetooth|loopback/i;
  return Object.entries(interfaces)
    .flatMap(([name, list]) => (list || []).map((a) => ({ name, ...a })))
    .filter((a) => net.isIPv4(a.address) && !a.internal && isPrivate(a.address) && !a.address.startsWith("169.254.") && !virtual.test(a.name))
    .map((a) => ({ name: a.name, address: a.address }));
}

module.exports = { createLiveServer, sameNetwork, hostAllowed, clean, addresses };

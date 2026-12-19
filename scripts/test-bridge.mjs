import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { sendRconCommand, stripMcFormatting } = require('../electron/rconClient.cjs');

const PORT = Number(process.env.MCHUB_BRIDGE_PORT || 4195);
const HOST = '127.0.0.1';

const clients = new Set();
let tailTimer = null;
let tailPath = null;
let tailOffset = 0;
let simEnabled = false;

function broadcast(eventName, payload) {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try {
      res.write(frame);
    } catch {
      clients.delete(res);
    }
  }
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 256 * 1024) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(data));
}

function stopTail() {
  if (tailTimer) {
    clearInterval(tailTimer);
    tailTimer = null;
  }
  tailPath = null;
  tailOffset = 0;
}

function startTail(filePath) {
  stopTail();
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    return { ok: false, error: `Log file does not exist: ${resolved}` };
  }
  tailPath = resolved;
  const st = fs.statSync(resolved);
  tailOffset = Math.max(0, st.size - 16 * 1024);

  tailTimer = setInterval(() => {
    if (!tailPath || !fs.existsSync(tailPath)) return;
    try {
      const stat = fs.statSync(tailPath);
      if (stat.size < tailOffset) tailOffset = 0; // rotated
      if (stat.size === tailOffset) return;
      const len = Math.min(stat.size - tailOffset, 128 * 1024);
      const buf = Buffer.alloc(len);
      const fd = fs.openSync(tailPath, 'r');
      try {
        fs.readSync(fd, buf, 0, len, tailOffset);
      } finally {
        fs.closeSync(fd);
      }
      const lastNl = buf.lastIndexOf(0x0a);
      if (lastNl < 0) return;
      const text = buf.subarray(0, lastNl).toString('utf8');
      tailOffset += lastNl + 1;
      const lines = text.split(/\r?\n/).filter(Boolean);
      if (lines.length > 0) {
        broadcast('log', { lines, ts: Date.now(), source: tailPath, simulated: false });
      }
    } catch {
      // ignore transient lock
    }
  }, 500);

  return { ok: true, filePath: resolved };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  if (url.pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      mode: 'web-test-bridge',
      tailActive: Boolean(tailTimer),
      tailPath,
      simEnabled,
      clients: clients.size,
      ts: Date.now(),
    });
  }

  if (url.pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  if (url.pathname === '/api/rcon' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const result = await sendRconCommand({
      host: body.host || '127.0.0.1',
      port: Number(body.port || 25700),
      password: String(body.password || ''),
      command: String(body.command || 'list'),
      timeoutMs: 4000,
    });
    if (result.ok) {
      const clean = stripMcFormatting(result.response);
      broadcast('log', { lines: [`[RCON] ${clean}`], ts: Date.now(), simulated: false });
      return sendJson(res, 200, { ok: true, response: clean });
    }
    return sendJson(res, 502, { ok: false, error: result.error });
  }

  if (url.pathname === '/api/tail/start' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body.logPath) return sendJson(res, 400, { ok: false, error: 'Missing logPath' });
    const resObj = startTail(String(body.logPath));
    return sendJson(res, resObj.ok ? 200 : 400, resObj);
  }

  if (url.pathname === '/api/tail/stop' && req.method === 'POST') {
    stopTail();
    return sendJson(res, 200, { ok: true });
  }

  if (url.pathname === '/api/sim/toggle' && req.method === 'POST') {
    const body = await readJsonBody(req);
    simEnabled = typeof body.enabled === 'boolean' ? body.enabled : !simEnabled;
    broadcast('sim', { enabled: simEnabled, ts: Date.now() });
    return sendJson(res, 200, { ok: true, simEnabled });
  }

  if (url.pathname === '/api/sim/event' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const payload = {
      type: body.type || 'chat',
      player: body.player || 'TestPlayer',
      message: body.message || 'Simulated QA message',
      ts: Date.now(),
      simulated: true,
    };
    broadcast('sim_event', payload);
    return sendJson(res, 200, { ok: true, event: payload });
  }

  return sendJson(res, 404, { ok: false, error: 'Not found' });
});

server.listen(PORT, HOST, () => {
  console.log(`[Mc Hub Test Bridge] Listening on http://${HOST}:${PORT}`);
  console.log('[Mc Hub Test Bridge] Endpoints: /api/health, /api/events (SSE), /api/rcon, /api/tail/start, /api/tail/stop, /api/sim/toggle, /api/sim/event');
});

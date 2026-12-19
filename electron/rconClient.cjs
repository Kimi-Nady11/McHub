'use strict';

const net = require('node:net');

const SERVERDATA_AUTH = 3;
const SERVERDATA_AUTH_RESPONSE = 2;
const SERVERDATA_EXECCOMMAND = 2;

function encodePacket(requestId, type, payload) {
  const body = Buffer.from(String(payload ?? ''), 'utf8');
  const len = 4 + 4 + body.length + 2;
  const buf = Buffer.alloc(4 + len);
  buf.writeInt32LE(len, 0);
  buf.writeInt32LE(requestId, 4);
  buf.writeInt32LE(type, 8);
  body.copy(buf, 12);
  buf[12 + body.length] = 0;
  buf[13 + body.length] = 0;
  return buf;
}

function stripMcFormatting(input) {
  return String(input || '').replace(/§[0-9a-fk-or]/gi, '').trim();
}

/**
 * Persistent TCP Source RCON client.
 * Keeps a single authenticated socket open per server to eliminate
 * "Thread RCON Client /127.0.0.1 started / shutting down" spam in logs.
 */
class PersistentRconClient {
  constructor() {
    this.socket = null;
    this.host = '127.0.0.1';
    this.port = 25700;
    this.password = '';
    this.connected = false;
    this.authed = false;
    this.connectingPromise = null;
    this.buffer = Buffer.alloc(0);
    this.nextId = 100;
    this.pending = new Map(); // id -> { resolve, timer, chunks, isAuth, endId }
    this.queue = Promise.resolve();
    this.lastFailAt = 0;
  }

  configure({ host = '127.0.0.1', port, password }) {
    const p = Number(port);
    const pwd = String(password || '');
    const changed = this.host !== host || this.port !== p || this.password !== pwd;
    if (changed) {
      this.close();
      this.host = host;
      this.port = p;
      this.password = pwd;
      this.lastFailAt = 0;
    }
  }

  isConnected() {
    return this.connected && this.authed && Boolean(this.socket && !this.socket.destroyed);
  }

  close() {
    this.connected = false;
    this.authed = false;
    this.connectingPromise = null;
    this.buffer = Buffer.alloc(0);
    for (const req of this.pending.values()) {
      clearTimeout(req.timer);
      req.resolve({ ok: false, response: '', error: 'RCON connection closed' });
    }
    this.pending.clear();
    if (this.socket) {
      try {
        this.socket.removeAllListeners();
        this.socket.destroy();
      } catch { /* ignore */ }
      this.socket = null;
    }
  }

  connect(timeoutMs = 3500) {
    if (this.isConnected()) return Promise.resolve({ ok: true });
    if (this.connectingPromise) return this.connectingPromise;
    if (!this.port || !Number.isFinite(this.port) || !this.password) {
      return Promise.resolve({ ok: false, error: 'RCON port or password not configured' });
    }
    // Avoid hammering refused sockets during startup
    if (Date.now() - this.lastFailAt < 4000) {
      return Promise.resolve({ ok: false, error: 'RCON waiting to reconnect' });
    }

    this.connectingPromise = new Promise((resolve) => {
      const socket = new net.Socket();
      this.socket = socket;
      this.buffer = Buffer.alloc(0);
      this.authed = false;
      let settled = false;

      const finish = (res) => {
        if (settled) return;
        settled = true;
        this.connectingPromise = null;
        if (!res.ok) {
          this.lastFailAt = Date.now();
          this.close();
        }
        resolve(res);
      };

      const authTimer = setTimeout(() => {
        finish({ ok: false, error: `RCON connect/auth timed out after ${timeoutMs}ms` });
      }, timeoutMs);

      const authId = this.nextId++;
      this.pending.set(authId, {
        isAuth: true,
        timer: authTimer,
        chunks: [],
        resolve: (res) => finish(res),
      });

      socket.on('error', (err) => {
        clearTimeout(authTimer);
        if (!settled) {
          finish({ ok: false, error: err?.message || 'RCON connection failed' });
        } else {
          this.close();
        }
      });

      socket.on('close', () => {
        clearTimeout(authTimer);
        if (!settled) {
          finish({ ok: false, error: 'RCON socket closed' });
        } else {
          this.close();
        }
      });

      socket.on('data', (data) => this._handleData(data));

      socket.connect(this.port, this.host, () => {
        this.connected = true;
        try {
          socket.write(encodePacket(authId, SERVERDATA_AUTH, this.password));
        } catch (err) {
          clearTimeout(authTimer);
          finish({ ok: false, error: err?.message || 'RCON auth write failed' });
        }
      });
    });

    return this.connectingPromise;
  }

  _handleData(data) {
    this.buffer = Buffer.concat([this.buffer, data]);
    while (this.buffer.length >= 4) {
      const packetLen = this.buffer.readInt32LE(0);
      if (packetLen < 10 || packetLen > 4 * 1024 * 1024) {
        this.close();
        return;
      }
      if (this.buffer.length < 4 + packetLen) break;

      const packet = this.buffer.subarray(4, 4 + packetLen);
      this.buffer = this.buffer.subarray(4 + packetLen);

      const id = packet.readInt32LE(0);
      const type = packet.readInt32LE(4);
      const body = packet.subarray(8, packet.length - 2).toString('utf8');

      // Auth rejection returns id === -1
      if (!this.authed && (id === -1 || type === SERVERDATA_AUTH_RESPONSE)) {
        for (const [reqId, req] of this.pending.entries()) {
          if (req.isAuth) {
            clearTimeout(req.timer);
            this.pending.delete(reqId);
            if (id === -1) {
              req.resolve({ ok: false, error: 'RCON authentication rejected (check password)' });
            } else {
              this.authed = true;
              req.resolve({ ok: true });
            }
            break;
          }
        }
        continue;
      }

      // Match either data packet (cmdId) or end-marker echo packet (endId)
      for (const [cmdId, req] of this.pending.entries()) {
        if (req.isAuth) continue;
        if (id === cmdId) {
          req.chunks.push(body);
          break;
        }
        if (id === req.endId) {
          clearTimeout(req.timer);
          this.pending.delete(cmdId);
          req.resolve({ ok: true, response: req.chunks.join('') });
          break;
        }
      }
    }
  }

  /**
   * Queue commands sequentially over the persistent socket so responses never interleave.
   */
  send(command, timeoutMs = 4500) {
    const run = async () => {
      const conn = await this.connect(Math.min(timeoutMs, 3500));
      if (!conn.ok) return { ok: false, response: '', error: conn.error };
      if (!this.isConnected()) return { ok: false, response: '', error: 'RCON not connected' };

      return new Promise((resolve) => {
        const cmdId = this.nextId++;
        const endId = this.nextId++;
        if (this.nextId > 0x70000000) this.nextId = 100;

        const timer = setTimeout(() => {
          const pending = this.pending.get(cmdId);
          this.pending.delete(cmdId);
          if (pending && pending.chunks.length > 0) {
            resolve({ ok: true, response: pending.chunks.join('') });
          } else {
            resolve({ ok: false, response: '', error: `RCON timeout after ${timeoutMs}ms` });
          }
        }, timeoutMs);

        this.pending.set(cmdId, {
          isAuth: false,
          endId,
          chunks: [],
          timer,
          resolve,
        });

        try {
          this.socket.write(encodePacket(cmdId, SERVERDATA_EXECCOMMAND, command));
          // Empty packet of invalid type 0 triggers "Unknown request 0" echo for multi-packet framing
          this.socket.write(encodePacket(endId, 0, ''));
        } catch (err) {
          clearTimeout(timer);
          this.pending.delete(cmdId);
          this.close();
          resolve({ ok: false, response: '', error: err?.message || 'RCON write failed' });
        }
      });
    };

    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }
}

/**
 * One-shot helper kept for standalone tools (e.g. scripts/test-bridge.mjs).
 */
async function sendRconCommand({ host = '127.0.0.1', port, password, command, timeoutMs = 4500 }) {
  const client = new PersistentRconClient();
  client.configure({ host, port, password });
  try {
    return await client.send(command, timeoutMs);
  } finally {
    client.close();
  }
}

module.exports = {
  PersistentRconClient,
  sendRconCommand,
  stripMcFormatting,
};

/**
 * Zero-dependency Redis RESP2 TCP/TLS Client for BloodLink Ethiopia.
 * Supports AUTH, PING, INCR, PEXPIRE, PUBLISH, SUBSCRIBE, and graceful QUIT.
 * Never throws unhandled socket errors during temporary Redis outages.
 */

import net from 'node:net';
import tls from 'node:tls';

export function parseRedisUrl(rawUrl) {
  const u = new URL(rawUrl);
  const useTls = u.protocol === 'rediss:';
  return {
    host: u.hostname || '127.0.0.1',
    port: Number(u.port || 6379),
    username: u.username ? decodeURIComponent(u.username) : null,
    password: u.password ? decodeURIComponent(u.password) : null,
    useTls,
  };
}

export function encodeRespCommand(args) {
  const parts = [`*${args.length}\r\n`];
  for (const arg of args) {
    const str = String(arg);
    parts.push(`$${Buffer.byteLength(str, 'utf8')}\r\n${str}\r\n`);
  }
  return parts.join('');
}

function tryDecodeRespFrame(buf) {
  if (buf.length === 0) return null;
  const prefix = String.fromCharCode(buf[0]);
  const lineEnd = buf.indexOf('\r\n');
  if (lineEnd === -1) return null;
  const line = buf.subarray(1, lineEnd).toString('utf8');

  if (prefix === '+' || prefix === '-' || prefix === ':') {
    const val = prefix === ':' ? Number(line) : prefix === '-' ? new Error(line) : line;
    return { value: val, rest: buf.subarray(lineEnd + 2) };
  }
  if (prefix === '$') {
    const len = Number(line);
    if (len === -1) return { value: null, rest: buf.subarray(lineEnd + 2) };
    const start = lineEnd + 2;
    const end = start + len;
    if (buf.length < end + 2) return null;
    return { value: buf.subarray(start, end).toString('utf8'), rest: buf.subarray(end + 2) };
  }
  if (prefix === '*') {
    const count = Number(line);
    if (count === -1) return { value: null, rest: buf.subarray(lineEnd + 2) };
    let rest = buf.subarray(lineEnd + 2);
    const arr = [];
    for (let i = 0; i < count; i++) {
      const next = tryDecodeRespFrame(rest);
      if (!next) return null;
      arr.push(next.value);
      rest = next.rest;
    }
    return { value: arr, rest };
  }
  return null;
}

export class RedisRespClient {
  /**
   * @param {string} redisUrl
   * @param {{ timeoutMs?: number, onMessage?: ((channel: string, message: string) => void) | null }} [options]
   */
  constructor(redisUrl, { timeoutMs = 2000, onMessage = null } = {}) {
    this.config = parseRedisUrl(redisUrl);
    this.timeoutMs = timeoutMs;
    this.onMessage = onMessage;
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.pending = [];
    this.connected = false;
    this.closed = false;
    this.subscribedChannels = new Set();
  }

  async connect() {
    if (this.closed) throw new Error('Redis client closed');
    if (this.connected && this.socket && !this.socket.destroyed) return;

    await new Promise((resolve, reject) => {
      const sock = this.config.useTls
        ? tls.connect({ host: this.config.host, port: this.config.port, rejectUnauthorized: true })
        : net.createConnection({ host: this.config.host, port: this.config.port });

      const timer = setTimeout(() => {
        sock.destroy(new Error('Redis connection timeout'));
        reject(new Error('Redis connection timeout'));
      }, this.timeoutMs);

      sock.once('connect', () => {
        clearTimeout(timer);
        this.socket = sock;
        this.connected = true;
        resolve();
      });
      sock.once('error', (err) => {
        clearTimeout(timer);
        this.connected = false;
        reject(err);
      });
      sock.on('data', (chunk) => this._handleData(chunk));
      sock.on('close', () => {
        this.connected = false;
        this._drainPending(new Error('Redis connection closed'));
      });
      sock.on('error', (err) => {
        this.connected = false;
        this._drainPending(err);
      });
    });

    if (this.config.password) {
      if (this.config.username) {
        await this.sendCommand(['AUTH', this.config.username, this.config.password]);
      } else {
        await this.sendCommand(['AUTH', this.config.password]);
      }
    }
  }

  _drainPending(err) {
    while (this.pending.length > 0) {
      const waiter = this.pending.shift();
      clearTimeout(waiter.timer);
      waiter.reject(err);
    }
  }

  _handleData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length > 0) {
      const decoded = tryDecodeRespFrame(this.buffer);
      if (!decoded) break;
      this.buffer = decoded.rest;

      if (
        Array.isArray(decoded.value) &&
        decoded.value[0] === 'message' &&
        decoded.value.length === 3 &&
        this.onMessage
      ) {
        this.onMessage(String(decoded.value[1]), String(decoded.value[2]));
        continue;
      }

      const waiter = this.pending.shift();
      if (waiter) {
        clearTimeout(waiter.timer);
        if (decoded.value instanceof Error) waiter.reject(decoded.value);
        else waiter.resolve(decoded.value);
      }
    }
  }

  async sendCommand(args) {
    if (!this.socket || this.socket.destroyed || !this.connected) {
      await this.connect();
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.pending.findIndex((w) => w.reject === reject);
        if (idx >= 0) this.pending.splice(idx, 1);
        reject(new Error(`Redis command timeout: ${args[0]}`));
      }, this.timeoutMs);
      this.pending.push({ resolve, reject, timer });
      this.socket.write(encodeRespCommand(args));
    });
  }

  async subscribe(channel) {
    this.subscribedChannels.add(channel);
    await this.sendCommand(['SUBSCRIBE', channel]);
  }

  async close() {
    this.closed = true;
    this.connected = false;
    this._drainPending(new Error('Redis client shutting down'));
    if (this.socket && !this.socket.destroyed) {
      const sock = this.socket;
      try {
        sock.write(encodeRespCommand(['QUIT']));
      } catch {
        // ignore write failure during shutdown
      }
      sock.end();
      setTimeout(() => {
        if (!sock.destroyed) sock.destroy();
      }, 100).unref();
    }
    this.socket = null;
  }
}

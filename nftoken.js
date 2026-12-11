#!/usr/bin/env node
'use strict';

const https = require('node:https');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const readline = require('node:readline');
const { spawn } = require('node:child_process');

const HOST = 'nftoken.comdev.cyou';
const BASE_URL = `https://${HOST}`;
const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36';
const REQUEST_TIMEOUT = 30000;
const GENERATE_TIMEOUT = 180000;
const VERIFY_TIMEOUT = 180000;
const CACHE_DIR = path.join(os.homedir(), '.nftoken');
const EXTENSION_DIR = process.env.NFTOKEN_EXTENSION
  ? path.resolve(process.env.NFTOKEN_EXTENSION)
  : path.join(__dirname, 'extension');
const PROFILE_DIR = path.join(CACHE_DIR, 'browser');
const CHROME_CIPHERS = [
  'TLS_AES_128_GCM_SHA256',
  'TLS_AES_256_GCM_SHA384',
  'TLS_CHACHA20_POLY1305_SHA256',
  'ECDHE-ECDSA-AES128-GCM-SHA256',
  'ECDHE-RSA-AES128-GCM-SHA256',
  'ECDHE-ECDSA-AES256-GCM-SHA384',
  'ECDHE-RSA-AES256-GCM-SHA384',
  'ECDHE-ECDSA-CHACHA20-POLY1305',
  'ECDHE-RSA-CHACHA20-POLY1305',
  'ECDHE-RSA-AES128-SHA',
  'ECDHE-RSA-AES256-SHA',
  'AES128-GCM-SHA256',
  'AES256-GCM-SHA384',
  'AES128-SHA',
  'AES256-SHA'
].join(':');

const colors = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const paint = (code, text) => (colors ? `\u001b[${code}m${text}\u001b[0m` : text);
const bold = (text) => paint('1', text);
const dim = (text) => paint('2', text);
const red = (text) => paint('31', text);
const green = (text) => paint('32', text);
const yellow = (text) => paint('33', text);
const cyan = (text) => paint('36', text);

const agent = new https.Agent({
  keepAlive: true,
  ciphers: CHROME_CIPHERS,
  ALPNProtocols: ['http/1.1'],
  minVersion: 'TLSv1.2'
});

class AppError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'AppError';
    this.cause = cause;
  }
}

class BrowserClosedError extends AppError {
  constructor() {
    super('Browser ditutup sebelum verifikasi selesai.');
    this.fatal = true;
  }
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function formatNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString('id-ID') : '-';
}

function flag(code) {
  if (!code || typeof code !== 'string') return '🌐';
  const normalized = code.trim().toUpperCase() === 'UK' ? 'GB' : code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(normalized)) return '🌐';
  return String.fromCodePoint(0x1f1e6 + normalized.charCodeAt(0) - 65, 0x1f1e6 + normalized.charCodeAt(1) - 65);
}

function headerValue(value) {
  return String(value).replace(/\s+/g, ' ').trim();
}

function browserHeaders(extra = {}) {
  return {
    'user-agent': USER_AGENT,
    accept: 'application/json, text/plain, */*',
    'accept-language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
    'sec-ch-ua': '"Not:A-Brand";v="8", "Chromium";v="156"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Linux"',
    'sec-fetch-dest': 'empty',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'same-origin',
    referer: `${BASE_URL}/`,
    origin: BASE_URL,
    ...extra
  };
}

function createDecoder(encoding) {
  if (!encoding || encoding === 'identity') return null;
  if (encoding === 'br') return zlib.createBrotliDecompress();
  if (encoding === 'gzip' || encoding === 'x-gzip') return zlib.createGunzip();
  if (encoding === 'deflate') return zlib.createInflate();
  throw new AppError(`Encoding respons tidak didukung: ${encoding}.`);
}

function decodeBuffer(buffer, encoding) {
  if (!encoding || encoding === 'identity') return buffer.toString('utf8');
  if (encoding === 'br') return zlib.brotliDecompressSync(buffer).toString('utf8');
  if (encoding === 'gzip' || encoding === 'x-gzip') return zlib.gunzipSync(buffer).toString('utf8');
  if (encoding === 'deflate') return zlib.inflateSync(buffer).toString('utf8');
  throw new AppError(`Encoding respons tidak didukung: ${encoding}.`);
}

function requestOptions(method, requestPath, body, extraHeaders = {}) {
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const headers = browserHeaders({
    ...(payload ? { 'content-type': 'application/json', 'content-length': String(payload.length) } : {}),
    ...extraHeaders
  });
  return {
    payload,
    options: {
      host: HOST,
      port: 443,
      method,
      path: requestPath,
      headers,
      agent,
      timeout: REQUEST_TIMEOUT
    }
  };
}

function httpRequest(method, requestPath, body, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const { payload, options } = requestOptions(method, requestPath, body, extraHeaders);
    const request = https.request(options, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const raw = Buffer.concat(chunks);
        let text;
        try {
          text = decodeBuffer(raw, headerValue(response.headers['content-encoding'] || ''));
        } catch (error) {
          reject(error);
          return;
        }
        resolve({
          status: response.statusCode,
          ok: response.statusCode >= 200 && response.statusCode < 300,
          headers: response.headers,
          text
        });
      });
      response.on('error', (error) => reject(new AppError('Koneksi ke server terputus.', error)));
      response.on('aborted', () => reject(new AppError('Koneksi ke server terputus.')));
    });
    request.on('error', (error) => {
      if (error.code === 'ETIMEDOUT' || error.message === 'timeout') {
        reject(new AppError('Koneksi ke server timeout. Coba lagi.'));
        return;
      }
      reject(new AppError(`Gagal menghubungi server: ${error.message}`));
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    if (payload) request.write(payload);
    request.end();
  });
}

async function apiJson(method, requestPath, body) {
  const response = await httpRequest(method, requestPath, body);
  let data = null;
  try {
    data = response.text ? JSON.parse(response.text) : null;
  } catch {
    data = null;
  }
  if (response.status === 429) {
    const error = new AppError('Situs menolak permintaan (HTTP 429). Coba lagi beberapa saat lagi.');
    error.status = 429;
    error.data = data;
    throw error;
  }
  if (!response.ok) {
    if (data === null && /<html/i.test(response.text)) {
      const error = new AppError('Situs mengembalikan halaman verifikasi. Coba lagi.');
      error.status = response.status;
      throw error;
    }
    const error = new AppError(serverMessage(data, response.status));
    error.status = response.status;
    error.data = data;
    throw error;
  }
  if (data === null) throw new AppError('Respons server bukan JSON yang valid.');
  return data;
}

let countriesCache = null;
let countriesCachedAt = 0;

async function fetchCountries(force = false) {
  if (!force && countriesCache && Date.now() - countriesCachedAt < 300000) return countriesCache;
  const data = await apiJson('GET', '/api/countries?limit=250');
  if (!data.status || !data.data || !Array.isArray(data.data.countries)) {
    throw new AppError(data.error || 'Daftar negara tidak tersedia.');
  }
  countriesCache = data.data;
  countriesCachedAt = Date.now();
  return countriesCache;
}

async function fetchCountry(code) {
  const data = await apiJson('GET', `/api/countries?country=${encodeURIComponent(code)}`);
  if (!data.status || !data.data) throw new AppError(data.error || `Detail negara ${code} tidak tersedia.`);
  return data.data;
}

async function fetchCaptchaConfig() {
  const data = await apiJson('GET', '/api/hcaptcha');
  return {
    enabled: Boolean(data.enabled),
    siteKey: typeof data.siteKey === 'string' ? data.siteKey : ''
  };
}

function unwrapApi(payload) {
  if (payload && payload.status === true && payload.data) return payload.data;
  return payload;
}

async function browserApiJson(session, requestPath) {
  const result = await session.evaluate(
    `(async () => {
      const response = await fetch(${JSON.stringify(requestPath)}, {
        credentials: 'same-origin',
        cache: 'no-store'
      });
      const text = await response.text();
      return {
        status: response.status,
        contentType: response.headers.get('content-type') || '',
        text
      };
    })()`,
    30000
  );
  if (!result || result.status !== 200) {
    throw new AppError(
      `Server menolak permintaan (HTTP ${result ? result.status : '?'}). Coba lagi beberapa saat lagi.`
    );
  }
  try {
    return JSON.parse(result.text);
  } catch {
    throw new AppError('Respons server bukan JSON yang valid.');
  }
}

function parseSseBlock(block) {
  const normalized = block.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const dataLines = [];
  for (const line of normalized.split('\n')) {
    if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
  }
  if (!dataLines.length) return null;
  const text = dataLines.join('\n');
  if (text === '[DONE]') return { type: 'done' };
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function errorText(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const nested = value.error ?? value.message;
    if (typeof nested === 'string' && nested) return nested;
    if (nested && typeof nested === 'object' && typeof nested.message === 'string') return nested.message;
    try {
      return JSON.stringify(value);
    } catch {
      return 'Terjadi kesalahan.';
    }
  }
  return 'Terjadi kesalahan.';
}

function serverMessage(data, status) {
  if (data) {
    const value = data.error ?? data.message;
    if (typeof value === 'string' && value) return value;
    if (value && typeof value === 'object' && typeof value.message === 'string' && value.message) {
      return value.message;
    }
  }
  return `Permintaan gagal (HTTP ${status}).`;
}

function normalizeErrors(values) {
  if (!Array.isArray(values)) return [];
  return values.map(errorText).filter(Boolean);
}

function streamGenerate(body) {
  return new Promise((resolve, reject) => {
    const { payload, options } = requestOptions('POST', '/api/generate', body);
    let settled = false;
    let timer = null;
    const finish = (handler, value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      handler(value);
    };
    const request = https.request(options, (response) => {
      const status = response.statusCode;
      const contentType = headerValue(response.headers['content-type'] || '');
      response.on('aborted', () => finish(reject, new AppError('Koneksi generate terputus.')));
      response.on('error', (error) => finish(reject, new AppError('Koneksi generate terputus.', error)));
      if (!contentType.includes('text/event-stream')) {
        const chunks = [];
        const decoder = (() => {
          try {
            return createDecoder(headerValue(response.headers['content-encoding'] || ''));
          } catch (error) {
            finish(reject, error);
            return null;
          }
        })();
        if (!decoder && settled) return;
        const stream = decoder ? response.pipe(decoder) : response;
        stream.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        stream.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let data = null;
          try {
            data = text ? JSON.parse(text) : null;
          } catch {
            data = null;
          }
          if (status >= 200 && status < 300 && data) {
            const tokens = Array.isArray(data.data) ? data.data : [];
            const errors = normalizeErrors(data.errors);
            const grace =
              data.graceToken
                ? { token: data.graceToken, expiresAt: Number(data.graceExpiresAt) || 0 }
                : null;
            finish(resolve, { tokens, errors, grace });
            return;
          }
          const message =
            data !== null
              ? serverMessage(data, status)
              : /<html/i.test(text)
                ? 'Situs mengembalikan halaman verifikasi. Coba lagi.'
                : `Generate gagal (HTTP ${status}).`;
          const error = new AppError(message);
          error.status = status;
          error.data = data;
          finish(reject, error);
        });
        stream.on('error', (error) => finish(reject, new AppError('Koneksi generate terputus.', error)));
        return;
      }

      const tokens = [];
      const errors = [];
      let grace = null;
      let buffer = '';
      const decoder = (() => {
        try {
          return createDecoder(headerValue(response.headers['content-encoding'] || ''));
        } catch (error) {
          finish(reject, error);
          return null;
        }
      })();
      if (!decoder && settled) return;
      const stream = decoder ? response.pipe(decoder) : response;
      stream.setEncoding('utf8');
      const handleEvent = (event) => {
        if (!event || typeof event !== 'object') return;
        if (event.type === 'grace' && event.graceToken) {
          grace = { token: event.graceToken, expiresAt: Number(event.graceExpiresAt) || 0 };
          return;
        }
        if (event.type === 'progress') return;
        if (event.type === 'token' && event.token) {
          tokens.push(event.token);
          return;
        }
        if (event.type === 'error') {
          errors.push(errorText(event.error));
          return;
        }
        if (event.type === 'done') {
          if (event.summary && event.summary.graceToken) {
            grace = {
              token: event.summary.graceToken,
              expiresAt: Number(event.summary.graceExpiresAt) || 0
            };
          }
          finish(resolve, { tokens, errors, grace });
          request.destroy();
        }
      };
      stream.on('data', (chunk) => {
        buffer += chunk;
        if (buffer.includes('\r')) buffer = buffer.replace(/\r\n/g, '\n');
        let index = buffer.indexOf('\n\n');
        while (index !== -1) {
          const block = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          handleEvent(parseSseBlock(block));
          index = buffer.indexOf('\n\n');
        }
      });
      stream.on('end', () => {
        if (buffer.trim()) handleEvent(parseSseBlock(buffer));
        finish(resolve, { tokens, errors, grace });
      });
      stream.on('error', (error) => finish(reject, new AppError('Koneksi generate terputus.', error)));
    });
    timer = setTimeout(() => {
      request.destroy();
      finish(reject, new AppError('Generate timeout. Coba lagi.'));
    }, GENERATE_TIMEOUT);
    timer.unref();
    request.on('error', (error) => {
      if (settled) return;
      if (error.code === 'ETIMEDOUT' || error.message === 'timeout') {
        finish(reject, new AppError('Koneksi ke server timeout. Coba lagi.'));
        return;
      }
      finish(reject, new AppError(`Gagal menghubungi server: ${error.message}`));
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.write(payload);
    request.end();
  });
}

async function runGenerate(country) {
  const body = {
    count: 1,
    country,
    stream: true,
    excludeEmails: []
  };
  const result = await streamGenerate(body);
  for (const message of result.errors) console.log(yellow(`Peringatan: ${message}`));
  if (!result.tokens.length) {
    throw new AppError(result.errors[0] || 'Tidak ada token yang berhasil dibuat.');
  }
  countriesCache = null;
  return result.tokens;
}

function findInPath(names) {
  const directories = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const name of names) {
    for (const directory of directories) {
      const candidate = path.join(directory, name);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch {
        continue;
      }
    }
  }
  return null;
}

function findChrome() {
  const override = process.env.CHROME_PATH;
  if (override) {
    try {
      fs.accessSync(override, fs.constants.X_OK);
      return override;
    } catch {
      return null;
    }
  }
  if (process.platform === 'linux') {
    return findInPath(['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable', 'brave-browser', 'microsoft-edge']);
  }
  if (process.platform === 'darwin') {
    const candidates = [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
    ];
    for (const candidate of candidates) {
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch {
        continue;
      }
    }
    return null;
  }
  if (process.platform === 'win32') {
    const roots = [
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA
    ].filter(Boolean);
    const relatives = [
      'Google\\Chrome\\Application\\chrome.exe',
      'Chromium\\Application\\chrome.exe',
      'Microsoft\\Edge\\Application\\msedge.exe',
      'BraveSoftware\\Brave-Browser\\Application\\brave.exe'
    ];
    for (const root of roots) {
      for (const relative of relatives) {
        const candidate = path.join(root, relative);
        try {
          fs.accessSync(candidate, fs.constants.X_OK);
          return candidate;
        } catch {
          continue;
        }
      }
    }
  }
  return null;
}

function canOpenBrowser() {
  return Boolean(findChrome());
}

function needsHeadless() {
  return process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
}

function waitForFile(file, timeout, state) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (state.error) {
        reject(new AppError(`Gagal membuka browser: ${state.error.message}`));
        return;
      }
      if (state.exited) {
        reject(new AppError('Browser ditutup sebelum siap.'));
        return;
      }
      try {
        const text = fs.readFileSync(file, 'utf8').trim();
        const port = Number(text.split('\n')[0]);
        if (Number.isInteger(port) && port > 0) {
          resolve(port);
          return;
        }
      } catch {
        if (Date.now() - started > timeout) {
          reject(new AppError('Browser tidak merespons. Coba lagi.'));
          return;
        }
      }
      if (Date.now() - started > timeout) {
        reject(new AppError('Browser tidak siap. Coba lagi.'));
        return;
      }
      setTimeout(tick, 100);
    };
    tick();
  });
}

async function waitForTarget(port, timeout) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const target = targets.find(
        (item) => item.type === 'page' && typeof item.url === 'string' && item.url.includes(HOST)
      );
      if (target && target.webSocketDebuggerUrl) return target;
    } catch {
      continue;
    }
    await sleep(200);
  }
  throw new AppError('Halaman NFToken tidak terbuka di browser.');
}

class BrowserSession {
  constructor(ws, child, profile) {
    this.ws = ws;
    this.child = child;
    this.profile = profile;
    this.nextId = 0;
    this.pending = new Map();
    this.closed = false;
    this.closing = false;
    this.extensionContextId = null;
    ws.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.method === 'Runtime.executionContextCreated') {
        const context = message.params && message.params.context;
        if (context && typeof context.origin === 'string' && context.origin.startsWith('chrome-extension://')) {
          this.extensionContextId = context.id;
        }
      } else if (message.method === 'Runtime.executionContextsCleared') {
        this.extensionContextId = null;
      }
      if (message.id) {
        const entry = this.pending.get(message.id);
        if (!entry) return;
        this.pending.delete(message.id);
        if (message.error) {
          entry.reject(new AppError(message.error.message || 'Perintah browser gagal.'));
          return;
        }
        entry.resolve(message.result || {});
      }
    });
    ws.addEventListener('close', () => {
      this.closed = true;
      for (const entry of this.pending.values()) entry.reject(new BrowserClosedError());
      this.pending.clear();
    });
    ws.addEventListener('error', () => {
      this.closed = true;
      for (const entry of this.pending.values()) entry.reject(new BrowserClosedError());
      this.pending.clear();
    });
  }

  static async connect(wsUrl, child, profile) {
    if (typeof WebSocket !== 'function') {
      throw new AppError('Node.js ini tidak mendukung WebSocket. Gunakan Node.js 22 atau lebih baru.');
    }
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      const onOpen = () => {
        ws.removeEventListener('error', onError);
        resolve();
      };
      const onError = () => {
        ws.removeEventListener('open', onOpen);
        reject(new AppError('Gagal terhubung ke browser.'));
      };
      ws.addEventListener('open', onOpen, { once: true });
      ws.addEventListener('error', onError, { once: true });
    });
    const session = new BrowserSession(ws, child, profile);
    await session.send('Page.enable');
    await session.send('Runtime.enable');
    return session;
  }

  send(method, params = {}, timeout = 15000) {
    if (this.closed) return Promise.reject(new BrowserClosedError());
    return new Promise((resolve, reject) => {
      const messageId = ++this.nextId;
      const timer = setTimeout(() => {
        this.pending.delete(messageId);
        reject(new AppError(`Perintah browser timeout: ${method}.`));
      }, timeout);
      timer.unref();
      this.pending.set(messageId, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        }
      });
      try {
        this.ws.send(JSON.stringify({ id: messageId, method, params }));
      } catch {
        clearTimeout(timer);
        this.pending.delete(messageId);
        reject(new BrowserClosedError());
      }
    });
  }

  async evaluate(expression, timeout = 15000) {
    const response = await this.send(
      'Runtime.evaluate',
      {
        expression,
        awaitPromise: true,
        returnByValue: true
      },
      timeout
    );
    if (response.exceptionDetails) {
      const text =
        (response.exceptionDetails.exception && response.exceptionDetails.exception.description) ||
        response.exceptionDetails.text ||
        'Perintah browser gagal.';
      throw new AppError(String(text).split('\n')[0]);
    }
    return response.result ? response.result.value : undefined;
  }

  async evaluateExtension(expression, timeout = 5000) {
    if (this.extensionContextId === null) return undefined;
    const response = await this.send(
      'Runtime.evaluate',
      {
        expression,
        contextId: this.extensionContextId,
        awaitPromise: true,
        returnByValue: true
      },
      timeout
    );
    if (response.exceptionDetails) {
      const text =
        (response.exceptionDetails.exception && response.exceptionDetails.exception.description) ||
        response.exceptionDetails.text ||
        'Perintah browser gagal.';
      throw new AppError(String(text).split('\n')[0]);
    }
    return response.result ? response.result.value : undefined;
  }

  async close() {
    if (this.closing) return;
    this.closing = true;
    try {
      await Promise.race([this.send('Browser.close'), sleep(2000)]);
    } catch {
      this.closed = true;
    }
    try {
      this.ws.close();
    } catch {
      this.closed = true;
    }
    if (this.child.exitCode === null) {
      try {
        this.child.kill();
      } catch {
        this.closed = true;
      }
    }
    await sleep(600);
    if (this.child.exitCode === null) {
      try {
        this.child.kill('SIGKILL');
      } catch {
        this.closed = true;
      }
    }
  }
}

function findSolverExtension() {
  try {
    fs.accessSync(path.join(EXTENSION_DIR, 'manifest.json'), fs.constants.R_OK);
    return EXTENSION_DIR;
  } catch {
    return null;
  }
}

function browserProfileInUse() {
  try {
    const target = fs.readlinkSync(path.join(PROFILE_DIR, 'SingletonLock'));
    const pid = Number(target.slice(target.lastIndexOf('-') + 1));
    if (!Number.isInteger(pid) || pid <= 0) return false;
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return Boolean(error && error.code === 'EPERM');
  }
}

async function launchBrowser() {
  const executable = findChrome();
  if (!executable) throw new AppError('Chrome atau Chromium tidak ditemukan.');
  fs.mkdirSync(PROFILE_DIR, { recursive: true, mode: 0o700 });
  if (browserProfileInUse()) {
    throw new AppError('Profil browser sedang dipakai proses lain. Tutup browser NFToken yang masih terbuka.');
  }
  try {
    fs.rmSync(path.join(PROFILE_DIR, 'DevToolsActivePort'), { force: true });
  } catch {
    // File port lama yang tidak bisa dihapus tidak menghalangi Chrome menulis port baru.
  }
  const state = { error: null, exited: false };
  const sandboxFlags =
    process.platform === 'linux' && typeof process.getuid === 'function' && process.getuid() === 0
      ? ['--no-sandbox', '--disable-dev-shm-usage']
      : [];
  const extension = findSolverExtension();
  const args = [
    '--remote-debugging-port=0',
    `--user-data-dir=${PROFILE_DIR}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-features=Translate,MediaRouter',
    '--window-size=1280,900',
    '--hide-scrollbars',
    '--mute-audio',
    ...sandboxFlags
  ];
  if (needsHeadless()) args.push('--headless=new');
  if (extension) {
    args.push(`--load-extension=${extension}`, `--disable-extensions-except=${extension}`);
  } else {
    args.push('--disable-extensions');
  }
  args.push(`${BASE_URL}/`);
  const child = spawn(executable, args, { stdio: 'ignore' });
  child.on('error', (error) => {
    state.error = error;
  });
  child.on('exit', () => {
    state.exited = true;
  });
  try {
    const port = await waitForFile(path.join(PROFILE_DIR, 'DevToolsActivePort'), 30000, state);
    const target = await waitForTarget(port, 30000);
    return await BrowserSession.connect(target.webSocketDebuggerUrl, child, PROFILE_DIR);
  } catch (error) {
    try {
      child.kill();
    } catch {
      state.exited = true;
    }
    throw error;
  }
}

async function poll(check, timeout, interval, message) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      if (error && error.fatal) throw error;
    }
    await sleep(interval);
  }
  throw new AppError(message || 'Waktu habis.');
}

const CAPTCHA_PATCH = `(() => {
  if (window.__nftCaptchaPatched) {
    window.__nftCaptchaToken = null;
    window.__nftCaptchaBlocked = [];
    return 'reset';
  }
  window.__nftCaptchaPatched = true;
  window.__nftCaptchaToken = null;
  window.__nftCaptchaBlocked = [];
  const originalFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf('/api/generate') !== -1 && init && typeof init.body === 'string') {
      try {
        const body = JSON.parse(init.body);
        if (body.hcaptchaToken) {
          window.__nftCaptchaToken = body.hcaptchaToken;
          window.__nftCaptchaBlocked.push({ at: Date.now(), length: body.hcaptchaToken.length });
          return Promise.resolve(new Response(JSON.stringify({
            success: false,
            requiresHCaptcha: true,
            error: 'captured'
          }), { status: 403, headers: { 'content-type': 'application/json' } }));
        }
      } catch (error) {}
    }
    return originalFetch(input, init);
  };
  return 'patched';
})()`;

const SOLVER_FAILURES = {
  ip_daily_cap: 'Kuota solver gratis untuk jaringan ini habis. Reset pukul 00:00 UTC, atau pasang kunci NoneCap sendiri.',
  free_limit_reached: 'Kuota solver gratis harian habis (100/hari). Reset pukul 00:00 UTC.',
  daily_limit: 'Kuota harian kunci NoneCap habis. Coba lagi besok atau pasang kunci lain.',
  no_credits: 'Kredit NoneCap habis. Isi ulang di dashboard.nonecap.com.',
  account_paused: 'Akun NoneCap dijeda. Periksa dashboard.nonecap.com.',
  key_rejected: 'Kunci NoneCap ditolak. Hapus ~/.nftoken/browser agar extension mendaftar ulang, atau pasang kunci sendiri.',
  network_refused: 'Alamat jaringan ini ditolak oleh NoneCap.',
  host_requires_key: 'Situs ini memerlukan kunci NoneCap berbayar. Pasang kunci NoneCap sendiri.',
  no_geometry: 'Extension tidak menemukan tantangan hCaptcha di halaman. Coba lagi.'
};

async function solverFailure(session, since) {
  let status;
  try {
    status = await session.evaluateExtension(
      `new Promise((resolve) => chrome.storage.local.get(['recentSolves'], resolve))`
    );
  } catch {
    return null;
  }
  const entries =
    status && status.recentSolves && Array.isArray(status.recentSolves.entries)
      ? status.recentSolves.entries
      : [];
  const failure = entries.find((entry) => entry && entry.reason && Number(entry.at) >= since);
  if (!failure) return null;
  return SOLVER_FAILURES[failure.reason] || `Solver hCaptcha gagal: ${failure.reason}. Coba lagi nanti.`;
}

async function solveCaptcha(session) {
  await poll(
    async () =>
      session.evaluate(`(() => {
        try { window.Swal && Swal.close(); } catch (error) {}
        document.querySelectorAll('.swal2-container').forEach((element) => {
          if (element.querySelector('#wa-channel-cta')) element.remove();
        });
        const button = document.querySelector('#btn-generate');
        if (!button || button.disabled) return null;
        return button.textContent || 'siap';
      })()`),
    60000,
    500,
    'Halaman NFToken tidak siap. Coba lagi.'
  );
  await session.send('Page.bringToFront');
  await session.evaluate(CAPTCHA_PATCH);
  const startedAt = Date.now();
  await session.evaluate(`(() => {
    const button = document.querySelector('#btn-generate');
    if (button) button.click();
    return true;
  })()`);
  console.log(dim('Menyelesaikan hCaptcha otomatis...'));
  let nextSolverCheck = startedAt;
  return poll(
    async () => {
      const state = await session.evaluate(`(() => {
        const token = window.__nftCaptchaToken;
        const toast = document.querySelector('.swal2-title')?.textContent || '';
        return {
          token: typeof token === 'string' ? token : null,
          toast
        };
      })()`);
      if (state.token) return state.token;
      if (/gagal|stok habis|tidak tersedia|error/i.test(state.toast)) {
        const error = new AppError(state.toast.trim());
        error.fatal = true;
        throw error;
      }
      if (session.extensionContextId !== null && Date.now() >= nextSolverCheck) {
        nextSolverCheck = Date.now() + 2000;
        const message = await solverFailure(session, startedAt - 1000);
        if (message) {
          const error = new AppError(message);
          error.fatal = true;
          throw error;
        }
      }
      return null;
    },
    VERIFY_TIMEOUT,
    700,
    'hCaptcha tidak selesai dalam 3 menit. Coba lagi; bila berulang, hapus ~/.nftoken/browser agar extension mendaftar ulang.'
  );
}

async function generateInBrowser(session, country, count = 1) {
  const code = JSON.stringify(String(country || 'RANDOM').toUpperCase());
  const result = await session.evaluate(
    `(async () => {
      const token = window.__nftCaptchaToken;
      if (!token) return { error: 'Token hCaptcha tidak tersedia.' };
      return await new Promise((resolve) => {
        const request = new XMLHttpRequest();
        request.open('POST', '/api/generate');
        request.setRequestHeader('Content-Type', 'application/json');
        request.timeout = ${GENERATE_TIMEOUT};
        request.onload = () => resolve({
          status: request.status,
          contentType: request.getResponseHeader('content-type') || '',
          text: request.responseText
        });
        request.onerror = () => resolve({ error: 'Gagal menghubungi server.' });
        request.ontimeout = () => resolve({ error: 'Generate timeout.' });
        request.send(JSON.stringify({
          count: ${count},
          country: ${code},
          stream: true,
          excludeEmails: [],
          hcaptchaToken: token
        }));
      });
    })()`,
    GENERATE_TIMEOUT + 30000
  );
  if (!result || result.error) {
    throw new AppError((result && result.error) || 'Generate di browser gagal.');
  }
  if (result.status === 403) {
    let data = null;
    try {
      data = JSON.parse(result.text);
    } catch {
      data = null;
    }
    const error = new AppError((data && data.error) || 'Server menolak verifikasi hCaptcha.');
    error.status = 403;
    error.data = data;
    throw error;
  }
  if (result.status !== 200) {
    throw new AppError(`Generate gagal (HTTP ${result.status}).`);
  }
  if (!/text\/event-stream/i.test(result.contentType)) {
    let data = null;
    try {
      data = JSON.parse(result.text);
    } catch {
      data = null;
    }
    if (data && data.success === false) throw new AppError(data.error || 'Generate gagal.');
    throw new AppError('Respons generate tidak dikenali.');
  }
  const events = [];
  for (const block of String(result.text).split(/\r?\n\r?\n/)) {
    const event = parseSseBlock(block);
    if (event) events.push(event);
  }
  const tokens = events
    .filter((event) => event.type === 'token' && event.token)
    .map((event) => event.token);
  const warnings = events
    .filter((event) => event.type === 'error' && event.error)
    .map((event) => errorText(event.error));
  for (const warning of warnings) console.log(yellow(`Peringatan: ${warning}`));
  if (!tokens.length) {
    throw new AppError(warnings[0] || 'Tidak ada token yang berhasil dibuat.');
  }
  countriesCache = null;
  return tokens;
}

async function generateTokens(prompt, country, session = null) {
  let captcha;
  if (session) {
    captcha = { enabled: true, siteKey: '' };
    try {
      const payload = unwrapApi(await browserApiJson(session, '/api/hcaptcha'));
      captcha = {
        enabled: Boolean(payload.enabled),
        siteKey: typeof payload.siteKey === 'string' ? payload.siteKey : ''
      };
    } catch {
      // Asumsikan hCaptcha aktif; server tetap menolak generate bila belum selesai.
    }
  } else {
    try {
      captcha = await fetchCaptchaConfig();
    } catch {
      captcha = { enabled: true, siteKey: '' };
    }
  }
  if (!captcha.enabled) {
    return runGenerate(country);
  }
  let ownSession = false;
  if (!session) {
    if (!canOpenBrowser()) {
      throw new AppError('Solver hCaptcha otomatis membutuhkan Chrome, Chromium, Edge, atau Brave.');
    }
    if (!findSolverExtension()) {
      throw new AppError('Modul solver hCaptcha tidak ditemukan. Set NFTOKEN_EXTENSION ke folder extension.');
    }
    session = await launchBrowser();
    ownSession = true;
  }
  try {
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await solveCaptcha(session);
      console.log(green('hCaptcha berhasil diselesaikan.'));
      try {
        return await generateInBrowser(session, country);
      } catch (error) {
        lastError = error;
        if (!(error instanceof AppError && error.status === 403) || attempt === 1) throw error;
        console.log(yellow('Token hCaptcha ditolak server. Menyelesaikan ulang...'));
      }
    }
    throw lastError;
  } finally {
    if (ownSession) await session.close();
  }
}

function field(label, value) {
  if (value === undefined || value === null || value === '') return;
  const text = typeof value === 'string' ? value : String(value);
  console.log(`${label.padEnd(12)}: ${text}`);
}

function renderToken(token, index) {
  if (!token || typeof token !== 'object') return;
  const profile = token.profile && typeof token.profile === 'object' ? token.profile : {};
  const links = token.links && typeof token.links === 'object' ? token.links : {};
  const pc = links.pc || (token.token ? `https://www.netflix.com/login?nftoken=${encodeURIComponent(token.token)}` : null);
  const android = links.android || null;
  const tv = links.tv || null;
  console.log('');
  console.log(bold(`━━━ Token #${index} ━━━`));
  const country = [profile.country, profile.countryCode].filter(Boolean).join(' · ');
  field('Negara', country);
  field('Format', token.detectedFormat);
  field('Email', profile.email);
  field('Paket', profile.plan);
  field('Kualitas', profile.connection);
  field('Kedaluwarsa', token.expiry);
  const info = Array.isArray(profile.accountInfo) ? profile.accountInfo : [];
  const skipped = new Set(['plan', 'connection']);
  for (const item of info) {
    if (!item || typeof item.label !== 'string') continue;
    if (skipped.has(item.label.toLowerCase())) continue;
    field(item.label, item.value);
  }
  if (Array.isArray(profile.profiles)) {
    const names = profile.profiles
      .map((item) => (typeof item === 'string' ? item : item && item.name))
      .filter(Boolean);
    if (names.length) field('Profil', names.join(', '));
  } else if (Array.isArray(profile.profile_names)) {
    const locked = new Set(Array.isArray(profile.locked_profiles) ? profile.locked_profiles : []);
    const names = profile.profile_names.map((name) => (locked.has(name) ? `${name} (terkunci)` : name));
    if (names.length) field('Profil', names.join(', '));
  }
  if (token.token) {
    console.log('');
    console.log(bold('NFToken:'));
    console.log(token.token);
  }
  console.log('');
  console.log(bold('Link login:'));
  if (pc) console.log(`  PC        : ${cyan(pc)}`);
  if (android) console.log(`  Android   : ${cyan(android)}`);
  if (tv) console.log(`  TV        : ${cyan(tv)}`);
  if (!pc && !android && !tv) console.log(dim('  Tidak ada link yang tersedia.'));
}

function printError(error) {
  const message = error instanceof AppError ? error.message : `Terjadi kesalahan: ${error.message}`;
  console.log(red(`\n${message}`));
}

function createPrompt() {
  const terminal = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal
  });
  const queued = [];
  const waiters = [];
  let closed = false;
  rl.on('line', (line) => {
    const waiter = waiters.shift();
    if (waiter) waiter.resolve(line);
    else queued.push(line);
  });
  rl.on('close', () => {
    closed = true;
    for (const waiter of waiters.splice(0)) waiter.reject(new AppError('Input ditutup.'));
  });
  const ask = (question) => {
    if (terminal) {
      rl.setPrompt(question);
      rl.prompt();
    } else {
      process.stdout.write(question);
    }
    if (queued.length) return Promise.resolve(queued.shift());
    if (closed) return Promise.reject(new AppError('Input ditutup.'));
    return new Promise((resolve, reject) => {
      waiters.push({ resolve, reject });
    });
  };
  return {
    ask,
    close: () => rl.close()
  };
}

function printBanner() {
  console.log('');
  console.log(bold('NFToken CLI'));
  console.log(dim('Generator token & konverter cookie Netflix'));
  console.log(dim(`Sumber: ${BASE_URL}/`));
}

async function chooseCountry(prompt, session = null) {
  let data;
  try {
    data = session
      ? unwrapApi(await browserApiJson(session, '/api/countries?limit=250'))
      : await fetchCountries();
  } catch (error) {
    printError(error);
    return null;
  }
  const countries = (Array.isArray(data.countries) ? data.countries : []).filter(
    (item) => item && typeof item.country_code === 'string'
  );
  if (!countries.length) {
    console.log(yellow('Daftar negara kosong.'));
    return null;
  }
  while (true) {
    const total =
      Number(data.total_cookies) ||
      countries.reduce((sum, item) => sum + (Number(item.count) || 0), 0);
    const top = countries.slice(0, 10);
    console.log('');
    console.log(bold('Negara dengan stok terbanyak:'));
    top.forEach((item, index) => {
      console.log(
        `  ${String(index + 1).padStart(2)}. ${flag(item.country_code)} ${item.country_name} (${item.country_code}) ${dim(
          `· ${formatNumber(item.count)}`
        )}`
      );
    });
    console.log(`   0. 🌐 Acak (Random Country) ${dim(`· ${formatNumber(total)}`)}`);
    console.log(dim('  Ketik kode/nama negara, atau "r" untuk memuat ulang daftar.'));
    const input = (await prompt.ask('Negara: ')).trim();
    if (!input) continue;
    if (input.toLowerCase() === 'r') {
      try {
        data = session
          ? unwrapApi(await browserApiJson(session, '/api/countries?limit=250&refresh=1'))
          : await fetchCountries(true);
      } catch (error) {
        printError(error);
        return null;
      }
      countries.length = 0;
      countries.push(
        ...(Array.isArray(data.countries) ? data.countries : []).filter(
          (item) => item && typeof item.country_code === 'string'
        )
      );
      continue;
    }
    if (input === '0') return { code: 'RANDOM', name: 'Acak (Random Country)', count: total };
    const number = Number(input);
    if (Number.isInteger(number) && number >= 1 && number <= top.length) {
      const item = top[number - 1];
      return {
        code: item.country_code,
        name: item.country_name,
        count: Number(item.count) || 0
      };
    }
    const query = input.toLowerCase();
    let matches = countries.filter((item) => item.country_code.toLowerCase() === query);
    if (matches.length !== 1) {
      matches = countries.filter((item) => String(item.country_name).toLowerCase() === query);
    }
    if (matches.length !== 1) {
      matches = countries.filter(
        (item) =>
          item.country_code.toLowerCase().includes(query) ||
          String(item.country_name).toLowerCase().includes(query)
      );
    }
    if (!matches.length) {
      console.log(yellow('Negara tidak ditemukan. Coba kode dua huruf atau nama negara.'));
      continue;
    }
    if (matches.length > 1) {
      console.log(yellow(`Ada ${matches.length} negara yang cocok:`));
      matches.slice(0, 12).forEach((item) => {
        console.log(`  ${flag(item.country_code)} ${item.country_name} (${item.country_code})`);
      });
      if (matches.length > 12) console.log(dim(`  ... dan ${matches.length - 12} lainnya.`));
      console.log(dim('Ketik kode negara yang lebih spesifik.'));
      continue;
    }
    const item = matches[0];
    return {
      code: item.country_code,
      name: item.country_name,
      count: Number(item.count) || 0
    };
  }
}

async function showCountryDetail(country, session = null) {
  if (country.code === 'RANDOM') {
    console.log('');
    console.log(bold('Acak (Random Country)'));
    field('Stok', formatNumber(country.count));
    if (country.count <= 0) {
      console.log(yellow('Stok acak sedang kosong.'));
      return { available: false };
    }
    return { available: true };
  }
  const data = session
    ? unwrapApi(await browserApiJson(session, `/api/countries?country=${encodeURIComponent(country.code)}`))
    : await fetchCountry(country.code);
  const count = Number(data.count) || 0;
  const available = data.available !== false && count > 0;
  const enabled = data.tool_enabled !== false;
  console.log('');
  console.log(`${bold(data.country_name || country.name)} (${data.country_code || country.code})`);
  field('Stok', formatNumber(count));
  field('Status', available ? green('Tersedia') : yellow('Stok habis'));
  field('Alat', enabled ? green('Aktif') : red('Nonaktif'));
  if (data.quota && Number.isFinite(Number(data.quota.limit))) {
    const remaining = data.quota.remaining === undefined ? '-' : data.quota.remaining;
    field('Kuota', `${remaining} / ${data.quota.limit}`);
  }
  return { available: available && enabled, data };
}

async function generateFlow(prompt) {
  if (!canOpenBrowser()) {
    console.log(yellow('Chrome atau Chromium tidak ditemukan. Generate token membutuhkan browser.'));
    return;
  }
  if (!findSolverExtension()) {
    console.log(yellow('Modul solver hCaptcha tidak ditemukan. Set NFTOKEN_EXTENSION ke folder extension.'));
    return;
  }
  let session = null;
  try {
    session = await launchBrowser();
    await poll(
      async () =>
        session.evaluate(`(() => {
          try { window.Swal && Swal.close(); } catch (error) {}
          const button = document.querySelector('#btn-generate');
          if (!button || button.disabled) return null;
          return (button.textContent || 'siap').trim();
        })()`),
      60000,
      500,
      'Halaman NFToken tidak siap. Coba lagi.'
    );
  } catch (error) {
    printError(error);
    if (session) await session.close();
    return;
  }
  try {
    let country = null;
    while (true) {
      country = await chooseCountry(prompt, session);
      if (!country) return;
      let detail;
      try {
        detail = await showCountryDetail(country, session);
      } catch (error) {
        printError(error);
        return;
      }
      if (detail.available) break;
      console.log(yellow('Negara ini belum bisa digunakan. Pilih negara lain.'));
    }
    console.log('');
    console.log(dim(`Membuat token untuk ${country.name} (${country.code})...`));
    let tokens;
    try {
      tokens = await generateTokens(prompt, country.code, session);
    } catch (error) {
      printError(error);
      return;
    }
    if (!tokens.length) {
      console.log(yellow('Tidak ada token yang dibuat.'));
      return;
    }
    for (let index = 0; index < tokens.length; index += 1) {
      renderToken(tokens[index], index + 1);
    }
    console.log('');
    console.log(green('Selesai.'));
  } finally {
    if (session) await session.close();
  }
}

async function readMultiline(prompt) {
  console.log(dim('Tempel cookie, lalu akhiri dengan baris kosong:'));
  const lines = [];
  while (true) {
    const line = await prompt.ask('> ');
    if (line === '.' && lines.length === 0) return null;
    if (line === '' && lines.length > 0) break;
    if (line === '') continue;
    lines.push(line);
    if (lines.length > 5000) break;
  }
  return lines.join('\n');
}

async function convertCookie(raw) {
  let data;
  try {
    data = await apiJson('POST', '/api/convert', { raw: raw.trim() });
  } catch (error) {
    if (error.status === 422) {
      throw new AppError('Netflix tidak mengembalikan token yang valid. Cookie mungkin kedaluwarsa atau diblokir.');
    }
    if (error.status === 400) {
      throw new AppError('Cookie tidak dikenali. Gunakan Netscape TSV, JSON, atau raw string NetflixId/SecureNetflixId.');
    }
    throw error;
  }
  if (!data.success || !data.data) throw new AppError(data.error || 'Gagal mengonversi cookie.');
  return data.data;
}

async function convertFlow(prompt) {
  console.log('');
  console.log(bold('Konversi Cookie Netflix'));
  console.log(dim('Format: Netscape TSV, JSON array, atau raw string (NetflixId=...; SecureNetflixId=...).'));
  console.log('1. Tempel cookie');
  console.log('2. Baca dari file');
  console.log('3. Kembali');
  const choice = (await prompt.ask('Pilih [1-3]: ')).trim();
  if (!choice || choice === '3') return;
  let raw = null;
  if (choice === '1') {
    raw = await readMultiline(prompt);
  } else if (choice === '2') {
    const input = (await prompt.ask('Path file cookie: ')).trim().replace(/^["']|["']$/g, '');
    if (!input) return;
    try {
      const stat = fs.statSync(input);
      if (!stat.isFile()) throw new Error('bukan file');
      if (stat.size > 2 * 1024 * 1024) throw new Error('file terlalu besar');
      raw = fs.readFileSync(input, 'utf8');
    } catch (error) {
      console.log(red(`Gagal membaca file: ${error.message}`));
      return;
    }
  } else {
    console.log(yellow('Pilihan tidak valid.'));
    return;
  }
  if (!raw || !raw.trim()) {
    console.log(yellow('Cookie kosong.'));
    return;
  }
  console.log(dim('Mengonversi...'));
  try {
    const data = await convertCookie(raw);
    console.log(green('Cookie berhasil dikonversi.'));
    renderToken(data, 1);
  } catch (error) {
    printError(error);
  }
}

async function main() {
  if (process.argv.length > 2) {
    console.error('Jalankan tanpa argumen: node nftoken.js');
    process.exitCode = 2;
    return;
  }
  const prompt = createPrompt();
  process.on('SIGINT', () => {
    prompt.close();
    console.log('\nDibatalkan.');
    process.exit(130);
  });
  printBanner();
  try {
    while (true) {
      console.log('');
      console.log('1. Generate Token');
      console.log('2. Convert Cookie');
      console.log('3. Keluar');
      const choice = (await prompt.ask('Pilih menu [1-3]: ')).trim();
      if (choice === '1') await generateFlow(prompt);
      else if (choice === '2') await convertFlow(prompt);
      else if (choice === '3' || choice.toLowerCase() === 'q') break;
      else if (choice) console.log(yellow('Pilihan tidak valid.'));
    }
    console.log(dim('Sampai jumpa.'));
  } catch (error) {
    if (!(error instanceof AppError && error.message === 'Input ditutup.')) throw error;
  } finally {
    prompt.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    printError(error);
    process.exitCode = 1;
  });
}

module.exports = {
  AppError,
  CHROME_CIPHERS,
  apiJson,
  chooseCountry,
  convertCookie,
  fetchCaptchaConfig,
  fetchCountries,
  fetchCountry,
  findChrome,
  generateTokens,
  launchBrowser,
  parseSseBlock,
  renderToken,
  showCountryDetail,
  streamGenerate
};

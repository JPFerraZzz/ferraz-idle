'use strict';

// FerrazIdle, a Steam idling server.
// Keeps a Steam session open (steam-user) and tells Steam you are "playing"
// the chosen games. The iPhone app only controls this server over HTTP.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

try {
  process.loadEnvFile(path.join(__dirname, '.env'));
} catch {
  // no .env, use the system environment variables
}

const SteamUser = require('steam-user');
const { createNotifier } = require('./notify');
const { createPauser, readRanges } = require('./pause');

const PORT = parseInt(process.env.PORT || '8787', 10);
const HOST = process.env.HOST || '0.0.0.0';
const API_TOKEN = process.env.FERRAZ_TOKEN || '';
const PERSONA = (process.env.PERSONA || 'invisible').toLowerCase();
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const TOKEN_FILE = path.join(DATA_DIR, 'token.json');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const NTFY_URL = process.env.NTFY_URL || '';
const MAX_GAMES = 32; // Steam's limit for games at once
const GAMES_TTL_MS = 5 * 60 * 1000;
const FATAL_ERESULTS = new Set([
  SteamUser.EResult.InvalidPassword,
  SteamUser.EResult.AccessDenied,
  SteamUser.EResult.Revoked,
  SteamUser.EResult.Expired,
]);

if (API_TOKEN.length < 24) {
  console.error('FERRAZ_TOKEN is missing or too short (at least 24 characters).');
  console.error('Generate one with: openssl rand -hex 24');
  process.exit(1);
}

fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const isAppId = (n) => Number.isInteger(n) && n > 0 && n < 2 ** 31;

// ---------- persisted state (only the requested game list) ----------

const state = { desired: [] };

try {
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  if (Array.isArray(saved.desired)) {
    state.desired = [...new Set(saved.desired.filter(isAppId))].slice(0, MAX_GAMES);
  }
} catch {
  // first run
}

function saveState() {
  fs.writeFileSync(STATE_FILE, JSON.stringify({ desired: state.desired }), { mode: 0o600 });
}

// ---------- in-memory state ----------

const runtime = {
  state: 'connecting', // connecting | online | needs-login | error
  online: false,
  connecting: false,
  steamId: null,
  persona: null,
  blockedBy: 0, // appid being played on another device
  lastError: null,
  activeSince: null,
  accGameMs: 0, // sum of (active time x number of games), in ms
};

const pauser = createPauser({
  ranges: readRanges(process.env),
  onChange: () => {
    syncActive();
    applyDesired();
  },
});

// The break cycle only runs while games are requested.
function syncPauser() {
  if (state.desired.length) pauser.start();
  else pauser.stop();
}

let retryDelayMs = 15_000;
let retryTimer = null;

function isActive() {
  return runtime.online && !runtime.blockedBy && !pauser.resting && state.desired.length > 0;
}

function flushActive() {
  if (runtime.activeSince) {
    const now = Date.now();
    runtime.accGameMs += (now - runtime.activeSince) * state.desired.length;
    runtime.activeSince = now;
  }
}

function syncActive() {
  const should = isActive();
  if (should && !runtime.activeSince) {
    runtime.activeSince = Date.now();
  } else if (!should && runtime.activeSince) {
    flushActive();
    runtime.activeSince = null;
  }
}

function statusPayload() {
  const n = state.desired.length;
  const extra = runtime.activeSince ? (Date.now() - runtime.activeSince) * n : 0;
  return {
    state: runtime.state,
    steamId: runtime.steamId,
    persona: runtime.persona,
    desired: state.desired,
    active: isActive(),
    blockedBy: runtime.blockedBy,
    resting: pauser.resting,
    pauseEndsAt: pauser.resting ? Math.floor(pauser.until / 1000) : null,
    nextPauseAt: !pauser.resting && pauser.until ? Math.floor(pauser.until / 1000) : null,
    lastError: runtime.lastError,
    gameSeconds: Math.floor((runtime.accGameMs + extra) / 1000),
  };
}

// ---------- Steam token ----------

function readSteamToken() {
  try {
    const t = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
    return typeof t.refreshToken === 'string' && t.refreshToken ? t : null;
  } catch {
    return null;
  }
}

function writeSteamToken(data) {
  fs.writeFileSync(TOKEN_FILE, JSON.stringify(data, null, 2), { mode: 0o600 });
}

// ---------- Steam client ----------

const client = new SteamUser({ autoRelogon: true, renewRefreshTokens: true });

function applyDesired() {
  if (!runtime.online) return;
  client.gamesPlayed(pauser.resting ? [] : state.desired);
}

function applyPersona() {
  const map = {
    invisible: SteamUser.EPersonaState.Invisible,
    online: SteamUser.EPersonaState.Online,
    away: SteamUser.EPersonaState.Away,
    offline: SteamUser.EPersonaState.Offline,
  };
  client.setPersona(map[PERSONA] ?? SteamUser.EPersonaState.Invisible);
}

function connect() {
  if (runtime.connecting || runtime.online) return;
  const token = readSteamToken();
  if (!token) {
    runtime.state = 'needs-login';
    runtime.lastError = 'No Steam token. Run "npm run login" on the server.';
    return;
  }
  runtime.connecting = true;
  runtime.state = 'connecting';
  client.logOn({ refreshToken: token.refreshToken });
}

function scheduleReconnect() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(connect, retryDelayMs);
  retryDelayMs = Math.min(retryDelayMs * 2, 10 * 60 * 1000);
}

client.on('loggedOn', () => {
  runtime.connecting = false;
  runtime.online = true;
  runtime.state = 'online';
  runtime.lastError = null;
  runtime.steamId = String(client.steamID);
  retryDelayMs = 15_000;
  applyPersona();
  syncActive();
  applyDesired();
  console.log(`Steam: logged in (${runtime.steamId}).`);
});

client.on('accountInfo', (name) => {
  runtime.persona = name;
});

client.on('playingState', (blocked, playingApp) => {
  runtime.blockedBy = blocked ? playingApp : 0;
  syncActive();
  if (!blocked) applyDesired();
  console.log(blocked ? `Steam: playing elsewhere (app ${playingApp}), idling paused.` : 'Steam: free again, idling resumed.');
});

client.on('disconnected', (eresult, msg) => {
  runtime.online = false;
  runtime.state = 'connecting';
  runtime.lastError = msg || `Disconnected (${eresult})`;
  syncActive();
  console.log(`Steam: disconnected (${eresult}). steam-user will reconnect by itself.`);
});

client.on('refreshToken', (token) => {
  const old = readSteamToken() || {};
  writeSteamToken({ ...old, refreshToken: token, renewedAt: new Date().toISOString() });
  console.log('Steam: token renewed and saved.');
});

client.on('error', (err) => {
  runtime.connecting = false;
  runtime.online = false;
  runtime.lastError = err.message;
  syncActive();
  console.error(`Steam: error (${err.eresult ?? 'no code'}): ${err.message}`);
  if (FATAL_ERESULTS.has(err.eresult)) {
    runtime.state = 'needs-login';
    runtime.lastError = `${err.message}. Run "npm run login" again.`;
    return;
  }
  runtime.state = 'connecting';
  scheduleReconnect();
});

// ---------- game list ----------

let gamesCache = { at: 0, games: [] };

async function getGames(force) {
  if (!runtime.online) {
    throw new HttpError(503, `No Steam session (state: ${runtime.state})`);
  }
  if (!force && gamesCache.games.length && Date.now() - gamesCache.at < GAMES_TTL_MS) {
    return gamesCache;
  }
  const res = await client.getUserOwnedApps(client.steamID, {
    includePlayedFreeGames: true,
    includeAppInfo: true,
  });
  const games = res.apps
    .map((a) => ({
      appid: a.appid,
      name: a.name || `App ${a.appid}`,
      minutes: Number(a.playtime_forever) || 0,
      icon: a.img_icon_url || null,
    }))
    .sort((x, y) => x.name.localeCompare(y.name));
  gamesCache = { at: Date.now(), games };
  return gamesCache;
}

// ---------- HTTP ----------

const tokenDigest = crypto.createHash('sha256').update(API_TOKEN).digest();
const failures = new Map(); // ip -> { count, resetAt }

function authorized(req) {
  const header = req.headers.authorization || '';
  const given = header.startsWith('Bearer ') ? header.slice(7) : '';
  const digest = crypto.createHash('sha256').update(given).digest();
  return crypto.timingSafeEqual(digest, tokenDigest);
}

function tooManyFailures(ip) {
  const f = failures.get(ip);
  if (!f) return false;
  if (Date.now() > f.resetAt) {
    failures.delete(ip);
    return false;
  }
  return f.count >= 10;
}

function registerFailure(ip) {
  const f = failures.get(ip);
  if (!f || Date.now() > f.resetAt) {
    failures.set(ip, { count: 1, resetAt: Date.now() + 60_000 });
  } else {
    f.count += 1;
  }
}

function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 8192) {
        reject(new HttpError(413, 'Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function setDesired(list) {
  flushActive();
  state.desired = list;
  saveState();
  syncPauser();
  syncActive();
  applyDesired();
}

const server = http.createServer(async (req, res) => {
  const ip = req.socket.remoteAddress || 'unknown';
  try {
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/health') {
      return send(res, 200, { ok: true });
    }

    if (tooManyFailures(ip)) throw new HttpError(429, 'Too many attempts, wait a minute');
    if (!authorized(req)) {
      registerFailure(ip);
      throw new HttpError(401, 'Invalid token');
    }

    if (req.method === 'GET' && url.pathname === '/api/status') {
      return send(res, 200, statusPayload());
    }

    if (req.method === 'GET' && url.pathname === '/api/games') {
      const cache = await getGames(url.searchParams.get('refresh') === '1');
      return send(res, 200, { games: cache.games, cachedAt: cache.at });
    }

    if (req.method === 'POST' && url.pathname === '/api/idle') {
      const body = await readJson(req);
      const ids = body.appids;
      if (!Array.isArray(ids) || ids.length === 0 || !ids.every(isAppId)) {
        throw new HttpError(400, 'appids must be a list of positive integers');
      }
      const unique = [...new Set(ids)];
      if (unique.length > MAX_GAMES) {
        throw new HttpError(400, `Steam allows at most ${MAX_GAMES} games at once`);
      }
      setDesired(unique);
      return send(res, 200, statusPayload());
    }

    if (req.method === 'POST' && url.pathname === '/api/stop') {
      setDesired([]);
      return send(res, 200, statusPayload());
    }

    throw new HttpError(404, 'Not found');
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error('Internal error:', e);
    send(res, status, { error: status === 500 ? 'Internal error' : e.message });
  }
});

const notifier = createNotifier({ url: NTFY_URL, getState: statusPayload });
if (NTFY_URL) setInterval(notifier.check, 15_000).unref();

syncPauser();

server.listen(PORT, HOST, () => {
  console.log(`Ferraz Idle listening on http://${HOST}:${PORT}`);
  connect();
});

function shutdown() {
  console.log('Shutting down...');
  try {
    client.logOff();
  } catch {
    // already disconnected
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

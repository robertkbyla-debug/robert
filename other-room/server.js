import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { spawn } from 'node:child_process';
import { createServer as createVite } from 'vite';
import { perform } from './world.js';
import { demoDecision } from './demo-artist.js';
import { aiDecision, pimAnswer, ArtistError, MODEL } from './ai-artist.js';
import { loadWorld, saveWorld, requestsToday, countRequest } from './store.js';

const PORT = Number(process.env.PORT ?? 5174);
const URL_HERE = `http://localhost:${PORT}`;
const ENV_FILE = process.env.OTHER_ROOM_ENV ?? path.join(import.meta.dirname, '.env');
const MIN_GAP_MS = 10_000; // never two paid requests closer together than this

let world = loadWorld();
let busy = false;
let lastPaid = 0;

// Read each time, so a newly pasted key works without restarting.
function settings() {
  let env = {};
  try { env = parseEnv(fs.readFileSync(ENV_FILE, 'utf8').replace(/^\uFEFF/, '')); } catch { /* no .env yet: demo only */ }
  const limit = Number.parseInt(env.DAILY_REQUEST_LIMIT ?? '240', 10);
  return { key: env.ANTHROPIC_API_KEY?.trim(), limit: limit >= 0 ? Math.min(limit, 5000) : 240 };
}

function status() {
  const { key, limit } = settings();
  return { world, model: MODEL, hasKey: Boolean(key), limit, used: Math.min(requestsToday(), limit) };
}

function checkSense(s) {
  const ok = s && ['brightness', 'hue', 'motion'].every((k) => Number.isFinite(s[k]));
  const palette = Array.isArray(s?.palette) && s.palette.length === 5 && s.palette.every((c) => /^#[0-9a-f]{6}$/.test(c)) ? s.palette : undefined;
  return ok ? { palette, room: s.room ?? null, brightness: Math.min(1, Math.max(0, s.brightness)), hue: ((s.hue % 360) + 360) % 360, motion: Math.min(1, Math.max(0, s.motion)) } : null;
}

async function decide({ mode, image, sense }) {
  if (mode === 'demo') return demoDecision(world, checkSense(sense));
  if (mode !== 'live') throw new ArtistError('Unknown mode.', true);

  const { key, limit } = settings();
  if (!key) throw new ArtistError('No API key yet. Double-click "Add API Key".', true);
  if (typeof image !== 'string' || !/^\/9j\/[A-Za-z0-9+/]+=*$/.test(image)) throw new ArtistError('The camera image was not usable.');
  if (requestsToday() >= limit) throw new ArtistError(`Daily limit reached (${limit} requests). The artist rests until tomorrow.`, true);
  if (Date.now() - lastPaid < MIN_GAP_MS) throw new ArtistError('Too soon after the last look.');
  lastPaid = Date.now();
  countRequest(); // counted before sending, so failures count too
  return aiDecision(world, image, key, checkSense(sense)?.palette);
}

let talking = false;
async function talk({ turns, mood }) {
  const { key, limit } = settings();
  if (!key) throw new ArtistError('I need an API key before I can really talk.');
  const ok = Array.isArray(turns) && turns.length % 2 === 1 && turns.length <= 11
    && turns.every((t, i) => t?.role === (i % 2 ? 'assistant' : 'user') && typeof t.content === 'string' && t.content.trim() && t.content.length <= 600);
  if (!ok) throw new ArtistError('I did not catch that.');
  if (talking) throw new ArtistError('One thing at a time, please.');
  if (requestsToday() >= limit) throw new ArtistError('I have talked enough for one day. Tomorrow.');
  talking = true;
  try {
    countRequest();
    return await pimAnswer(world, turns.map(({ role, content }) => ({ role, content })), String(mood ?? '').slice(0, 100), key);
  } finally { talking = false; }
}

async function cycle(body) {
  if (busy) throw new ArtistError('The artist is still thinking.');
  busy = true;
  try {
    const decision = await decide(body);
    const next = perform(world, decision, body.mode);
    saveWorld(next);
    world = next;
    const { thought, applied, rejected } = world.history.at(-1);
    console.log(`#${world.cycle} [${body.mode}] ${thought} (${applied.length} changes${rejected.length ? `, refused: ${rejected.join('; ')}` : ''})`);
  } finally { busy = false; }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => { text += chunk; if (text.length > 300_000) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(text)); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
function send(res, code, value) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

const hosts = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
const origins = hosts.map((h) => `http://${h}`);

// Vite serves the browser code and three.js. Its live-editing features are off: this has to run for hours undisturbed.
const client = path.join(import.meta.dirname, 'client');
const modules = path.join(import.meta.dirname, 'node_modules');
const shared = path.join(path.dirname(client), 'world.js');
const vite = await createVite({
  root: client,
  configFile: false, appType: 'custom', logLevel: 'warn',
  cacheDir: path.join(modules, '.vite'),
  server: { middlewareMode: true, hmr: false, ws: false, watch: null, fs: { allow: [client, modules, shared] } },
  resolve: { alias: { './world.js': shared } }, // the page and the server use the same rules
  optimizeDeps: { include: ['three'] },
});

const server = http.createServer(async (req, res) => {
  // Other websites open in the same browser must not be able to trigger looks or read the world.
  if (!hosts.includes(req.headers.host) || (req.headers.origin && !origins.includes(req.headers.origin))) return send(res, 403, { error: 'Not allowed.' });
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(fs.readFileSync(path.join(client, 'index.html')));
  }
  if (!req.url.startsWith('/api/')) return vite.middlewares(req, res, () => send(res, 404, { error: 'Not found.' }));
  if (req.method === 'GET' && req.url === '/api/status') return send(res, 200, status());
  if (req.method === 'POST' && req.url === '/api/cycle') {
    let body;
    try { body = await readJson(req); } catch { return send(res, 400, { error: 'Bad request.' }); }
    try {
      await cycle(body ?? {});
      return send(res, 200, status());
    } catch (error) {
      if (!(error instanceof ArtistError)) console.error(error);
      const message = error instanceof ArtistError ? error.message : 'Something went wrong. See the black window for details.';
      console.log(`! ${message}`);
      return send(res, 200, { ...status(), error: message, fatal: Boolean(error.fatal) });
    }
  }
  if (req.method === 'POST' && req.url === '/api/talk') {
    let body;
    try { body = await readJson(req); } catch { return send(res, 400, { error: 'Bad request.' }); }
    let answer;
    try { answer = { text: await talk(body ?? {}) }; } catch (error) {
      if (!(error instanceof ArtistError)) console.error(error);
      answer = { error: error instanceof ArtistError ? error.message : 'I lost the thread. Say that again?' };
    }
    return send(res, 200, { ...answer, used: Math.min(requestsToday(), settings().limit) });
  }
  send(res, 404, { error: 'Not found.' });
});

function openBrowser() {
  if (process.platform === 'win32' && process.argv.includes('--open')) spawn('cmd', ['/c', 'start', '', URL_HERE], { stdio: 'ignore' }).on('error', () => {});
}

server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.log(`Already running at ${URL_HERE}. Opening it.`);
  openBrowser();
  setTimeout(() => process.exit(0), 1000);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`The Other Room is open at ${URL_HERE}\nClose this window to stop it.`);
  openBrowser();
});

import { createScene } from './scene.js';
import { openCamera, closeCamera, glimpse } from './camera.js';
import { setUpTalk } from './talk.js';

const LOOK_EVERY_MS = 15_000;
const $ = (id) => document.getElementById(id);

let scene;
let running = false;
let mode = 'demo';
let inFlight = false;
let timer;
let note = '';
let info = { used: 0, limit: 0 };

function showStatus() {
  const count = mode === 'live' ? ` | ${info.used} of ${info.limit} AI requests today` : ' | free';
  $('status').textContent = `${mode === 'live' ? 'Live AI' : 'Demo'}: ${note}${count}`;
}
const say = (text) => { note = text; showStatus(); };

function receive(next) {
  info = next;
  scene.show(next.world);
  const live = document.querySelector('[value=live]');
  live.disabled = !next.hasKey;
  $('live-note').textContent = next.hasKey
    ? `sends a small camera picture to Anthropic at each look and uses your API credit, usually well under 1 US cent per look. Messages to Pim use it too. At most ${next.limit} requests a day (${next.used} used).`
    : 'needs an API key. Double-click "Add API Key" in the app folder, then reload this page.';
}

async function look() {
  if (!running || inFlight || document.hidden) return; // nobody watching: no looking, no spending
  inFlight = true;
  try {
    const seen = await glimpse();
    if (!running) return;
    if (mode === 'live' && !seen) { stop('The camera stopped. Press Resume to reconnect it.'); return; }
    say('looking');
    // The picture itself only leaves the browser in live mode.
    const body = mode === 'live' ? { mode, image: seen.image, sense: seen.sense } : { mode, sense: seen?.sense };
    const response = await fetch('/api/cycle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    receive(result);
    if (result.error) { result.fatal ? stop(result.error) : say(result.error); return; }
    $('subtitle').textContent = result.world.history.at(-1).thought;
    if (running) say(seen ? 'watching' : 'dreaming without a camera');
    else showStatus();
  } catch {
    say('lost contact with the app. Is the black window still open?');
  } finally { inFlight = false; }
}

async function start() {
  $('start').disabled = $('pause').disabled = true;
  $('menu-error').textContent = '';
  mode = document.querySelector('[name=mode]:checked').value;
  try {
    await openCamera();
  } catch (error) {
    const why = error.name === 'NotAllowedError' ? 'Camera access was blocked.' : error.name === 'NotReadableError' ? 'Another app is using the camera.' : 'No camera was found.';
    if (mode === 'live') { // the live artist cannot work blind
      const help = `${why} Allow the camera (icon in the address bar), or choose Demo.`;
      $('menu-error').textContent = help;
      if ($('menu').hidden) say(help);
      $('start').disabled = $('pause').disabled = false;
      return;
    }
  }
  $('start').disabled = $('pause').disabled = false;
  $('menu').hidden = true;
  $('bar').hidden = $('talk').hidden = false;
  scene.pim.wake(true);
  $('pause').textContent = 'Pause';
  running = true;
  stayAwake();
  say('waking up');
  clearInterval(timer);
  timer = setInterval(look, LOOK_EVERY_MS);
  setTimeout(look, 1500); // give the webcam a moment to adjust to the light
}

function stop(why = 'paused, camera off') {
  running = false;
  scene.pim.wake(false);
  $('talk').hidden = true;
  clearInterval(timer);
  closeCamera();
  wakeLock?.release().catch(() => {});
  $('pause').textContent = 'Resume';
  say(why);
}

// Keep the laptop screen from sleeping while the artwork runs. The browser drops this when the tab is hidden.
let wakeLock;
async function stayAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed, for example on low battery */ }
}
document.addEventListener('visibilitychange', () => { if (running && !document.hidden) stayAwake(); });

// Pim's answers. In the demo Pim has its own; in live mode each message is one small AI request, without a picture.
async function askPim(turns) {
  if (mode !== 'live') return null;
  const response = await fetch('/api/talk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turns, mood: scene.pim.mood() }) });
  const result = await response.json();
  info = { ...info, used: result.used ?? info.used };
  showStatus();
  if (!result.text) throw { words: result.error };
  return result.text;
}

$('start').onclick = start;
$('pause').onclick = () => (running ? stop() : start());
$('back').onclick = () => { stop(); $('subtitle').textContent = ''; $('bar').hidden = true; $('menu').hidden = false; };
$('fullscreen').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
document.addEventListener('fullscreenchange', () => { $('fullscreen').textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen'; });

// Hide the controls and the pointer when nobody touches anything.
let idle;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idle);
  idle = setTimeout(() => { if (running) document.body.classList.add('idle'); }, 4000);
}
for (const type of ['pointermove', 'pointerdown', 'keydown']) addEventListener(type, wake);
wake();

try {
  scene = createScene($('view'));
  setUpTalk({ form: $('talk'), input: $('message'), pim: scene.pim, things: () => info.world.objects.map((o) => o.id), ask: askPim });
  receive(await (await fetch('/api/status')).json());
} catch (error) {
  console.error(error);
  $('start').disabled = true;
  $('menu-error').textContent = scene ? 'Could not load the world. Restart the app.' : 'This browser cannot draw 3D (WebGL is off). Try Chrome or Edge.';
}

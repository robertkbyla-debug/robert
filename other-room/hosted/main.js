// The Other Room as a claude.ai page. The world lives in this browser; there is no server.
// Claude is only ever asked after a click: one look becomes a sequence of changes, played one by one.
import { createScene } from './scene.js';
import { openCamera, closeCamera, glimpse } from './camera.js';
import { perform, newWorld, SHAPES, MOTIONS } from './world.js';
import { demoDecision } from './demo-artist.js';
import { BRIEF, describeWorld } from './artist-brief.js';
import { PIM, describeForPim } from './character-brief.js';
import { setUpTalk } from './talk.js';

const STEP_MS = 15_000;
const STEPS = 8;
const LOOKS_PER_DAY = 20;
const WORDS_PER_DAY = 100; // messages to Pim that Claude answers
const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

function recall(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function remember(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is off: carry on without it */ } }

const SAVE = 'other-room-world-3'; // worlds from before the room was rebuilt had another form
const saved = recall(SAVE);
let world = Array.isArray(saved?.objects) && Array.isArray(saved?.history) && saved.environment && saved.room && saved.version === 3 ? saved : newWorld();
let sample = null;
let scene;
let mode = 'demo';
let running = false;
let thinking = null; // AbortController while Claude is being asked
let plan = []; // Claude's remaining steps
let timer;

const say = (text) => { $('status').textContent = `${mode === 'demo' ? 'Demo' : 'Claude'}: ${text}`; };

function act(decision) {
  world = perform(world, decision, mode);
  remember(SAVE, world);
  scene.show(world);
  $('subtitle').textContent = world.history.at(-1).thought;
}

async function tick() {
  if (!running || document.hidden) return;
  if (mode === 'demo') {
    const seen = await glimpse();
    if (!running) return;
    act(demoDecision(world, seen?.sense));
    say(seen ? 'watching' : 'dreaming without a camera');
  } else if (plan.length) {
    act(plan.shift());
    say(plan.length ? `${plan.length} more changes to come` : 'finished. Press Look again when you want it to see the room');
  }
}

const REPLY = `This time, one glimpse has to last. First give the room as you read it from the picture. It replaces the furniture (what you invented or copied before stays). Then plan a performance of exactly ${STEPS} steps, played ${STEP_MS / 1000} seconds apart. All steps carry out one intention, which is the theme. In step 1 the room is simply shown, with no commands, and its thought says what you noticed. Then the intention develops step by step to a clear end, and the last step lets it be seen whole. Each later step has 1 to 4 commands, using your ids from the room or from earlier steps.

Reply with only this JSON:
{"observation": "...", "theme": "...", "room": {"floor": 0.76, "ceiling": 0.1, "left": 0.15, "right": 0.85, "things": [{"id":"sofa","shape":"box","box":[0.1,0.55,0.5,0.85],"standing":true,"depth":0.6,"thickness":0.5}]}, "steps": [{"thought": "...", "commands": [...]}]}
- observation: one short sentence on what the glimpse felt like.
- theme: your intention, in one plain sentence.
- thought: one short, plain, strange sentence shown on screen, about what you are doing and why. No art-world jargon.

Every command is one of these, with every field present:
{"action":"create","id":"salt-tower-2","shape":"box","position":{"x":0,"y":0,"z":0},"size":{"x":2,"y":6,"z":2},"rotation":{"x":0,"y":0,"z":0},"color":"#a1b2c3","glow":false,"motion":"still"}
{"action":"copy","id":"sofa-2","of":"sofa","position":{"x":0,"y":0,"z":0}}
{"action":"remove","id":"..."}
{"action":"restore","id":"..."}
{"action":"move","id":"...","position":{"x":0,"y":0,"z":0}}
{"action":"turn","id":"...","rotation":{"x":0,"y":30,"z":0}}
{"action":"animate","id":"...","motion":"float"}
{"action":"resize","id":"...","size":{"x":2,"y":6,"z":2}}
{"action":"recolor","id":"...","color":"#a1b2c3"}
{"action":"environment","sky":"#...","horizon":"#...","light":"#...","intensity":1.5,"fog":0.4}
shape is one of ${SHAPES.join(', ')}. motion is one of ${MOTIONS.join(', ')}.`;

const PROBLEMS = {
  not_granted: 'Claude was not allowed. Reload the page to be asked again, or use the demo',
  sampling_disabled: 'Claude is not available on this account',
  images_unavailable: 'pictures cannot be sent to Claude here',
  rate_limited: 'too many requests, or your Claude usage limit is reached. Try later',
  session_expired: 'please sign in to Claude again',
  refused: 'the artist refused this glimpse. Try another',
  invalid_json: 'the artist was unintelligible. Try again',
};

function today(what, add = 0) {
  const day = new Date().toLocaleDateString('sv');
  const was = recall(what);
  const count = (was?.day === day && Number.isInteger(was.count) ? was.count : 0) + add;
  if (add) remember(what, { day, count });
  return count;
}
const looksToday = (add) => today('other-room-looks', add);

// Pim's answers. Runs only when a message is sent with Send or Enter.
async function askPim(turns, onText) {
  if (mode !== 'claude') return null; // the demo has its own answers
  if (today('other-room-words') >= WORDS_PER_DAY) throw { words: 'I have talked enough for one day. Tomorrow.' };
  today('other-room-words', 1);
  const setting = `${PIM}\n\n${describeForPim(world, scene.pim.mood())}\n\nThe visitor says:\n`;
  const messages = turns.map((turn, i) => (i ? turn : { ...turn, content: setting + turn.content }));
  try {
    const { text } = await sample(messages, { cache: false, onText: ({ text }) => { if (text.trimStart().startsWith('[')) onText(text); } });
    return text;
  } catch (error) {
    console.warn('Pim:', error.code);
    throw { words: { rate_limited: 'Too many words at once. Give me a while.', not_granted: 'I am not allowed to talk with Claude\'s voice here. Reload the page to be asked again.', refused: 'I would rather not talk about that.' }[error.code] ?? 'I lost the thread. Say that again?' };
  }
}

// Runs from a click on Start or Look again, never from the timer.
async function askClaude() {
  if (thinking) return;
  if (looksToday() >= LOOKS_PER_DAY) { closeCamera(); say(`daily limit of ${LOOKS_PER_DAY} looks reached. The artist rests until tomorrow`); return; }
  const call = thinking = new AbortController();
  $('look').disabled = true;
  try {
    say('looking');
    await openCamera();
    await wait(1500); // give the webcam a moment to adjust to the light
    const seen = await glimpse();
    if (!seen) throw { code: 'no_camera' };
    if (call.signal.aborted) return;
    const picture = new Blob([Uint8Array.from(atob(seen.image), (c) => c.charCodeAt(0))], { type: 'image/jpeg' });
    say('thinking about one picture. This can take a minute or two');
    looksToday(1);
    const answer = await sample.json(`${BRIEF}\n\n${REPLY}\n\n${describeWorld(world, seen.sense.palette)}`, { images: [picture], signal: call.signal, cache: false });
    if (call.signal.aborted) return;
    const steps = Array.isArray(answer?.steps) ? answer.steps.slice(0, STEPS) : [];
    if (!steps.length) throw { code: 'invalid_json' };
    plan = steps.map((step, i) => ({ room: i === 0 ? answer.room : null, observation: answer.observation, theme: answer.theme, thought: step?.thought, commands: step?.commands }));
    beat();
  } catch (error) {
    closeCamera();
    if (call.signal.aborted) return;
    if (!error.code || typeof error.code !== 'string') say(cameraProblem(error));
    else say(error.code === 'no_camera' ? 'the camera gave no picture. Try again' : PROBLEMS[error.code] ?? 'the connection failed. Try again');
  } finally {
    if (thinking === call) { thinking = null; $('look').disabled = false; }
  }
}

function cameraProblem(error) {
  if (error.name === 'NotFoundError') return 'no camera was found';
  if (error.name === 'NotReadableError') return 'another app is using the camera';
  return 'the camera is not allowed. If you just allowed it, try again';
}

function beat() { clearInterval(timer); timer = setInterval(tick, STEP_MS); tick(); }

async function start() {
  mode = document.querySelector('[name=mode]:checked').value;
  remember('other-room-mode', mode);
  running = true;
  scene.pim.wake(true);
  $('menu').hidden = true;
  $('bar').hidden = $('talk').hidden = false;
  $('look').hidden = mode !== 'claude';
  $('pause').textContent = 'Pause';
  say('waking up');
  if (mode === 'claude') {
    if (plan.length) { openCamera().then(() => { if (!running) closeCamera(); }, () => {}); beat(); } else await askClaude();
    return;
  }
  await openCamera().catch(() => {}); // the demo also works without a camera
  if (!running || mode !== 'demo') { closeCamera(); return; }
  await wait(1500);
  if (running) beat();
}

function stop() {
  running = false;
  scene.pim.wake(false);
  $('talk').hidden = true;
  clearInterval(timer);
  thinking?.abort();
  closeCamera();
  $('pause').textContent = 'Resume';
  say('paused, camera off');
}

$('start').onclick = start;
$('look').onclick = () => { if (!running) { running = true; $('pause').textContent = 'Pause'; scene.pim.wake(true); $('talk').hidden = false; } askClaude(); };
$('pause').onclick = () => (running ? stop() : start());
$('back').onclick = () => { stop(); plan = []; $('subtitle').textContent = ''; $('bar').hidden = true; $('menu').hidden = false; };
$('fullscreen').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => say('fullscreen is not available here'));
document.addEventListener('fullscreenchange', () => { $('fullscreen').textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen'; });

let idle;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idle);
  idle = setTimeout(() => { if (running && !thinking && (mode === 'demo' || plan.length)) document.body.classList.add('idle'); }, 4000);
}
for (const type of ['pointermove', 'pointerdown', 'keydown']) addEventListener(type, wake);

try {
  scene = createScene($('view'));
  scene.show(world);
  setUpTalk({ form: $('talk'), input: $('message'), pim: scene.pim, things: () => world.objects.map((o) => o.id), ask: askPim });
} catch (error) {
  console.error(error);
  $('start').disabled = true;
  $('menu-error').textContent = 'This browser cannot draw 3D (WebGL is off). Try Chrome or Edge.';
}

sample = await window.claude?.use('sample').catch(() => null) ?? null;
const limits = await sample?.limits().catch(() => null);
if (limits?.images) {
  $('mode-claude').disabled = false;
  $('claude-note').textContent = `makes ${STEPS} changes over two minutes from one picture, sent when you press Start. The camera stays on so the room stays live, but no other picture is sent. Pim answers through Claude too, from your words only. Uses your normal Claude limits, at most ${LOOKS_PER_DAY} looks and ${WORDS_PER_DAY} messages a day`;
  if (recall('other-room-mode') === 'claude' && !$('menu').hidden) $('mode-claude').checked = true;
} else {
  $('claude-note').textContent = 'not available in this view. Try opening the page on claude.ai in Chrome or Edge';
}

// The world: a rebuilt version of the real room, and the only ways it may be changed.
// Every artist (simulated or AI) has to go through these functions.

export const SHAPES = ['box', 'sphere', 'cone', 'cylinder', 'pyramid', 'crystal', 'ring', 'arch'];
export const MOTIONS = ['still', 'spin', 'float'];
export const MAX_THINGS = 14; // pieces of furniture and so on, found in the picture
export const MAX_INVENTED = 16; // copies and new objects
export const MAX_ALTERED = 3; // furniture that may differ from the real room at once, so the room stays recognisable
export const MAX_OBJECTS = MAX_THINGS + MAX_INVENTED;
export const MAX_COMMANDS = 8;

export function newWorld() {
  return {
    version: 3, // worlds from before the wide, sharp picture do not fit any more
    cycle: 0,
    theme: '',
    environment: { sky: '#0c0b16', horizon: '#2b2436', light: '#ffffff', intensity: 1.5, fog: 0.2 },
    room: { floor: 0.76, ceiling: 0.1, left: 0.16, right: 0.84, seen: false },
    objects: [],
    history: [],
  };
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round = (n) => Math.round(n * 100) / 100;

function number(value, lo, hi, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${name} must be a number`);
  return round(clamp(value, lo, hi));
}
function color(value, name = 'color') {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${name} must look like #aabbcc`);
  return value.toLowerCase();
}
function oneOf(value, list, name) {
  if (!list.includes(value)) throw new Error(`${name} must be one of ${list.join(', ')}`);
  return value;
}
const position = (p) => ({ x: number(p?.x, -44, 44, 'position.x'), y: number(p?.y, 0, 30, 'position.y'), z: number(p?.z, -24, 22, 'position.z') });
const size = (s) => ({ x: number(s?.x, 0.3, 60, 'size.x'), y: number(s?.y, 0.3, 32, 'size.y'), z: number(s?.z, 0.3, 30, 'size.z') });
const rotation = (r) => ({ x: number(r?.x, -360, 360, 'rotation.x'), y: number(r?.y, -360, 360, 'rotation.y'), z: number(r?.z, -360, 360, 'rotation.z') });

function find(world, id) {
  const object = world.objects.find((o) => o.id === id);
  if (!object) throw new Error('no object with that id');
  return object;
}
function freshId(world, id) {
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,32}$/.test(id)) throw new Error('id must be short, lowercase, with dashes');
  if (world.objects.some((o) => o.id === id)) throw new Error('that id already exists');
  if (world.objects.filter((o) => !o.found).length >= MAX_INVENTED) throw new Error('too many copies and inventions; remove one first');
  return id;
}
// "home" is where an object was first seen. Its skin is the part of the camera picture at that place,
// and it keeps that skin wherever the artist moves it.
const settle = (o) => ({ ...o, home: { position: { ...o.position }, size: { ...o.size }, rotation: { ...o.rotation } } });

// ---- From picture to space ----
// The webcam is imagined at the open front of the room, level, 57 units from the back wall.
export const WEBCAM = { fov: 45, aspect: 16 / 9, z: 35, toBackWall: 57 };
const HALF = Math.tan((WEBCAM.fov / 2) * Math.PI / 180);
export const webcamHeight = (room) => (2 * room.floor - 1) * HALF * WEBCAM.toBackWall;

// A point in the picture (fractions from the top left) at a given distance from the webcam.
export function unproject(room, u, v, distance) {
  return { x: (2 * u - 1) * HALF * WEBCAM.aspect * distance, y: webcamHeight(room) + (1 - 2 * v) * HALF * distance, z: WEBCAM.z - distance };
}

function build(room, thing, id) {
  const [a, b, c, d] = [0, 1, 2, 3].map((i) => number(thing.box?.[i], 0, 1, 'box'));
  const [u0, u1, v0, v1] = [Math.min(a, c), Math.max(a, c), Math.min(b, d), Math.max(b, d)];
  if (u1 - u0 < 0.02 || v1 - v0 < 0.02) throw new Error('box is too small');
  const standing = thing.standing === true;
  const byEye = 16 + number(thing.depth, 0, 1, 'depth') * 40;
  // Where something meets the floor in the picture tells how far away it is.
  const distance = standing && v1 > 0.55 && v1 < 0.97 ? clamp(webcamHeight(room) / ((2 * v1 - 1) * HALF), 16, 56) : byEye;
  const low = unproject(room, u0, v1, distance), high = unproject(room, u1, v0, distance);
  const bottom = standing ? 0 : Math.max(0, low.y);
  const width = high.x - low.x;
  const deep = Math.min(width * number(thing.thickness, 0.02, 1.5, 'thickness'), distance > 56 ? 1 : 57.5 - distance + 1);
  return settle({
    id, shape: oneOf(thing.shape, SHAPES, 'shape'),
    position: position({ x: (low.x + high.x) / 2, y: bottom, z: low.z - deep / 2 }),
    size: size({ x: width, y: Math.max(0.3, high.y - bottom), z: deep }),
    rotation: { x: 0, y: 0, z: 0 }, color: '#ffffff', glow: false, motion: 'still', found: true,
  });
}

// Rebuilds the room from what was seen. What the artist invented stays; furniture is replaced.
export function setRoom(world, seen) {
  const applied = [], rejected = [];
  let room;
  try {
    room = { floor: number(seen?.floor, 0.6, 0.95, 'floor'), ceiling: number(seen?.ceiling, -0.2, 0.4, 'ceiling'), left: number(seen?.left, 0, 0.45, 'left'), right: number(seen?.right, 0.55, 1, 'right'), seen: true };
  } catch (error) { return { applied, rejected: [`room: ${error.message}`] }; }
  world.room = room;
  const invented = world.objects.filter((o) => !o.found).slice(-MAX_INVENTED);
  world.objects = [];
  for (const thing of (Array.isArray(seen.things) ? seen.things : []).slice(0, MAX_THINGS)) {
    try { world.objects.push(build(room, thing, freshId(world, thing?.id))); } catch (error) { rejected.push(`thing ${String(thing?.id).slice(0, 32)}: ${error.message}`); }
  }
  world.objects.push(...invented.filter((o) => !world.objects.some((other) => other.id === o.id)));
  applied.push(`room with ${world.objects.filter((o) => o.found).length} things`);
  return { applied, rejected };
}

// ---- The artist's commands ----
const same = (a, b) => a.x === b.x && a.y === b.y && a.z === b.z;
export const isAltered = (o) => o.motion !== 'still' || o.color !== '#ffffff' || !same(o.position, o.home.position) || !same(o.size, o.home.size) || !same(o.rotation, o.home.rotation);

// Finds an object the artist wants to change. Most of the furniture has to stay as it really is.
function change(world, id) {
  const o = find(world, id);
  if (o.found && !isAltered(o) && world.objects.filter((other) => other.found && isAltered(other)).length >= MAX_ALTERED) {
    throw new Error(`only ${MAX_ALTERED} pieces of furniture may differ from the real room; restore one first`);
  }
  return o;
}
// Furniture can shrink to half or grow to double, and no further.
const nearHome = ({ home }, s) => size(Object.fromEntries(['x', 'y', 'z'].map((k) => [k, clamp(s[k], home.size[k] / 2, home.size[k] * 2)])));

const ACTIONS = {
  create(world, c) {
    world.objects.push(settle({
      id: freshId(world, c.id),
      shape: oneOf(c.shape, SHAPES, 'shape'),
      position: position(c.position),
      size: size(c.size),
      rotation: rotation(c.rotation),
      color: color(c.color),
      glow: c.glow === true,
      motion: oneOf(c.motion, MOTIONS, 'motion'),
    }));
  },
  copy(world, c) {
    const { found, ...original } = structuredClone(find(world, c.of));
    world.objects.push({ ...original, position: position(c.position), id: freshId(world, c.id) });
  },
  remove(world, c) {
    const o = find(world, c.id);
    if (o.found) throw new Error('furniture from the real room cannot be removed');
    world.objects = world.objects.filter((other) => other !== o);
  },
  restore(world, c) { const o = find(world, c.id); Object.assign(o, structuredClone(o.home), { color: '#ffffff', motion: 'still' }); },
  move(world, c) { const o = change(world, c.id); o.position = position(c.position); },
  turn(world, c) { const o = change(world, c.id); o.rotation = rotation(c.rotation); },
  resize(world, c) { const o = change(world, c.id); o.size = o.found ? nearHome(o, size(c.size)) : size(c.size); },
  recolor(world, c) { const o = change(world, c.id); o.color = color(c.color); },
  animate(world, c) { const o = change(world, c.id); o.motion = oneOf(c.motion, MOTIONS, 'motion'); },
  environment(world, c) {
    world.environment = {
      sky: color(c.sky, 'sky'), horizon: color(c.horizon, 'horizon'), light: color(c.light, 'light'),
      intensity: number(c.intensity, 0.4, 3, 'intensity'), fog: number(c.fog, 0, 1, 'fog'),
    };
  },
};

// Runs each command that is valid and reports the ones that are not. A bad command never half-applies.
export function applyCommands(world, commands) {
  const applied = [], rejected = [];
  const list = Array.isArray(commands) ? commands : [];
  for (const command of list.slice(0, MAX_COMMANDS)) {
    const label = `${String(command?.action).slice(0, 20)} ${String(command?.id ?? '').slice(0, 32)}`.trim();
    try {
      if (!Object.hasOwn(ACTIONS, command?.action)) throw new Error('unknown action');
      ACTIONS[command.action](world, command);
      applied.push(label);
    } catch (error) {
      rejected.push(`${label}: ${error.message}`);
    }
  }
  if (list.length > MAX_COMMANDS) rejected.push(`only the first ${MAX_COMMANDS} commands were used`);
  return { applied, rejected };
}

// One whole decision: the rebuilt room, if there is one, then the changes, then the memory of it.
export function perform(world, decision, artist) {
  const next = structuredClone(world);
  const line = (text) => String(text ?? '').slice(0, 300);
  const results = [...(decision.room ? [setRoom(next, decision.room)] : []), applyCommands(next, decision.commands)];
  next.cycle++;
  next.theme = line(decision.theme);
  next.history = [...next.history, {
    time: new Date().toISOString(), artist, observation: line(decision.observation), thought: line(decision.thought),
    applied: results.flatMap((r) => r.applied), rejected: results.flatMap((r) => r.rejected),
  }].slice(-20);
  return next;
}

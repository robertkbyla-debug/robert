// The world: what it is made of, and the only ways it may be changed.
// Every artist (simulated or AI) has to go through applyCommands().

export const SHAPES = ['box', 'sphere', 'cone', 'cylinder', 'pyramid', 'crystal', 'ring', 'arch'];
export const MOTIONS = ['still', 'spin', 'float'];
export const MAX_OBJECTS = 40;
export const MAX_COMMANDS = 8;
const RADIUS = 22; // objects stay inside this circle so they never swallow the camera

export function newWorld() {
  return {
    cycle: 0,
    theme: '',
    environment: { sky: '#1b1740', horizon: '#a8586a', ground: '#3f4a52', light: '#ffc890', intensity: 1.6, fog: 0.4 },
    objects: [
      { id: 'first-stone', shape: 'crystal', position: { x: 0, y: 1.5, z: 0 }, size: { x: 3, y: 6, z: 3 }, rotation: { x: 0, y: 20, z: 0 }, color: '#7fd1c7', glow: true, motion: 'float' },
    ],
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
function position(p) {
  let x = number(p?.x, -1000, 1000, 'position.x');
  let z = number(p?.z, -1000, 1000, 'position.z');
  const distance = Math.hypot(x, z);
  if (distance > RADIUS) { x = round(x * RADIUS / distance); z = round(z * RADIUS / distance); }
  return { x, y: number(p?.y, 0, 18, 'position.y'), z };
}
const size = (s) => ({ x: number(s?.x, 0.3, 10, 'size.x'), y: number(s?.y, 0.3, 16, 'size.y'), z: number(s?.z, 0.3, 10, 'size.z') });
const rotation = (r) => ({ x: number(r?.x, -360, 360, 'rotation.x'), y: number(r?.y, -360, 360, 'rotation.y'), z: number(r?.z, -360, 360, 'rotation.z') });

function find(world, id) {
  const object = world.objects.find((o) => o.id === id);
  if (!object) throw new Error('no object with that id');
  return object;
}

const ACTIONS = {
  create(world, c) {
    if (typeof c.id !== 'string' || !/^[a-z0-9-]{1,32}$/.test(c.id)) throw new Error('id must be short, lowercase, with dashes');
    if (world.objects.some((o) => o.id === c.id)) throw new Error('that id already exists');
    if (world.objects.length >= MAX_OBJECTS) throw new Error('the world is full; remove something first');
    world.objects.push({
      id: c.id,
      shape: oneOf(c.shape, SHAPES, 'shape'),
      position: position(c.position),
      size: size(c.size),
      rotation: rotation(c.rotation),
      color: color(c.color),
      glow: c.glow === true,
      motion: oneOf(c.motion, MOTIONS, 'motion'),
    });
  },
  remove(world, c) { const o = find(world, c.id); world.objects = world.objects.filter((other) => other !== o); },
  move(world, c) { const o = find(world, c.id); o.position = position(c.position); },
  resize(world, c) { const o = find(world, c.id); o.size = size(c.size); },
  recolor(world, c) { const o = find(world, c.id); o.color = color(c.color); },
  environment(world, c) {
    world.environment = {
      sky: color(c.sky, 'sky'), horizon: color(c.horizon, 'horizon'), ground: color(c.ground, 'ground'),
      light: color(c.light, 'light'), intensity: number(c.intensity, 0.4, 3, 'intensity'), fog: number(c.fog, 0, 1, 'fog'),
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

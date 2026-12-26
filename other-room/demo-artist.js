// The free, simulated artist. It rebuilds the room from rough patches of colour found in the browser,
// then keeps altering what it built. Every few looks it returns to the room as it is.

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = (lo, hi) => lo + Math.random() * (hi - lo);
const RETURN_EVERY = 7;
const dim = (hex) => `#${[1, 3, 5].map((k) => Math.round(parseInt(hex.slice(k, k + 2), 16) * 0.35).toString(16).padStart(2, '0')).join('')}`;

// Used when there is no camera.
const IMAGINED = { floor: 0.76, ceiling: 0.1, left: 0.16, right: 0.84, things: [
  { id: 'bed', shape: 'box', box: [0.12, 0.6, 0.5, 0.88], standing: true, depth: 0.5, thickness: 0.7 },
  { id: 'wardrobe', shape: 'box', box: [0.68, 0.22, 0.84, 0.8], standing: true, depth: 0.9, thickness: 0.5 },
  { id: 'window', shape: 'box', box: [0.36, 0.24, 0.56, 0.48], standing: false, depth: 1, thickness: 0.05 },
  { id: 'lamp', shape: 'sphere', box: [0.56, 0.4, 0.63, 0.5], standing: false, depth: 0.8, thickness: 1 },
] };

export function demoDecision(world, sense) {
  const n = world.cycle + 1;
  const { brightness, motion, palette } = sense ?? { brightness: 0.5, motion: 0 };
  const observation = `${brightness < 0.3 ? 'A dim' : brightness > 0.65 ? 'A bright' : 'A half-lit'}, ${motion > 0.15 ? 'restless' : 'still'} room${sense ? '' : ', imagined'}.`;
  const decision = (thought, commands, room = null) => ({ observation, thought, theme: 'demo: the room, misremembered', room, commands });
  const light = { action: 'environment', sky: '#0c0b16', horizon: palette ? dim(palette[1]) : '#2b2436', light: '#ffffff', intensity: 1.5, fog: 0.2 };

  const things = world.objects;
  if (!world.room.seen || !things.length || n % RETURN_EVERY === 0) {
    return decision('I put the room back the way I found it. Almost.', [...things.filter((o) => !o.found).slice(0, 7).map((o) => ({ action: 'remove', id: o.id })), light], sense?.room ?? IMAGINED);
  }

  const o = pick(things), other = pick(things);
  const gestures = {
    lift: () => ['Something here has stopped agreeing with the floor.', [
      { action: 'move', id: o.id, position: { ...o.position, y: o.position.y + between(3, 9) } }, { action: 'animate', id: o.id, motion: 'float' }]],
    stretch: () => ['I remember it taller than it was.', [
      { action: 'resize', id: o.id, size: { x: o.size.x * between(0.6, 0.9), y: o.size.y * between(1.5, 2.2), z: o.size.z } }]],
    multiply: () => ['It happened once. I keep it happening.', [1, 2, 3, 4].map((i) => (
      { action: 'copy', id: `echo-${n}-${i}`, of: o.id, position: { x: o.position.x + i * 1.5, y: o.position.y + i * 2.5, z: o.position.z + i * 3 } }))],
    turn: () => ['The furniture turns away from being looked at.', [o, other].map((t) => (
      { action: 'turn', id: t.id, rotation: { x: between(-15, 15), y: between(-70, 70), z: between(-25, 25) } }))],
    shrink: () => ['Far away is only a kind of small.', [
      { action: 'resize', id: o.id, size: { x: o.size.x * 0.4, y: o.size.y * 0.4, z: o.size.z * 0.4 } }]],
    stain: () => ['I leave the lamp on in one colour only.', [
      { action: 'recolor', id: o.id, color: palette?.[4] ?? '#e8b070' },
      { ...light, light: palette?.[3] ?? '#ffc890', intensity: between(0.8, 2.4), fog: between(0.1, 0.6) }]],
  };
  const choice = things.length > 32 ? 'shrink' : pick(Object.keys(gestures).filter((g) => g !== 'multiply' || things.length < 30));
  const [thought, commands] = gestures[choice]();
  return decision(thought, commands);
}

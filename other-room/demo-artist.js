// The free, simulated artist. It returns the same kind of decision as the AI,
// steered a little by the camera's brightness, hue and movement (all measured in the browser).

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = (lo, hi) => lo + Math.random() * (hi - lo);

function hsl(h, s, l) {
  const f = (n) => {
    const k = (n + h / 30) % 12;
    const v = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export function demoDecision(world, sense) {
  const n = world.cycle + 1;
  const seen = sense ?? { brightness: 0.5 + 0.4 * Math.sin(n / 3), hue: (n * 47) % 360, motion: Math.random() * 0.3 };
  const { brightness, hue, palette } = seen;
  const tint = (shift = 0, l = 0.55) => hsl((hue + shift + 360) % 360, 0.45, l);
  const paint = (i, fallback) => (palette ? palette[Math.min(4, 2 + (i % 3))] : fallback); // the room's lighter colours
  const shade = (hex, by) => `#${[1, 3, 5].map((k) => Math.round(Math.min(255, parseInt(hex.slice(k, k + 2), 16) * by)).toString(16).padStart(2, '0')).join('')}`;
  const spot = (r = 18) => { const a = between(0, 6.28), d = Math.sqrt(Math.random()) * r; return { x: d * Math.cos(a), y: 0, z: d * Math.sin(a) }; };
  const make = (name, i, rest) => ({
    action: 'create', id: `${name}-${n}-${i}`, shape: 'box', position: spot(), size: { x: 2, y: 2, z: 2 },
    rotation: { x: 0, y: between(0, 90), z: 0 }, color: paint(i, tint(i * 14)), glow: false, motion: 'still', ...rest,
  });

  const gestures = {
    procession() {
      const a = between(0, 6.28), shape = pick(['box', 'pyramid', 'cylinder']);
      return ['A line of quiet things sets out for somewhere it cannot name.', Array.from({ length: 5 }, (_, i) =>
        make('walker', i, { shape, position: { x: Math.cos(a) * (i * 5 - 10) - Math.sin(a) * 9, y: 0, z: Math.sin(a) * (i * 5 - 10) + Math.cos(a) * 9 }, size: { x: 1.4, y: 2 + i * 1.3, z: 1.4 } }))];
    },
    tower() {
      const base = spot(14);
      return ['Something in the room leans upward. Here it becomes a tower nobody climbs.', Array.from({ length: 4 }, (_, i) =>
        make('tower', i, { shape: i === 3 ? 'pyramid' : 'box', position: { ...base, y: i * 3 }, size: { x: 4 - i * 0.8, y: 3, z: 4 - i * 0.8 }, rotation: { x: 0, y: i * 17, z: 0 }, glow: i === 3 }))];
    },
    gate() {
      const p = spot(15);
      return ['A door without a wall. I leave a small light behind it.', [
        make('gate', 0, { shape: 'arch', position: p, size: { x: 8, y: 9, z: 4 } }),
        make('lamp', 1, { shape: 'sphere', position: { ...p, y: 2.5 }, size: { x: 1.4, y: 1.4, z: 1.4 }, color: paint(2, tint(170, 0.7)), glow: true, motion: 'float' })]];
    },
    satellites() {
      return ['Movement, remembered as slow metal in the air.', [0, 1, 2].map((i) =>
        make('moon', i, { shape: pick(['ring', 'crystal', 'sphere']), position: { ...spot(16), y: between(8, 15) }, size: { x: 3, y: 3, z: 3 }, color: paint(i, tint(180 + i * 20, 0.65)), motion: pick(['spin', 'float']), glow: i === 0 }))];
    },
    alteration() {
      const o = pick(world.objects), other = pick(world.objects);
      return ['I return to what I made before and refuse to leave it alone.', [
        { action: 'resize', id: o.id, size: { x: o.size.x * between(0.7, 1.5), y: o.size.y * between(0.8, 1.9), z: o.size.z * between(0.7, 1.5) } },
        { action: 'recolor', id: o.id, color: paint(n, tint(200, 0.6)) },
        { action: 'move', id: other.id, position: { x: other.position.x * 0.6, y: other.position.y + between(0, 4), z: other.position.z * 0.6 } }]];
    },
    erosion() {
      return ['Forgetting is also a tool. I take a few of them back.',
        world.objects.slice(0, 5).map((o) => ({ action: 'remove', id: o.id }))];
    },
  };

  let choice = pick(['procession', 'tower', 'gate', 'satellites', 'alteration']);
  if (!world.objects.length && choice === 'alteration') choice = 'gate';
  if (seen.motion > 0.25 && Math.random() < 0.6) choice = 'satellites';
  if (world.objects.length > 30) choice = 'erosion';
  const [thought, commands] = gestures[choice]();

  if (palette) commands.push({
    action: 'environment', sky: shade(palette[0], 0.8), horizon: palette[2], ground: shade(palette[1], 1.1), light: palette[4],
    intensity: 1.1 + brightness * 1.4, fog: between(0.15, 0.45),
  });
  else if (n % 2 === 1) commands.push({
    action: 'environment', sky: tint(200, 0.08 + brightness * 0.25), horizon: tint(20, 0.3 + brightness * 0.3), ground: tint(120, 0.2 + brightness * 0.12),
    light: tint(-20, 0.8), intensity: 0.9 + brightness * 1.4, fog: between(0.15, 0.75),
  });

  const light = brightness < 0.3 ? 'a dim' : brightness > 0.65 ? 'a bright' : 'a half-lit';
  const pace = seen.motion > 0.15 ? 'restless' : 'still';
  return { observation: sense ? `The camera gave me ${light}, ${pace} room.` : `I imagined ${light}, ${pace} room.`, thought, theme: 'demo: monuments to small moments', commands };
}

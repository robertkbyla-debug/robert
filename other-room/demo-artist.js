// The free, simulated artist. It rebuilds the room from rough patches of colour found in the browser,
// picks one thing in it, and carries out one idea with it, a step per look. Then it puts the room back.

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const STEPS = 6; // looks per idea, counting the return to the real room
const dim = (hex) => `#${[1, 3, 5].map((k) => Math.round(parseInt(hex.slice(k, k + 2), 16) * 0.35).toString(16).padStart(2, '0')).join('')}`;

// Used when there is no camera.
const IMAGINED = { floor: 0.76, ceiling: 0.1, left: 0.16, right: 0.84, things: [
  { id: 'bed', shape: 'box', box: [0.12, 0.6, 0.5, 0.88], standing: true, depth: 0.5, thickness: 0.7 },
  { id: 'wardrobe', shape: 'box', box: [0.68, 0.22, 0.84, 0.8], standing: true, depth: 0.9, thickness: 0.5 },
  { id: 'window', shape: 'box', box: [0.36, 0.24, 0.56, 0.48], standing: false, depth: 1, thickness: 0.05 },
  { id: 'lamp', shape: 'sphere', box: [0.56, 0.4, 0.63, 0.5], standing: false, depth: 0.8, thickness: 1 },
] };

// Each idea adds one step at a time, so that its shape can be read. "o" is the chosen thing as it really is.
const copy = (o, i, position) => ({ action: 'copy', id: `echo-${i}`, of: o.id, position });
const scale = (size, by) => ({ x: size.x * by, y: size.y * by, z: size.z * by });
const inward = (o) => (o.position.x > 0 ? -1 : 1); // away from the nearest side wall
const IDEAS = {
  staircase: {
    thoughts: ['I want to climb out of this room. This will be the first step.', 'A second step.', 'A third. It holds.', 'Almost at the ceiling.', 'A staircase, made only of what was here.'],
    step: (o, i) => [copy(o, i, { x: o.position.x + inward(o) * i * o.size.x * 0.3, y: o.position.y + i * Math.min(5, o.size.y * 0.7), z: o.position.z - i })],
  },
  family: {
    thoughts: ['This one looks lonely. I give it a child.', 'And a smaller one.', 'And a smaller one still.', 'The smallest stands in front.', 'A family, in order of size.'],
    step: (o, i) => [
      copy(o, i, { x: o.position.x + inward(o) * i * o.size.x * 0.55, y: 0, z: Math.min(18, o.position.z + i * 3.5) }),
      { action: 'resize', id: `echo-${i}`, size: scale(o.size, 0.75 ** i) },
    ],
  },
  leaving: {
    thoughts: ['One thing here wants to leave. It lets go of the floor.', 'It is getting lighter.', 'It forgets how heavy it was.', 'It turns towards the way out.', 'Everything else stays, and watches it go.'],
    step: (o, i) => [
      { action: 'move', id: o.id, position: { ...o.position, y: o.position.y + i * 2, z: Math.min(12, o.position.z + i * 2) } },
      { action: 'turn', id: o.id, rotation: { x: 0, y: inward(o) * i * 9, z: 0 } },
      ...(i === 1 ? [{ action: 'animate', id: o.id, motion: 'float' }] : []),
    ],
  },
};

export function demoDecision(world, sense) {
  const { brightness, motion, palette } = sense ?? { brightness: 0.5, motion: 0 };
  const observation = `${brightness < 0.3 ? 'A dim' : brightness > 0.65 ? 'A bright' : 'A half-lit'}, ${motion > 0.15 ? 'restless' : 'still'} room${sense ? '' : ', imagined'}.`;
  const decision = (theme, thought, commands, room = null) => ({ observation, thought, theme, room, commands });

  // The idea in progress is remembered in the theme: "demo: staircase of thing-2, step 3".
  const [, name, id, done] = /^demo: (\w+) of ([a-z0-9-]+), step (\d+)$/.exec(world.theme) ?? [];
  const subject = world.objects.find((o) => o.found && o.id === id);
  const step = Number(done) + 1;
  if (Object.hasOwn(IDEAS, name ?? '') && subject && step < STEPS) {
    return decision(`demo: ${name} of ${id}, step ${step}`, IDEAS[name].thoughts[step - 1], IDEAS[name].step({ ...subject, ...subject.home }, step));
  }

  // Furniture of a middling size that stands at the back makes the clearest subject. What is close to the camera is probably a person.
  const things = world.objects.filter((o) => o.found);
  const clear = things.filter((o) => o.position.y === 0 && o.position.z < 0 && o.size.x > 3 && o.size.x < 22);
  const invented = world.objects.filter((o) => !o.found);
  const back = things.filter((o) => o.position.z < 0);
  const subjects = clear.length ? clear : back.length ? back : things;
  if (/^demo: the room as it is/.test(world.theme) && subjects.length && !invented.length) {
    const next = pick(Object.keys(IDEAS).filter((idea) => !world.theme.endsWith(idea))), chosen = pick(subjects);
    return decision(`demo: ${next} of ${chosen.id}, step 1`, IDEAS[next].thoughts[0], IDEAS[next].step(chosen, 1));
  }
  const light = { action: 'environment', sky: '#0c0b16', horizon: palette ? dim(palette[1]) : '#2b2436', light: '#ffffff', intensity: 1.5, fog: 0.2 };
  return decision(`demo: the room as it is, after ${name ?? 'nothing'}`, 'This is the room, as I found it.', [...invented.slice(0, 7).map((o) => ({ action: 'remove', id: o.id })), light], sense?.room ?? IMAGINED);
}

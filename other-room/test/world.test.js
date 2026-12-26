import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommands, newWorld, perform, setRoom, isAltered, MAX_ALTERED, MAX_INVENTED, MAX_OBJECTS } from '../world.js';
import { demoDecision } from '../demo-artist.js';

const v = (x, y, z) => ({ x, y, z });
const create = (id, extra) => ({ action: 'create', id, shape: 'box', position: v(1, 0, 1), size: v(1, 1, 1), rotation: v(0, 0, 0), color: '#AABBCC', glow: false, motion: 'still', ...extra });
const ROOM = { floor: 0.75, ceiling: 0.1, left: 0.1, right: 0.9, things: [
  { id: 'sofa', shape: 'box', box: [0.1, 0.5, 0.5, 0.85], standing: true, depth: 0.5, thickness: 0.5 },
  { id: 'window', shape: 'box', box: [0.6, 0.2, 0.8, 0.4], standing: false, depth: 1, thickness: 0.02 }] };

test('every kind of command changes the world', () => {
  const w = newWorld();
  const { applied, rejected } = applyCommands(w, [
    create('a'), { action: 'copy', id: 'b', of: 'a', position: v(9, 9, 9) },
    { action: 'move', id: 'a', position: v(5, 2, 5) }, { action: 'resize', id: 'a', size: v(2, 3, 4) },
    { action: 'recolor', id: 'a', color: '#112233' }, { action: 'turn', id: 'a', rotation: v(0, 45, 0) }, { action: 'animate', id: 'a', motion: 'spin' },
    { action: 'environment', sky: '#000011', horizon: '#223344', light: '#ffffff', intensity: 1, fog: 0.5 },
  ]);
  assert.deepEqual(rejected, []);
  assert.equal(applied.length, 8);
  const [a, b] = w.objects;
  assert.deepEqual([a.position, a.size, a.color, a.rotation.y, a.motion], [v(5, 2, 5), v(2, 3, 4), '#112233', 45, 'spin']);
  assert.deepEqual([b.position, b.home.position, a.home.position], [v(9, 9, 9), v(1, 0, 1), v(1, 0, 1)]);
  assert.equal(w.environment.sky, '#000011');
  applyCommands(w, [{ action: 'remove', id: 'b' }]);
  assert.equal(w.objects.length, 1);
});

test('the room is rebuilt in space, and inventions survive a rebuild', () => {
  const w = newWorld();
  applyCommands(w, [create('guest')]);
  assert.deepEqual(setRoom(w, ROOM).rejected, []);
  setRoom(w, ROOM);
  assert.deepEqual(w.objects.map((o) => o.id), ['sofa', 'window', 'guest']);
  const [sofa, window] = w.objects;
  assert.equal(sofa.position.y, 0);
  assert.ok(sofa.position.x < 0 && window.position.x > 0, 'left stays left');
  assert.ok(sofa.position.z > window.position.z, 'the sofa is nearer than the window');
  assert.ok(window.position.y > 5 && window.position.z >= -23);
});

test('invalid commands and rooms are refused and leave the world unchanged', () => {
  const w = newWorld(), before = structuredClone(w);
  const bad = [null, { action: 'constructor' }, { action: 'explode' }, create('Bad Id!'), create('x', { shape: 'dog' }),
    create('x', { color: 'red' }), create('x', { size: v(1, NaN, 1) }), { action: 'copy', id: 'y', of: 'ghost', position: v(0, 0, 0) }];
  assert.equal(applyCommands(w, bad).rejected.length, bad.length);
  applyCommands(w, 'nonsense');
  for (const room of [null, 'x', { floor: 'low' }]) assert.equal(setRoom(w, room).rejected.length, 1);
  assert.deepEqual(w, before);
  const { rejected } = setRoom(w, { ...ROOM, things: [null, { id: 'x' }, { ...ROOM.things[0], box: [0.5, 0.5, 0.5, 0.5] }, ROOM.things[0]] });
  assert.equal(rejected.length, 3);
  assert.equal(w.objects.length, 1);
});

test('extreme numbers are clamped and the world cannot overfill', () => {
  const w = newWorld();
  applyCommands(w, [create('far', { position: v(900, 900, 900), size: v(999, 999, 0) })]);
  assert.deepEqual([w.objects[0].position, w.objects[0].size], [v(32, 30, 22), v(44, 32, 0.3)]);
  for (let i = 0; i < 100; i++) applyCommands(w, [create(`n-${i}`)]);
  assert.equal(w.objects.length, MAX_INVENTED);
  setRoom(w, ROOM);
  assert.ok(w.objects.length <= MAX_OBJECTS);
});

test('the real room stays recognisable', () => {
  const w = newWorld(), sofa = ROOM.things[0];
  setRoom(w, { ...ROOM, things: [1, 2, 3, 4, 5].map((i) => ({ ...sofa, id: `s-${i}` })) });
  const move = (i) => applyCommands(w, [{ action: 'move', id: `s-${i}`, position: v(0, 9, 0) }]).rejected.length;
  assert.deepEqual([1, 2, 3, 4].map(move), [0, 0, 0, 1]);
  assert.equal(applyCommands(w, [{ action: 'remove', id: 's-5' }]).rejected.length, 1);
  applyCommands(w, [{ action: 'resize', id: 's-1', size: v(40, 30, 30) }]);
  assert.ok(Math.abs(w.objects[0].size.y - w.objects[0].home.size.y * 2) < 0.02);
  applyCommands(w, [{ action: 'restore', id: 's-1' }]);
  assert.equal(isAltered(w.objects[0]), false);
  assert.equal(move(4), 0);
});

test('the demo artist only ever makes valid decisions', () => {
  let w = newWorld();
  const themes = new Set();
  for (let i = 0; i < 500; i++) {
    const palette = ['#000000', '#332211', '#776655', '#aa9988', '#ffffff'];
    w = perform(w, demoDecision(w, i % 2 ? { brightness: Math.random(), motion: Math.random(), palette, room: ROOM } : null), 'demo');
    assert.deepEqual(w.history.at(-1).rejected, []);
    assert.ok(w.objects.filter((o) => o.found && isAltered(o)).length <= MAX_ALTERED);
    themes.add(w.theme.replace(/ of .*/, ''));
  }
  for (const idea of ['staircase', 'family', 'leaving']) assert.ok(themes.has(`demo: ${idea}`), idea);
});

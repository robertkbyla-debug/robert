import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommands, newWorld, MAX_OBJECTS } from '../world.js';
import { demoDecision } from '../demo-artist.js';

const v = (x, y, z) => ({ x, y, z });
const create = (id, extra) => ({ action: 'create', id, shape: 'box', position: v(1, 0, 1), size: v(1, 1, 1), rotation: v(0, 0, 0), color: '#AABBCC', glow: false, motion: 'still', ...extra });

test('every kind of command changes the world', () => {
  const w = newWorld();
  const { applied, rejected } = applyCommands(w, [
    create('a'), create('b'),
    { action: 'move', id: 'a', position: v(5, 2, 5) }, { action: 'resize', id: 'a', size: v(2, 3, 4) },
    { action: 'recolor', id: 'a', color: '#112233' }, { action: 'remove', id: 'b' },
    { action: 'environment', sky: '#000011', horizon: '#223344', ground: '#111111', light: '#ffffff', intensity: 1, fog: 0.5 },
  ]);
  assert.deepEqual(rejected, []);
  assert.equal(applied.length, 7);
  const a = w.objects.find((o) => o.id === 'a');
  assert.deepEqual([a.position, a.size, a.color], [v(5, 2, 5), v(2, 3, 4), '#112233']);
  assert.ok(!w.objects.some((o) => o.id === 'b'));
  assert.equal(w.environment.sky, '#000011');
});

test('invalid commands are refused and leave the world unchanged', () => {
  const w = newWorld(), before = structuredClone(w);
  const bad = [null, { action: 'constructor' }, { action: 'explode' }, create('Bad Id!'), create('x', { shape: 'dog' }),
    create('x', { color: 'red' }), create('x', { size: v(1, NaN, 1) }), { action: 'move', id: 'first-stone' }];
  assert.equal(applyCommands(w, bad).rejected.length, bad.length);
  applyCommands(w, [{ action: 'move', id: 'ghost', position: v(0, 0, 0) }, create('first-stone')]);
  applyCommands(w, 'nonsense');
  assert.deepEqual(w, before);
});

test('extreme numbers are clamped and the world cannot overfill', () => {
  const w = newWorld();
  applyCommands(w, [create('far', { position: v(900, 900, 0), size: v(999, 999, 0) })]);
  assert.deepEqual(w.objects.at(-1).position, v(22, 18, 0));
  assert.deepEqual(w.objects.at(-1).size, v(10, 16, 0.3));
  for (let i = 0; i < 100; i++) applyCommands(w, [create(`n-${i}`)]);
  assert.equal(w.objects.length, MAX_OBJECTS);
});

test('the demo artist only ever makes valid commands', () => {
  const w = newWorld();
  for (let i = 0; i < 500; i++) {
    const d = demoDecision(w, i % 2 ? { brightness: Math.random(), hue: Math.random() * 360, motion: Math.random(), palette: i % 4 === 1 ? ['#000000', '#332211', '#776655', '#aa9988', '#ffffff'] : undefined } : null);
    assert.deepEqual(applyCommands(w, d.commands).rejected, []);
    w.cycle++;
  }
});

// Plain JSON files in ./data. Images are never written.
import fs from 'node:fs';
import path from 'node:path';
import { newWorld } from './world.js';

const DIR = process.env.OTHER_ROOM_DATA ?? path.join(import.meta.dirname, 'data');
const WORLD = path.join(DIR, 'world.json');
const USAGE = path.join(DIR, 'usage.json');
fs.mkdirSync(DIR, { recursive: true });

function write(file, value) {
  const text = JSON.stringify(value, null, 2);
  fs.writeFileSync(`${file}.tmp`, text);
  try { fs.renameSync(`${file}.tmp`, file); } // so a crash cannot leave half a file
  catch { fs.writeFileSync(file, text); } // Windows antivirus sometimes blocks the rename
}

export function loadWorld() {
  if (!fs.existsSync(WORLD)) return newWorld();
  try {
    const w = JSON.parse(fs.readFileSync(WORLD, 'utf8'));
    if (!Array.isArray(w.objects) || !Array.isArray(w.history) || !w.environment || !w.room || w.version !== 3) throw new Error('incomplete');
    return w;
  } catch {
    fs.copyFileSync(WORLD, path.join(DIR, 'world.broken.json'));
    console.log('The saved world was unreadable. It was kept as data/world.broken.json and a new one was started.');
    return newWorld();
  }
}
export const saveWorld = (world) => write(WORLD, world);

const today = () => new Date().toLocaleDateString('sv'); // 2026-01-31, local time

export function requestsToday() {
  if (!fs.existsSync(USAGE)) return 0;
  try {
    const { day, count } = JSON.parse(fs.readFileSync(USAGE, 'utf8'));
    if (!Number.isInteger(count) || count < 0) throw new Error('not a count');
    return day === today() ? count : 0;
  } catch { // unreadable counter: rest until tomorrow rather than guess and spend
    write(USAGE, { day: today(), count: 1_000_000 });
    return 1_000_000;
  }
}
export const countRequest = () => write(USAGE, { day: today(), count: requestsToday() + 1 });

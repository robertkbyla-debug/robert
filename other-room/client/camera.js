// The webcam, kept small. Frames live only in memory and are overwritten at the next look.
const video = document.createElement('video');
video.muted = true;
video.playsInline = true;
const canvas = document.createElement('canvas');
canvas.width = 480;
canvas.height = 270;
const context = canvas.getContext('2d', { willReadFrequently: true });
let stream = null;
let previous = null;

// Fills a 16:9 canvas from the middle of the video, whatever the webcam's shape.
function cover(target, { width, height }) {
  const scale = Math.max(width / video.videoWidth, height / video.videoHeight);
  const w = video.videoWidth * scale, h = video.videoHeight * scale;
  target.drawImage(video, (width - w) / 2, (height - h) / 2, w, h);
}

export async function openCamera() {
  closeCamera();
  stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  video.srcObject = stream;
  await video.play();
}

export function closeCamera() {
  stream?.getTracks().forEach((track) => track.stop());
  stream = previous = before = null;
  swings = [];
  video.srcObject = null;
}

const isLive = () => stream?.getVideoTracks()[0]?.readyState === 'live' && video.videoWidth > 0;

// The live, sharp picture that is projected onto the rebuilt room. It never leaves the page.
export const LIVE = document.createElement('canvas');
LIVE.width = 1280;
LIVE.height = 720;
const liveContext = LIVE.getContext('2d');
export function drawLive() {
  if (!isLive()) return false;
  cover(liveContext, LIVE);
  return true;
}

// How much is moving, where, and whether it swings back and forth like a waving hand. For the character.
const small = document.createElement('canvas');
small.width = 64;
small.height = 36;
const smallContext = small.getContext('2d', { willReadFrequently: true });
let before = null;
let swings = []; // when the movement last changed direction
let swing = { x: 0.5, way: 0 };
export function senseMotion() {
  if (!isLive()) return null;
  cover(smallContext, small);
  const { data } = smallContext.getImageData(0, 0, 64, 36);
  const greys = new Float32Array(64 * 36);
  let count = 0, sumX = 0, sumY = 0;
  for (let i = 0; i < greys.length; i++) {
    greys[i] = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3;
    if (before && Math.abs(greys[i] - before[i]) > 20) { count++; sumX += i % 64; sumY += Math.floor(i / 64); }
  }
  before = greys;
  const amount = count / greys.length, now = performance.now();
  if (amount > 0.6) return { amount: 0, x: 0.5, y: 0.5, waving: false }; // the light changed, nobody moved
  const x = count ? sumX / count / 64 : swing.x, y = count ? sumY / count / 36 : 0.5;
  if (count > 8 && Math.abs(x - swing.x) > 0.02) {
    const way = Math.sign(x - swing.x);
    if (swing.way && way !== swing.way) swings.push(now);
    swing = { x, way };
  }
  swings = swings.filter((t) => now - t < 2000);
  return { amount, x, y, waving: swings.length >= 4 };
}

// The room's five main colours, darkest first, pushed a little further than reality.
function findPalette(pixels) {
  const light = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  const sorted = pixels.toSorted((a, b) => light(a) - light(b));
  let centres = [0.05, 0.28, 0.5, 0.72, 0.95].map((q) => sorted[Math.floor(q * (sorted.length - 1))]);
  for (let round = 0; round < 6; round++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (const p of pixels) {
      let best = 0, least = Infinity;
      centres.forEach((c, i) => { const d = (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2 + (c[2] - p[2]) ** 2; if (d < least) { least = d; best = i; } });
      for (let k = 0; k < 3; k++) sums[best][k] += p[k];
      sums[best][3]++;
    }
    centres = centres.map((c, i) => (sums[i][3] ? sums[i].slice(0, 3).map((v) => v / sums[i][3]) : c));
  }
  return centres.sort((a, b) => light(a) - light(b)).map((c) => {
    const grey = light(c);
    return `#${c.map((v) => Math.round(Math.min(255, Math.max(0, grey + (v - grey) * 1.7))).toString(16).padStart(2, '0')).join('')}`;
  });
}

// A guess at the room without any AI: patches of similar colour become its furniture.
function findRoom(data) {
  const W = 32, H = 18, size = canvas.width / W, cells = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sum = [0, 0, 0];
    for (let j = 3; j < size; j += 4) for (let i = 3; i < size; i += 4) { const p = ((y * size + j) * canvas.width + x * size + i) * 4; for (let k = 0; k < 3; k++) sum[k] += data[p + k] / 9; }
    cells.push(sum);
  }
  const alike = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const patch = new Array(W * H).fill(-1), found = [];
  for (let start = 0; start < W * H; start++) {
    if (patch[start] >= 0) continue;
    const p = { cells: 0, x0: W, y0: H, x1: 0, y1: 0 }, queue = [start], mean = [...cells[start]];
    patch[start] = found.length;
    while (queue.length) {
      const c = queue.pop(), x = c % W, y = Math.floor(c / W);
      p.cells++; p.x0 = Math.min(p.x0, x); p.x1 = Math.max(p.x1, x + 1); p.y0 = Math.min(p.y0, y); p.y1 = Math.max(p.y1, y + 1);
      for (let k = 0; k < 3; k++) mean[k] += (cells[c][k] - mean[k]) / p.cells;
      for (const [ok, next] of [[x > 0, c - 1], [x < W - 1, c + 1], [y > 0, c - W], [y < H - 1, c + W]]) {
        if (ok && patch[next] < 0 && alike(cells[next], cells[c]) < 48 && alike(cells[next], mean) < 100) { patch[next] = found.length; queue.push(next); }
      }
    }
    found.push(p);
  }
  const floor = 0.76;
  const things = found
    .filter((p) => (p.x0 > 0 && p.x1 < W) || p.y1 - p.y0 < H * 0.4) // tall patches at the edge are side walls
    .filter((p) => p.y1 < H || (p.x0 > 0 && p.x1 < W)) // patches in the bottom corners are floor
    .filter((p) => p.cells >= 6 && p.x1 - p.x0 < W * 0.6 && p.y1 - p.y0 < H * 0.9 && p.cells > (p.x1 - p.x0) * (p.y1 - p.y0) * 0.35)
    .sort((a, b) => b.cells - a.cells).slice(0, 10)
    .map((p, i) => {
      const standing = p.y1 / H > floor;
      return { id: `thing-${i + 1}`, shape: 'box', box: [p.x0 / W, p.y0 / H, p.x1 / W, p.y1 / H], standing, depth: standing ? 0.35 : 0.92, thickness: standing ? 0.45 : 0.15 };
    });
  return { floor, ceiling: 0.1, left: 0.14, right: 0.86, things };
}

// One look: a small JPEG for the AI, and a few plain measurements for the free demo artist.
export async function glimpse() {
  if (!isLive()) return null;
  cover(context, canvas);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const greys = [], pixels = [];
  let r = 0, g = 0, b = 0, change = 0;
  for (let i = 0; i < data.length; i += 4 * 61) {
    r += data[i]; g += data[i + 1]; b += data[i + 2];
    const grey = (data[i] + data[i + 1] + data[i + 2]) / 765;
    if (previous) change += Math.abs(grey - previous[greys.length]);
    greys.push(grey);
    pixels.push([data[i], data[i + 1], data[i + 2]]);
  }
  previous = greys;
  const n = greys.length;
  return {
    image: canvas.toDataURL('image/jpeg', 0.6).split(',')[1],
    sense: {
      brightness: (r + g + b) / (765 * n),
      hue: (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180 / Math.PI + 360) % 360,
      motion: Math.min(1, change / n * 4),
      palette: findPalette(pixels),
      room: findRoom(data),
    },
  };
}

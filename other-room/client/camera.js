// The webcam, kept small. Frames live only in memory and are overwritten at the next look.
const video = document.createElement('video');
video.muted = true;
video.playsInline = true;
const canvas = document.createElement('canvas');
canvas.width = 320;
canvas.height = 240;
const context = canvas.getContext('2d', { willReadFrequently: true });
let stream = null;
let previous = null;

export async function openCamera() {
  closeCamera();
  stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  video.srcObject = stream;
  await video.play();
}

export function closeCamera() {
  stream?.getTracks().forEach((track) => track.stop());
  stream = previous = null;
  video.srcObject = null;
}

// A tiny frame for the scenery (sky and mountains). It never leaves the page.
export const PEEK = { width: 48, height: 36 };
const small = document.createElement('canvas');
small.width = PEEK.width;
small.height = PEEK.height;
const smallContext = small.getContext('2d', { willReadFrequently: true });
export function peek() {
  if (stream?.getVideoTracks()[0]?.readyState !== 'live' || !video.videoWidth) return null;
  smallContext.drawImage(video, 0, 0, PEEK.width, PEEK.height);
  return smallContext.getImageData(0, 0, PEEK.width, PEEK.height).data;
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

// One look: a small JPEG for the AI, and a few plain measurements for the free demo artist.
export async function glimpse() {
  if (stream?.getVideoTracks()[0]?.readyState !== 'live' || !video.videoWidth) return null;
  const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
  const w = video.videoWidth * scale, h = video.videoHeight * scale;
  context.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);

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
    pixels: data, width: canvas.width, height: canvas.height, // for the textures on screen; stays in the page
    image: canvas.toDataURL('image/jpeg', 0.6).split(',')[1],
    sense: {
      brightness: (r + g + b) / (765 * n),
      hue: (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180 / Math.PI + 360) % 360,
      motion: Math.min(1, change / n * 4),
      palette: findPalette(pixels),
    },
  };
}

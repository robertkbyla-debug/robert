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

// One look: a small JPEG for the AI, and three plain numbers for the free demo artist.
export async function glimpse() {
  if (stream?.getVideoTracks()[0]?.readyState !== 'live' || !video.videoWidth) return null;
  const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
  const w = video.videoWidth * scale, h = video.videoHeight * scale;
  context.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);

  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const greys = [];
  let r = 0, g = 0, b = 0, change = 0;
  for (let i = 0; i < data.length; i += 4 * 61) {
    r += data[i]; g += data[i + 1]; b += data[i + 2];
    const grey = (data[i] + data[i + 1] + data[i + 2]) / 765;
    if (previous) change += Math.abs(grey - previous[greys.length]);
    greys.push(grey);
  }
  previous = greys;
  const n = greys.length;
  return {
    image: canvas.toDataURL('image/jpeg', 0.6).split(',')[1],
    sense: {
      brightness: (r + g + b) / (765 * n),
      hue: (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180 / Math.PI + 360) % 360,
      motion: Math.min(1, change / n * 4),
    },
  };
}

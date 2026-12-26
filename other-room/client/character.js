// Pim: a small lodger who lives in the rebuilt room. It moves, looks and reacts on its own, many times a second,
// without any AI. What it says comes from talk.js.
import * as THREE from 'three';
import { WEBCAM } from './world.js';
import { senseMotion } from './camera.js';

const HALF = Math.tan((WEBCAM.fov / 2) * Math.PI / 180) * WEBCAM.aspect;
const FRONT = 9, REAR = -19;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function build() {
  const paper = new THREE.MeshStandardMaterial({ color: '#f3ead8', roughness: 0.85 });
  const ink = new THREE.MeshStandardMaterial({ color: '#1c1a22', roughness: 0.35 });
  const wool = new THREE.MeshStandardMaterial({ color: '#e0592a', roughness: 0.95 });
  const part = (parent, geometry, material, x, y, z) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); parent.add(m); return m; };
  const joint = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

  const root = new THREE.Group(), body = joint(root, 0, 1.5, 0);
  part(body, new THREE.CapsuleGeometry(1.15, 1.5, 12, 28).scale(1, 1, 0.85), paper, 0, 1.5, 0);
  part(body, new THREE.TorusGeometry(0.92, 0.3, 14, 32).rotateX(Math.PI / 2), wool, 0, 2.95, 0);
  part(body, new THREE.CapsuleGeometry(0.24, 1.0, 6, 14), wool, 0.45, 2.2, 0.95).rotation.z = 0.12;
  const head = joint(body, 0, 3.1, 0);
  part(head, new THREE.SphereGeometry(1.35, 36, 28).scale(1.08, 1, 0.98), paper, 0, 1.3, 0);
  const eyes = [-0.48, 0.48].map((x) => part(head, new THREE.SphereGeometry(0.21, 18, 14).scale(1, 1.35, 0.6), ink, x, 1.35, 1.2));
  for (const x of [-0.95, 0.95]) part(head, new THREE.SphereGeometry(0.4, 18, 14), paper, x, 2.35, 0);
  const mouth = part(head, new THREE.SphereGeometry(0.17, 16, 10).scale(1.3, 1, 0.4), ink, 0, 0.82, 1.24);
  const arms = [-1, 1].map((side) => { const g = joint(body, side * 1.05, 2.45, 0); part(g, new THREE.CapsuleGeometry(0.27, 1.35, 8, 16), paper, 0, -0.75, 0); return g; });
  const legs = [-1, 1].map((side) => { const g = joint(root, side * 0.52, 1.7, 0); part(g, new THREE.CapsuleGeometry(0.33, 0.8, 8, 16), paper, 0, -0.75, 0); part(g, new THREE.SphereGeometry(0.42, 18, 12).scale(1, 0.6, 1.4), wool, 0, -1.42, 0.18); return g; });

  // A soft round shadow is what makes it stand on the floor of a photograph.
  const spot = document.createElement('canvas');
  spot.width = spot.height = 64;
  const c = spot.getContext('2d'), fade = c.createRadialGradient(32, 32, 4, 32, 32, 32);
  fade.addColorStop(0, 'rgba(0,0,0,.55)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = fade;
  c.fillRect(0, 0, 64, 64);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 4.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(spot), transparent: true, depthWrite: false }));
  return { root, body, head, eyes, mouth, arms, legs, shadow };
}

export function createCharacter(scene, camera, canvas, things) {
  const { root, body, head, eyes, mouth, arms, legs, shadow } = build();
  scene.add(root, shadow);
  const bubble = document.createElement('p');
  bubble.id = 'bubble';
  bubble.hidden = true;
  document.body.append(bubble);

  const place = new THREE.Vector3(7, 0, 4), goal = place.clone(), focus = new THREE.Vector3(0, 8, 40);
  let turn = 0, stride = 0, stuck = 0, nextStroll = 6, awake = false;
  let act = 'none', actLeft = 0, focusLeft = 0, speechLeft = 0, thinking = false, blink = 2, clock = 0, greeted = -60, startled = -60;
  let room = null, motion = null;

  // Where it can stand and still be seen.
  function inside(p) {
    p.z = clamp(p.z, REAR, FRONT);
    const wall = (edge) => (2 * edge - 1) * HALF * WEBCAM.toBackWall;
    const view = HALF * 0.8 * (WEBCAM.z - p.z);
    p.x = clamp(p.x, Math.max(-view, wall(room?.left ?? 0) + 2), Math.min(view, wall(room?.right ?? 1) - 2));
    return p;
  }
  function walk(x, z) { goal.copy(inside(new THREE.Vector3(x, 0, z))); stuck = 0; nextStroll = clock + 9 + Math.random() * 8; }
  function look(at, seconds = 3) { focus.copy(at); focusLeft = seconds; }
  const viewer = () => new THREE.Vector3(0, camera.position.y, WEBCAM.z);

  function say(text, more = false) {
    thinking = false;
    bubble.textContent = text;
    bubble.hidden = !text;
    speechLeft = more ? 30 : 2.5 + text.length * 0.065;
    if (text) look(viewer(), speechLeft);
  }
  function think() { say('...', true); thinking = true; }

  const LENGTH = { wave: 2.4, hop: 1.3, dance: 5, nod: 1.6, shake: 1.6, sit: 9 };
  function perform(name, target) {
    if (LENGTH[name]) { act = name; actLeft = LENGTH[name]; if (name !== 'hop') goal.copy(place); return; }
    if (name === 'come') return walk(place.x * 0.3, FRONT);
    if (name === 'away') return walk(place.x > 0 ? 40 : -40, -6);
    const t = things.get(target);
    if (!t) return;
    look(t.target, 6);
    if (name === 'go') walk(t.target.x, t.target.z + t.size.z / 2 + 2.2);
    if (name === 'hide') walk(t.target.x, t.target.z - t.size.z / 2 - 2.2);
  }

  // Things that stand in the way. It walks around them.
  function pushOut(p) {
    for (const t of things.values()) {
      if (t.dying || t.target.y - t.size.y / 2 > 5 || t.size.y < 1.2) continue;
      const wide = t.size.x / 2 + 1.3, deep = t.size.z / 2 + 1.1, dx = p.x - t.target.x, dz = p.z - t.target.z;
      if (Math.abs(dx) >= wide || Math.abs(dz) >= deep) continue;
      if (deep - Math.abs(dz) < wide - Math.abs(dx) || wide > 12) p.z = t.target.z + (dz >= 0 || t.target.z - deep < REAR ? deep : -deep);
      else p.x = t.target.x + Math.sign(dx || 1) * wide;
    }
  }

  // ---- The mouse: click Pim, or click the floor ----
  const ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), wall = new THREE.Plane(new THREE.Vector3(0, 0, 1), -12);
  const aim = (e) => ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), camera);
  const POKES = ['Hey! That tickles.', 'Yes? I am standing right here.', 'Careful. I am mostly paper.', 'Again! No. Not again.'];
  let pokes = 0;
  canvas.addEventListener('pointermove', (e) => {
    if (!awake || !motionAllowsPointer()) return;
    aim(e);
    const at = ray.ray.intersectPlane(wall, new THREE.Vector3());
    if (at) look(at, 1.5);
    canvas.style.cursor = ray.intersectObject(root, true).length ? 'pointer' : '';
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (!awake) return;
    aim(e);
    if (ray.intersectObject(root, true).length) { perform('hop'); say(POKES[pokes++ % POKES.length]); return; }
    const at = ray.ray.intersectPlane(floor, new THREE.Vector3());
    if (at && at.z > -30) { act = 'none'; walk(at.x, at.z); look(at.setY(2), 1.5); }
  });
  const motionAllowsPointer = () => speechLeft <= 0 && act === 'none';

  // ---- The camera: movement in the real room ----
  function react() {
    motion = senseMotion() ?? motion;
    if (!motion) return;
    if (motion.waving && clock - greeted > 7 && act === 'none' && !thinking) {
      greeted = clock;
      perform('wave');
      if (speechLeft <= 0) say(['Oh, hello!', 'I see you waving.', 'Hello again, you.'][Math.floor(Math.random() * 3)]);
    } else if (motion.amount > 0.3 && clock - startled > 14 && act === 'none') {
      startled = clock;
      perform('hop');
    } else if (motion.amount > 0.012 && speechLeft <= 0 && focusLeft < 0.4) {
      const far = 25; // roughly where a person in front of the camera would be
      look(new THREE.Vector3((motion.x * 2 - 1) * HALF * far, camera.position.y + (0.5 - motion.y) * far * 0.8, WEBCAM.z - far), 0.6);
    }
  }

  let sensed = 0;
  function update(dt, time) {
    clock = time;
    if (awake && time - sensed > 0.1) { sensed = time; react(); }

    // Walk
    if (awake && time > nextStroll && act === 'none' && speechLeft <= 0) walk((Math.random() * 2 - 1) * 22, Math.random() * 14 - 5);
    const way = goal.clone().sub(place).setY(0), left = way.length();
    const walking = left > 0.4 && act !== 'sit' && stuck < 0.7;
    if (walking) {
      const before = place.clone();
      place.addScaledVector(way.normalize(), Math.min(left, dt * 7.5));
      pushOut(place);
      inside(place);
      stuck = place.distanceTo(before) < dt * 1.5 ? stuck + dt : 0;
      stride += dt * 9;
    } else goal.copy(place);

    // Face the way it walks, or what it is looking at
    focusLeft -= dt;
    const facing = walking ? Math.atan2(way.x, way.z) : focusLeft > 0 ? clamp(Math.atan2(focus.x - place.x, focus.z - place.z), -1.1, 1.1) : Math.sin(time * 0.3) * 0.35;
    turn += Math.atan2(Math.sin(facing - turn), Math.cos(facing - turn)) * (1 - Math.exp(-dt * 6));

    // Pose
    if (actLeft > 0 && (actLeft -= dt) <= 0) act = 'none';
    const swing = walking ? Math.sin(stride) : 0, beat = Math.sin(time * 9), settle = 1 - Math.exp(-dt * 12);
    const hop = act === 'hop' ? Math.abs(Math.sin((LENGTH.hop - actLeft) * 4.8)) * 1.8 : act === 'dance' ? Math.abs(beat) * 0.55 : 0;
    const to = (o, k, v) => { o[k] += (v - o[k]) * settle; };
    root.position.set(place.x, place.y + hop, place.z);
    to(root.rotation, 'y', turn + (act === 'dance' ? Math.sin(time * 4.5) * 0.6 : 0));
    if (Math.abs(root.rotation.y - turn) > Math.PI) root.rotation.y = turn;
    to(body.position, 'y', act === 'sit' ? 0.45 : 1.5 + Math.sin(time * 1.8) * 0.05 + (walking ? Math.abs(swing) * 0.16 : 0));
    to(body.rotation, 'z', act === 'dance' ? beat * 0.16 : swing * 0.05);
    legs.forEach((leg, i) => { to(leg.rotation, 'x', act === 'sit' ? -1.45 : (i ? 1 : -1) * swing * 0.7); to(leg.position, 'y', act === 'sit' ? 0.75 : 1.7); });
    arms.forEach((arm, i) => {
      const side = i ? 1 : -1, waving = act === 'wave' && i === 1;
      to(arm.rotation, 'x', waving ? 0 : (i ? -1 : 1) * swing * 0.6 + (thinking && i ? -2.1 : 0));
      to(arm.rotation, 'z', waving ? 2.6 + beat * 0.35 : act === 'dance' ? side * (1.6 + beat * 0.6) : act === 'hop' ? side * 1.5 : side * 0.28);
    });
    const eyeLine = place.y + 6, near = Math.hypot(focus.x - place.x, focus.z - place.z) + 0.1;
    to(head.rotation, 'x', act === 'nod' ? Math.sin(time * 11) * 0.3 : thinking ? -0.22 : focusLeft > 0 ? clamp(Math.atan2(eyeLine - focus.y, near), -0.5, 0.5) : 0);
    to(head.rotation, 'y', act === 'shake' ? Math.sin(time * 11) * 0.5 : focusLeft > 0 && !walking ? clamp(Math.atan2(focus.x - place.x, focus.z - place.z) - turn, -0.7, 0.7) : 0);
    to(head.rotation, 'z', thinking ? 0.2 : 0);
    if ((blink -= dt) < 0) blink = 1.5 + Math.random() * 4;
    for (const e of eyes) e.scale.y = blink < 0.12 ? 0.1 : 1;
    mouth.scale.y = speechLeft > 0.8 && !thinking ? 0.6 + Math.abs(Math.sin(time * 13)) * 1.2 : 0.35;
    shadow.position.set(place.x, 0.06, place.z);
    shadow.material.opacity = 1 - hop * 0.3;

    // Speech, drawn as ordinary text so that it is always sharp
    if (speechLeft > 0 && (speechLeft -= dt) <= 0) { bubble.hidden = true; thinking = false; }
    if (!bubble.hidden) {
      const top = new THREE.Vector3(place.x, place.y + hop + 8.2, place.z).project(camera);
      const half = bubble.offsetWidth / 2 + 12;
      bubble.style.left = `${clamp((top.x + 1) / 2 * innerWidth, half, Math.max(half, innerWidth - half))}px`;
      bubble.style.top = `${Math.max(bubble.offsetHeight + 64, (1 - top.y) / 2 * innerHeight)}px`;
    }
  }

  return {
    update, say, think, perform,
    setRoom(next) { room = next; inside(place); goal.copy(place); },
    notice(at) { if (speechLeft <= 0) look(at, 4); }, // the artist changed something
    wake(on) { awake = on; if (!on) { say(''); act = 'none'; } },
    mood: () => (!motion ? 'You cannot feel the visitor moving.' : motion.amount > 0.012 ? 'The visitor is moving about right now.' : 'The visitor is keeping still right now.'),
  };
}

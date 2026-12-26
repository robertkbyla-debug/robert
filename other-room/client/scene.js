import * as THREE from 'three';
import { LIVE, drawLive } from './camera.js';
import { createCharacter } from './character.js';
import { WEBCAM, unproject, webcamHeight, isAltered, MAX_ALTERED } from './world.js';

const BACK = WEBCAM.z - WEBCAM.toBackWall;

// The camera picture is projected onto every surface from where the webcam stands, like a slide projector.
// Seen from there, the rebuilt room is exactly the picture. "holes" are the places furniture was taken from:
// on the walls and floor they are painted over with what is beside them.
function surface(slide, home, isShell) {
  const material = new THREE.MeshBasicMaterial();
  const own = { home: { value: home }, depth: { value: 0 }, glow: { value: 1 } };
  material.userData = own;
  material.customProgramCacheKey = () => `room-${isShell}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, slide, own);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform mat4 projector, home; varying vec4 vSlide; varying vec3 vPlace;\nvoid main() {')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vSlide = projector * home * vec4(position, 1.0);
        vPlace = (modelMatrix * vec4(position, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform sampler2D picture; uniform float seen, depth, glow; uniform vec3 tint; uniform vec4 holes[${MAX_ALTERED}];
        varying vec4 vSlide; varying vec3 vPlace;
        vec3 look(vec2 p) { return texture2D(picture, clamp(p, 0.002, 0.998)).rgb; }
        void main() {`)
      .replace('#include <map_fragment>', `
        if (vSlide.w < 1.0) discard;
        vec2 slide = vSlide.xy / vSlide.w * 0.5 + 0.5;
        vec3 paint = look(slide);
        ${isShell ? `for (int i = 0; i < ${MAX_ALTERED}; i++) {
          vec4 h = holes[i];
          if (h.z <= h.x) continue;
          vec2 in2 = smoothstep(h.xy - 0.012, h.xy, slide) * (1.0 - smoothstep(h.zw, h.zw + 0.012, slide));
          float across = clamp((slide.x - h.x) / (h.z - h.x), 0.0, 1.0);
          if (h.x < 0.03) across = 1.0; else if (h.z > 0.97) across = 0.0;
          vec3 left = vec3(0.0), right = vec3(0.0);
          for (int k = 0; k < 5; k++) {
            left += look(vec2(h.x - 0.014 - float(k) * 0.006, slide.y)) / 5.0;
            right += look(vec2(h.z + 0.014 + float(k) * 0.006, slide.y)) / 5.0;
          }
          paint = mix(paint, mix(left, right, smoothstep(0.0, 1.0, across)), in2.x * in2.y);
        }` : ''}
        vec3 n = normalize(cross(dFdx(vPlace), dFdy(vPlace)));
        float shade = 0.7 + 0.3 * abs(n.z) + 0.12 * abs(n.y);
        paint = mix(vec3(0.42, 0.39, 0.35) * shade * (0.55 + 0.6 * smoothstep(-24.0, 20.0, vPlace.z)), paint * mix(1.0, shade, depth), seen);
        diffuseColor.rgb *= paint * tint * glow;`);
  };
  return material;
}

// Every shape fits a 1x1x1 box centred on the origin, so "size" means the same thing for all of them.
const GEOMETRY = {
  box: new THREE.BoxGeometry(1, 1, 1),
  sphere: new THREE.SphereGeometry(0.5, 32, 20),
  cone: new THREE.ConeGeometry(0.5, 1, 32),
  cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 32),
  pyramid: new THREE.ConeGeometry(0.5, 1, 4),
  crystal: new THREE.OctahedronGeometry(0.5),
  ring: new THREE.TorusGeometry(0.4, 0.1, 14, 40),
  arch: new THREE.TorusGeometry(0.4, 0.1, 14, 32, Math.PI).scale(1, 2, 1).translate(0, -0.5, 0),
};

// Floor, back wall, ceiling and side walls, open towards the viewer.
function shellPieces(room) {
  const low = unproject(room, room.left, room.floor, WEBCAM.toBackWall), high = unproject(room, room.right, room.ceiling, WEBCAM.toBackWall);
  const width = high.x - low.x, height = high.y, x = (low.x + high.x) / 2, deep = 56, z = BACK + deep / 2;
  const plane = (w, h) => new THREE.PlaneGeometry(w, h);
  return [
    plane(width, height).translate(x, height / 2, BACK),
    plane(width, deep).rotateX(-Math.PI / 2).translate(x, 0, z),
    plane(width, deep).rotateX(Math.PI / 2).translate(x, height, z),
    plane(deep, height).rotateY(Math.PI / 2).translate(low.x, height / 2, z),
    plane(deep, height).rotateY(-Math.PI / 2).translate(high.x, height / 2, z),
  ];
}

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 300);

  // The live picture, shared by every surface.
  const picture = new THREE.CanvasTexture(LIVE);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.generateMipmaps = false;
  picture.minFilter = THREE.LinearFilter;
  const webcam = new THREE.PerspectiveCamera(WEBCAM.fov, WEBCAM.aspect, 1, 200);
  const slide = {
    projector: { value: new THREE.Matrix4() }, picture: { value: picture }, seen: { value: 0 }, tint: { value: new THREE.Color(1, 1, 1) },
    holes: { value: Array.from({ length: MAX_ALTERED }, () => new THREE.Vector4()) },
  };

  // "now" is what is on screen; it drifts towards "goal", which is what the artist decided.
  const now = { horizon: new THREE.Color('#000000'), light: new THREE.Color('#ffffff'), intensity: 1.5, fog: 0 };
  let goal = null;
  scene.fog = new THREE.FogExp2(0x000000, 0);
  scene.background = now.horizon;
  // These lights are only for the character; the room is lit by its own picture.
  const sun = new THREE.DirectionalLight();
  sun.position.set(-14, 34, 30);
  const ambient = new THREE.HemisphereLight();
  scene.add(sun, ambient);

  const shellMaterial = surface(slide, new THREE.Matrix4(), true);
  let shell = [], shellKey = '', eye = 13;
  const things = new Map();

  const vector = (v) => new THREE.Vector3(v.x, v.y, v.z);
  const spin = (r) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...['x', 'y', 'z'].map((k) => THREE.MathUtils.degToRad(r[k]))));
  const middle = (o) => new THREE.Vector3(o.position.x, o.position.y + o.size.y / 2, o.position.z); // y is the height of the underside

  function showRoom(room) {
    const key = JSON.stringify(room);
    if (key === shellKey) return;
    shellKey = key;
    for (const mesh of shell) { scene.remove(mesh); mesh.geometry.dispose(); }
    shell = shellPieces(room).map((geometry) => new THREE.Mesh(geometry, shellMaterial));
    scene.add(...shell);
    eye = webcamHeight(room);
    webcam.position.set(0, eye, WEBCAM.z);
    webcam.updateMatrixWorld();
    slide.projector.value.multiplyMatrices(webcam.projectionMatrix, webcam.matrixWorldInverse);
    pim.setRoom(room);
  }

  // The part of the picture where a piece of furniture really stands.
  function placeInPicture(home) {
    const hole = new THREE.Vector4(1, 1, 0, 0);
    for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
      const p = new THREE.Vector3(x, y, z).applyMatrix4(home).project(webcam).multiplyScalar(0.5).addScalar(0.5);
      hole.set(Math.min(hole.x, p.x), Math.min(hole.y, p.y), Math.max(hole.z, p.x), Math.max(hole.w, p.y));
    }
    return hole;
  }

  function show(world) {
    const e = world.environment;
    goal = { horizon: new THREE.Color(e.horizon), light: new THREE.Color(e.light), intensity: e.intensity, fog: e.fog };
    showRoom(world.room);
    const alive = new Set(), holes = [];
    let news = null;
    for (const o of world.objects) {
      alive.add(o.id);
      let t = things.get(o.id);
      if (t && t.shape !== o.shape) { drop(o.id); t = null; } // same name, reborn as something else
      if (!t) {
        const mesh = new THREE.Mesh(GEOMETRY[o.shape], surface(slide, new THREE.Matrix4(), false));
        mesh.material.color.set(o.color);
        mesh.scale.copy(vector(o.size));
        if (!o.found) mesh.scale.y = 0.001; // new things rise; furniture is simply there
        mesh.position.copy(o.found ? middle(o) : vector(o.position));
        mesh.quaternion.copy(spin(o.rotation));
        scene.add(mesh);
        t = { shape: o.shape, mesh, base: mesh.position.clone(), size: new THREE.Vector3(), color: new THREE.Color(), phase: Math.random() * 6, spun: 0, facing: mesh.quaternion.clone() };
        things.set(o.id, t);
        if (!o.found) news = middle(o);
      } else if (t.target && t.target.distanceTo(middle(o)) > 0.5) news = middle(o);
      const own = t.mesh.material.userData, altered = !o.found || isAltered(o);
      own.home.value.compose(middle(o.home), spin(o.home.rotation), vector(o.home.size));
      own.depth.value = altered ? 1 : 0;
      own.glow.value = o.glow ? 1.35 : 1;
      if (o.found && altered) holes.push(placeInPicture(own.home.value));
      t.dying = false;
      t.size.copy(vector(o.size));
      t.target = middle(o);
      t.turn = spin(o.rotation);
      t.color.set(o.color);
      t.motion = o.motion;
    }
    slide.holes.value.forEach((hole, i) => (holes[i] ? hole.copy(holes[i]) : hole.set(0, 0, 0, 0)));
    for (const [id, t] of things) if (!alive.has(id)) { t.dying = true; t.size.setScalar(0.001); }
    if (news) pim.notice(news);
  }

  function drop(id) {
    const t = things.get(id);
    scene.remove(t.mesh);
    t.mesh.material.dispose();
    things.delete(id);
  }

  const pim = createCharacter(scene, camera, canvas, things);

  // Fill the whole window with the picture, whatever the window's shape, and hide its very edge.
  function resize() {
    const aspect = innerWidth / innerHeight, half = Math.tan(THREE.MathUtils.degToRad(WEBCAM.fov / 2)) * 0.92;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = aspect;
    camera.fov = THREE.MathUtils.radToDeg(Math.atan(half * Math.min(1, WEBCAM.aspect / aspect))) * 2;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  const up = new THREE.Vector3(0, 1, 0), whirl = new THREE.Quaternion();
  let last = 0, drawn = 0, height = null;
  renderer.setAnimationLoop((ms) => {
    const time = ms / 1000, dt = Math.min(0.1, time - last);
    last = time;
    const ease = 1 - Math.exp(-dt * 1.4);
    if (ms - drawn > 30 && drawLive()) {
      drawn = ms;
      picture.needsUpdate = true;
      slide.seen.value += (1 - slide.seen.value) * 0.12;
    }

    if (goal) {
      for (const k of ['horizon', 'light']) now[k].lerp(goal[k], ease);
      for (const k of ['intensity', 'fog']) now[k] += (goal[k] - now[k]) * ease;
    }
    scene.fog.color.copy(now.horizon);
    scene.fog.density = now.fog * 0.008;
    slide.tint.value.copy(now.light).multiplyScalar(now.intensity / 1.5);
    sun.color.copy(now.light);
    sun.intensity = now.intensity * 1.1;
    ambient.color.copy(now.light);
    ambient.groundColor.copy(now.light).multiplyScalar(0.55);
    ambient.intensity = now.intensity * 1.1;

    for (const [id, t] of things) {
      t.mesh.scale.lerp(t.size, ease);
      t.base.lerp(t.target, ease);
      t.mesh.position.copy(t.base);
      if (t.motion === 'float') t.mesh.position.y += Math.sin(time * 0.7 + t.phase) * 0.5 + 0.5;
      if (t.motion === 'spin') t.spun += dt * 0.4;
      t.facing.slerp(t.turn, ease);
      t.mesh.quaternion.copy(t.facing).multiply(whirl.setFromAxisAngle(up, t.spun));
      t.mesh.material.color.lerp(t.color, ease);
      if (t.dying && t.mesh.scale.length() < 0.05) drop(id);
    }

    // Stay close to the webcam's own viewpoint: near enough to be undistorted, moving enough to show depth.
    height = height === null ? eye : height + (eye - height) * ease;
    camera.position.set(Math.sin(time * 0.21) * 0.7, height + Math.sin(time * 0.16) * 0.2, WEBCAM.z);
    camera.lookAt(0, height, -10);
    pim.update(dt, time);
    renderer.render(scene, camera);
  });

  return { show, pim };
}

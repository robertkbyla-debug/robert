import * as THREE from 'three';
import { PEEK } from './camera.js';
import { WEBCAM, unproject, webcamHeight } from './world.js';

const LINES = 300; // vertical resolution: the picture is drawn small, then stretched with hard pixels
const BACK = WEBCAM.z - WEBCAM.toBackWall;

const DITHER = /* glsl */`
  float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
  float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
  vec3 crush(vec3 c) { return floor(c * 31.0 + bayer4(gl_FragCoord.xy)) / 31.0; }
`;

// Every surface is lit by three.js as usual, with two additions: the late-90s wobble and dithering,
// and the camera picture projected onto it from where the webcam stands, like a slide projector.
function surface({ projector, picture, seen }, home, isShell) {
  const material = new THREE.MeshLambertMaterial({ flatShading: true });
  const own = { home: { value: home }, self: { value: 0.45 } };
  material.userData = own;
  material.customProgramCacheKey = () => `room-${isShell}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { projector, picture, seen }, own);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform mat4 projector, home; varying vec4 vSlide; varying vec3 vHome;\nvoid main() {')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vHome = (home * vec4(position, 1.0)).xyz;
        vSlide = projector * vec4(vHome, 1.0);
        if (gl_Position.w > 0.0) gl_Position.xy = floor(gl_Position.xy / gl_Position.w * 170.0 + 0.5) / 170.0 * gl_Position.w;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform sampler2D picture; uniform float seen, self; varying vec4 vSlide; varying vec3 vHome;\n${DITHER}\nvoid main() {`)
      .replace('#include <map_fragment>', `
        vec2 slide = vSlide.xy / max(vSlide.w, 0.01) * 0.5 + 0.5;
        ${isShell ? `// The room dissolves where the camera cannot see it.
        vec2 past = max(-slide, slide - 1.0);
        if (vSlide.w < 1.0 || max(past.x, past.y) * 5.0 > bayer4(gl_FragCoord.xy)) discard;` : ''}
        vec3 lines = step(vec3(0.06), fract(vHome / 4.0));
        vec3 blank = vec3(0.16) + 0.1 * vec3(lines.x * lines.y * lines.z);
        diffuseColor.rgb *= mix(blank, texture2D(picture, clamp(slide, 0.004, 0.996)).rgb, seen);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * self;')
      .replace('#include <dithering_fragment>', 'gl_FragColor.rgb = crush(gl_FragColor.rgb);');
  };
  return material;
}

// Every shape fits a 1x1x1 box centred on the origin, so "size" means the same thing for all of them.
const GEOMETRY = {
  box: new THREE.BoxGeometry(1, 1, 1, 2, 2, 2),
  sphere: new THREE.IcosahedronGeometry(0.5, 1),
  cone: new THREE.ConeGeometry(0.5, 1, 7),
  cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  pyramid: new THREE.ConeGeometry(0.5, 1, 4),
  crystal: new THREE.OctahedronGeometry(0.5),
  ring: new THREE.TorusGeometry(0.4, 0.1, 5, 10),
  arch: new THREE.TorusGeometry(0.4, 0.1, 5, 9, Math.PI).scale(1, 2, 1).translate(0, -0.5, 0),
};

function makeSky(colors) {
  return new THREE.Mesh(new THREE.SphereGeometry(400, 16, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: colors.sky }, low: { value: colors.horizon } },
    vertexShader: 'varying vec3 dir; void main() { dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top, low; varying vec3 dir; ${DITHER}
      void main() {
        vec3 d = normalize(dir);
        gl_FragColor = vec4(mix(low, top, smoothstep(-0.2, 0.5, d.y)), 1.0);
        #include <colorspace_fragment>
        vec2 cell = floor(vec2(atan(d.z, d.x) * 100.0, d.y * 110.0));
        float star = step(0.994, fract(sin(dot(cell, vec2(12.99, 78.23))) * 43758.5));
        gl_FragColor.rgb = crush(gl_FragColor.rgb + star * 0.5);
      }`,
  }));
}

// Floor, back wall, ceiling and side walls, open towards the viewer.
function shellPieces(room) {
  const low = unproject(room, room.left, room.floor, WEBCAM.toBackWall), high = unproject(room, room.right, room.ceiling, WEBCAM.toBackWall);
  const width = high.x - low.x, height = high.y, x = (low.x + high.x) / 2, deep = 50, z = BACK + deep / 2;
  const plane = (w, h) => new THREE.PlaneGeometry(w, h, 12, 12);
  return [
    plane(width, height).translate(x, height / 2, BACK),
    plane(width, deep).rotateX(-Math.PI / 2).translate(x, 0, z),
    plane(width, deep).rotateX(Math.PI / 2).translate(x, height, z),
    plane(deep, height).rotateY(Math.PI / 2).translate(low.x, height / 2, z),
    plane(deep, height).rotateY(-Math.PI / 2).translate(high.x, height / 2, z),
  ];
}

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 900);

  // The live picture, shared by every surface.
  const eased = new Float32Array(PEEK.width * PEEK.height * 4); // drifts towards the latest frame, so movement smears
  let frame = null;
  const picture = new THREE.DataTexture(new Uint8Array(eased.length).fill(255), PEEK.width, PEEK.height);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.needsUpdate = true;
  const webcam = new THREE.PerspectiveCamera(WEBCAM.fov, WEBCAM.aspect, 1, 200);
  const slide = { projector: { value: new THREE.Matrix4() }, picture: { value: picture }, seen: { value: 0 } };

  // "now" is what is on screen; it drifts towards "goal", which is what the artist decided.
  const now = { sky: new THREE.Color('#000000'), horizon: new THREE.Color('#000000'), light: new THREE.Color('#000000'), intensity: 0, fog: 1 };
  let goal = null;
  scene.fog = new THREE.FogExp2(0x000000, 0.01);
  const sun = new THREE.DirectionalLight();
  sun.position.set(-14, 30, 34);
  const ambient = new THREE.HemisphereLight();
  scene.add(sun, ambient, makeSky(now));

  const shellMaterial = surface(slide, new THREE.Matrix4(), true);
  shellMaterial.userData.self.value = 0.5;
  let shell = [], shellKey = '', eye = 13;
  const things = new Map();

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
  }

  const vector = (v) => new THREE.Vector3(v.x, v.y, v.z);
  const spin = (r) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...['x', 'y', 'z'].map((k) => THREE.MathUtils.degToRad(r[k]))));
  const middle = (o) => new THREE.Vector3(o.position.x, o.position.y + o.size.y / 2, o.position.z); // y is the height of the underside

  function show(world) {
    const e = world.environment;
    goal = { sky: new THREE.Color(e.sky), horizon: new THREE.Color(e.horizon), light: new THREE.Color(e.light), intensity: e.intensity, fog: e.fog };
    showRoom(world.room);
    const alive = new Set();
    for (const o of world.objects) {
      alive.add(o.id);
      let t = things.get(o.id);
      if (t && t.shape !== o.shape) { drop(o.id); t = null; } // same name, reborn as something else
      if (!t) {
        const mesh = new THREE.Mesh(GEOMETRY[o.shape], surface(slide, new THREE.Matrix4(), false));
        mesh.material.color.set(o.color);
        mesh.scale.set(o.size.x, 0.001, o.size.z); // things rise out of the floor
        mesh.position.set(o.position.x, o.position.y, o.position.z);
        mesh.quaternion.copy(spin(o.rotation));
        scene.add(mesh);
        t = { shape: o.shape, mesh, base: mesh.position.clone(), size: new THREE.Vector3(), color: new THREE.Color(), phase: Math.random() * 6, spun: 0, facing: mesh.quaternion.clone() };
        things.set(o.id, t);
      }
      t.mesh.material.userData.home.value.compose(middle(o.home), spin(o.home.rotation), vector(o.home.size));
      t.dying = false;
      t.size.copy(vector(o.size));
      t.target = middle(o);
      t.turn = spin(o.rotation);
      t.color.set(o.color);
      t.mesh.material.userData.self.value = o.glow ? 1.1 : 0.5;
      t.motion = o.motion;
    }
    for (const [id, t] of things) if (!alive.has(id)) { t.dying = true; t.size.setScalar(0.001); }
  }

  function drop(id) {
    const t = things.get(id);
    scene.remove(t.mesh);
    t.mesh.material.dispose();
    things.delete(id);
  }

  // Called several times a second with the live camera frame.
  function follow(next) { frame = next ?? frame; }

  function develop(dt) {
    if (!frame) return;
    const { width, height } = PEEK, ease = 1 - Math.exp(-dt * 5), out = picture.image.data;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4, to = ((height - 1 - y) * width + x) * 4; // textures start at the bottom
      for (let k = 0; k < 3; k++) out[to + k] = eased[to + k] += (frame[from + k] - eased[to + k]) * ease;
      out[to + 3] = 255;
    }
    picture.needsUpdate = true;
    slide.seen.value += (1 - slide.seen.value) * (1 - Math.exp(-dt * 0.8));
  }

  function resize() {
    const aspect = innerWidth / innerHeight;
    renderer.setSize(Math.round(LINES * aspect), LINES, false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  const up = new THREE.Vector3(0, 1, 0), whirl = new THREE.Quaternion();
  let last = 0, height = eye;
  renderer.setAnimationLoop((ms) => {
    const time = ms / 1000, dt = Math.min(0.1, time - last);
    last = time;
    const ease = 1 - Math.exp(-dt * 0.9);
    develop(dt);

    if (goal) {
      for (const k of ['sky', 'horizon', 'light']) now[k].lerp(goal[k], ease);
      for (const k of ['intensity', 'fog']) now[k] += (goal[k] - now[k]) * ease;
    }
    scene.fog.color.copy(now.horizon);
    scene.fog.density = now.fog * 0.02;
    sun.color.copy(now.light);
    sun.intensity = now.intensity * 0.9;
    ambient.color.copy(now.light);
    ambient.groundColor.copy(now.light).multiplyScalar(0.6);
    ambient.intensity = now.intensity * 0.7;

    for (const [id, t] of things) {
      t.mesh.scale.lerp(t.size, ease);
      t.base.lerp(t.target, ease);
      t.mesh.position.copy(t.base);
      if (t.motion === 'float') t.mesh.position.y += Math.sin(time * 0.7 + t.phase) * 0.6 + 0.6;
      if (t.motion === 'spin') t.spun += dt * 0.4;
      t.facing.slerp(t.turn, ease);
      t.mesh.quaternion.copy(t.facing).multiply(whirl.setFromAxisAngle(up, t.spun));
      t.mesh.material.color.lerp(t.color, ease);
      if (t.dying && t.mesh.scale.length() < 0.05) drop(id);
    }

    // Sway around the room, passing through the webcam's own viewpoint, where the illusion is perfect.
    height += (eye - height) * ease;
    const angle = Math.sin(time * 0.13) * 0.5, distance = 45 + Math.sin(time * 0.09) * 5;
    camera.position.set(Math.sin(angle) * distance, height + 2 + Math.sin(time * 0.11) * 4, Math.cos(angle) * distance - 10);
    camera.lookAt(0, height * 0.92, -10);
    renderer.render(scene, camera);
  });

  return { show, follow };
}

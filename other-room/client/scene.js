import * as THREE from 'three';

const LINES = 300; // vertical resolution: the picture is drawn tiny, then stretched with hard pixels

// Late-90s console look for any built-in material: wobbling vertices and dithered 15-bit colour.
const DITHER = /* glsl */`
  float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
  float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
  vec3 crush(vec3 c) { return floor(c * 31.0 + bayer4(gl_FragCoord.xy)) / 31.0; }
`;
function retro(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      if (gl_Position.w > 0.0) gl_Position.xy = floor(gl_Position.xy / gl_Position.w * 170.0 + 0.5) / 170.0 * gl_Position.w;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${DITHER}\nvoid main() {`)
      .replace('#include <dithering_fragment>', 'gl_FragColor.rgb = crush(gl_FragColor.rgb);');
  };
  return material;
}

function grimeTexture() {
  const n = 32, data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = i % n, y = Math.floor(i / n);
    const seam = x % 16 === 0 || y % 8 === 0 ? -45 : 0;
    data.fill(Math.min(255, 205 + Math.random() * 50 + seam), i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, n, n);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

// Every shape fits a 1x1x1 box centred on the origin, so "size" means the same thing for all of them.
const GEOMETRY = {
  box: new THREE.BoxGeometry(1, 1, 1),
  sphere: new THREE.IcosahedronGeometry(0.5, 1),
  cone: new THREE.ConeGeometry(0.5, 1, 7),
  cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  pyramid: new THREE.ConeGeometry(0.5, 1, 4),
  crystal: new THREE.OctahedronGeometry(0.5),
  ring: new THREE.TorusGeometry(0.4, 0.1, 5, 10),
  arch: new THREE.TorusGeometry(0.4, 0.1, 5, 9, Math.PI).scale(1, 2, 1).translate(0, -0.5, 0),
};

function makeGround(texture) {
  const geometry = new THREE.PlaneGeometry(320, 320, 44, 44).rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), away = Math.max(0, Math.hypot(x, z) - 46);
    const bumps = Math.sin(x * 0.09) * Math.cos(z * 0.11) + Math.sin(x * 0.23 + z * 0.17) * 0.6;
    p.setY(i, away * (0.16 + 0.17 * bumps) + (away ? 0 : bumps * 0.12 - 0.15));
  }
  const map = texture.clone();
  map.repeat.set(60, 60);
  map.needsUpdate = true;
  return new THREE.Mesh(geometry, retro(new THREE.MeshLambertMaterial({ map, flatShading: true })));
}

function makeSky(colors) {
  return new THREE.Mesh(new THREE.SphereGeometry(400, 16, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: colors.sky }, low: { value: colors.horizon } },
    vertexShader: 'varying vec3 dir; void main() { dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top, low; varying vec3 dir; ${DITHER}
      void main() {
        vec3 d = normalize(dir);
        gl_FragColor = vec4(mix(low, top, smoothstep(0.02, 0.6, d.y)), 1.0);
        #include <colorspace_fragment>
        vec2 cell = floor(vec2(atan(d.z, d.x) * 100.0, d.y * 110.0));
        float star = step(0.994, fract(sin(dot(cell, vec2(12.99, 78.23))) * 43758.5));
        gl_FragColor.rgb = crush(gl_FragColor.rgb + star * smoothstep(0.2, 0.6, d.y) * 0.6);
      }`,
  }));
}

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 900);
  const texture = grimeTexture();

  // "now" is what is on screen; it drifts towards "goal", which is what the artist decided.
  const now = { sky: new THREE.Color('#000000'), horizon: new THREE.Color('#000000'), ground: new THREE.Color('#000000'), light: new THREE.Color('#000000'), intensity: 0, fog: 1 };
  let goal = null;
  scene.fog = new THREE.FogExp2(0x000000, 0.03);
  const sun = new THREE.DirectionalLight();
  sun.position.set(-30, 32, 18);
  const ambient = new THREE.HemisphereLight();
  const ground = makeGround(texture);
  const sky = makeSky(now);
  scene.add(sun, ambient, ground, sky);

  const things = new Map();

  function show(world) {
    const e = world.environment;
    goal = { sky: new THREE.Color(e.sky), horizon: new THREE.Color(e.horizon), ground: new THREE.Color(e.ground), light: new THREE.Color(e.light), intensity: e.intensity, fog: e.fog };
    const alive = new Set();
    for (const o of world.objects) {
      alive.add(o.id);
      let t = things.get(o.id);
      if (t && t.shape !== o.shape) { drop(o.id); t = null; } // same name, reborn as something else
      if (!t) {
        const material = retro(new THREE.MeshLambertMaterial({ map: texture, color: o.color, flatShading: true }));
        const mesh = new THREE.Mesh(GEOMETRY[o.shape], material);
        mesh.scale.setScalar(0.001);
        mesh.position.set(o.position.x, o.position.y, o.position.z);
        mesh.rotation.set(...['x', 'y', 'z'].map((k) => THREE.MathUtils.degToRad(o.rotation[k])));
        scene.add(mesh);
        t = { shape: o.shape, mesh, base: mesh.position.clone(), size: new THREE.Vector3(), color: new THREE.Color(), phase: Math.random() * 6 };
        things.set(o.id, t);
      }
      t.dying = false;
      t.size.set(o.size.x, o.size.y, o.size.z);
      t.target = new THREE.Vector3(o.position.x, o.position.y + o.size.y / 2, o.position.z); // y is the height of the underside
      t.color.set(o.color);
      t.glow = o.glow;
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

  function resize() {
    const aspect = innerWidth / innerHeight;
    renderer.setSize(Math.round(LINES * aspect), LINES, false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  let last = 0;
  renderer.setAnimationLoop((ms) => {
    const time = ms / 1000, dt = Math.min(0.1, time - last);
    last = time;
    const ease = 1 - Math.exp(-dt * 0.9);

    if (goal) {
      for (const k of ['sky', 'horizon', 'ground', 'light']) now[k].lerp(goal[k], ease);
      for (const k of ['intensity', 'fog']) now[k] += (goal[k] - now[k]) * ease;
    }
    scene.fog.color.copy(now.horizon);
    scene.fog.density = 0.004 + now.fog * 0.026;
    sun.color.copy(now.light);
    sun.intensity = now.intensity * 1.6;
    ambient.color.copy(now.sky).lerp(now.light, 0.35);
    ambient.groundColor.copy(now.ground);
    ambient.intensity = 0.5 + now.intensity * 0.6;
    ground.material.color.copy(now.ground);

    for (const [id, t] of things) {
      t.mesh.scale.lerp(t.size, ease);
      t.base.lerp(t.target, ease);
      t.mesh.position.copy(t.base);
      if (t.motion === 'float') t.mesh.position.y += Math.sin(time * 0.7 + t.phase) * 0.5 + 0.5;
      if (t.motion === 'spin') t.mesh.rotation.y += dt * 0.4;
      t.mesh.material.color.lerp(t.color, ease);
      t.mesh.material.emissive.copy(t.mesh.material.color).multiplyScalar(t.glow ? 0.65 : 0);
      if (t.dying && t.mesh.scale.length() < 0.05) drop(id);
    }

    const angle = time * 0.035;
    const distance = 36 + Math.sin(time * 0.05) * 3;
    camera.position.set(Math.cos(angle) * distance, 7 + Math.sin(time * 0.08) * 3.5, Math.sin(angle) * distance);
    camera.lookAt(0, 6, 0);
    renderer.render(scene, camera);
  });

  return { show, count: () => things.size };
}

// Rickshaw Rush: game loop, rules, HUD, camera and loading.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { nearest, groundY, at, MAIN_COUNT } from './track.js';
import { buildWorld, emitDust, updateDust, RACING_NAMES, CHECK_COUNT } from './world.js';
import { Vehicle } from './vehicle.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { makeDriver, PEOPLE_FILES, DRIVER_FILE } from './people.js';

const NATURE = [
  'tree_default', 'tree_oak', 'tree_pineRoundA', 'tree_pineTallA', 'tree_fat', 'tree_pineSmallA',
  'plant_bushLarge', 'rock_largeA', 'rock_tallA', 'grass_leafsLarge',
];
const ROUND_TIME = 120;
const DELIVERY_BONUS_TIME = 35;
const CHECK_BONUS_TIME = 10;
const CHECK_RADIUS = 22;
const STOP_RADIUS = 16;
const PAD_RADIUS = 4.5;
const MODEL_YAW = 0; // rotation so the rickshaw faces the direction of travel
const SKY_R = 880; // sky dome radius, kept inside the camera far plane
const FOG_NEAR = 160;
const FOG_FAR = 540;

const $ = (id) => document.getElementById(id);
const ui = {
  loader: $('loader'), bar: $('bar'), loadText: $('load-text'),
  title: $('title'), over: $('over'), pause: $('pause'),
  hud: $('hud'), time: $('hud-time'), score: $('hud-score'), best: $('hud-best'), deliv: $('hud-deliv'),
  boost: $('boost-fill'), msg: $('msg'), arrow: $('arrow'), dist: $('arrow-dist'), target: $('target-label'),
  overScore: $('over-score'), overBest: $('over-best'), overDeliv: $('over-deliv'), overNote: $('over-note'),
  speed: $('speedlines'), touch: $('touch'), canvasWrap: $('scene'), mute: $('mute-btn'),
  minimap: $('minimap'),
};
const mmCtx = ui.minimap.getContext('2d');

const sound = new Sound();
const input = new Input();
let state = 'loading'; // loading | title | play | paused | over
let msgTimer = 0;

// ---- Renderer ----
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
const PR = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(PR);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
ui.canvasWrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xe9c896, FOG_NEAR, FOG_FAR);
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 960);

const composer = new EffectComposer(renderer);
composer.setPixelRatio(PR);
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2), 0.22, 0.4, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ---- Loading ----
let loaded = 0;
const TOTAL = 1 + 1 + NATURE.length + RACING_NAMES.length + PEOPLE_FILES.length + 9; // hdr, rickshaw, nature, racing, texture maps
const manager = new THREE.LoadingManager();
function bumpProgress(label) {
  loaded++;
  const p = Math.min(1, loaded / TOTAL);
  ui.bar.style.width = (p * 100).toFixed(0) + '%';
  if (label) ui.loadText.textContent = label;
}
const texLoader = new THREE.TextureLoader(manager);
function loadTex(url, srgb) {
  return new Promise((res, rej) =>
    texLoader.load(url, (t) => {
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      bumpProgress();
      res(t);
    }, undefined, rej)
  );
}
const gltfLoader = new GLTFLoader(manager);
function loadGLB(url) {
  return new Promise((res, rej) =>
    gltfLoader.load(url, (g) => {
      bumpProgress();
      res(g);
    }, undefined, rej)
  );
}
const pmrem = new THREE.PMREMGenerator(renderer);

function loadHDR(url) {
  return new Promise((res, rej) =>
    new RGBELoader().load(url, (t) => {
      t.mapping = THREE.EquirectangularReflectionMapping;
      bumpProgress();
      res(t);
    }, undefined, rej)
  );
}

async function loadAll() {
  ui.loadText.textContent = 'Sadak bana rahe hain...';
  const [hdr, rickshaw, grassMap, grassNormal, grassRough, asphMap, asphNormal, asphRough, mudMap, mudNormal, mudRough] = await Promise.all([
    loadHDR('assets/hdri/sky.hdr'),
    loadGLB('assets/models/rickshaw.glb'),
    loadTex('assets/textures/grass/color.jpg', true),
    loadTex('assets/textures/grass/normal.jpg', false),
    loadTex('assets/textures/grass/roughness.jpg', false),
    loadTex('assets/textures/asphalt/color.jpg', true),
    loadTex('assets/textures/asphalt/normal.jpg', false),
    loadTex('assets/textures/asphalt/roughness.jpg', false),
    loadTex('assets/textures/mud/color.jpg', true),
    loadTex('assets/textures/mud/normal.jpg', false),
    loadTex('assets/textures/mud/roughness.jpg', false),
  ]);
  const natureGLBs = {};
  for (const name of NATURE) {
    natureGLBs[name] = await loadGLB('assets/models/nature/' + name + '.glb');
  }
  const racingGLTFs = {};
  for (const name of RACING_NAMES) {
    racingGLTFs[name] = await loadGLB('assets/models/racing/' + name + '.gltf');
  }
  const people = {};
  for (const name of PEOPLE_FILES) {
    people[name] = await loadGLB('assets/models/characters/' + name + '.glb');
  }
  return {
    hdr,
    rickshaw,
    people,
    tex: {
      grass: { map: grassMap, normal: grassNormal, rough: grassRough },
      asphalt: { map: asphMap, normal: asphNormal, rough: asphRough },
      mud: { map: mudMap, normal: mudNormal, rough: mudRough },
    },
    models: { nature: natureGLBs, racing: racingGLTFs },
  };
}

let world = null;
let skyDome = null;
let driver = null;
const vehicle = new Vehicle();
const carRoot = new THREE.Group();
const carModel = new THREE.Group();
carRoot.add(carModel);
const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.4, 2.2) });
const headGeo = new THREE.SphereGeometry(0.16, 12, 8);

function setupWorld(assets) {
  // Sky + image based light
  const env = pmrem.fromEquirectangular(assets.hdr).texture;
  scene.environment = env;
  // Sky dome: warm horizon fading to dusk blue (the HDR stays for reflections and light)
  skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(SKY_R, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color(0x3c5878) }, horizon: { value: new THREE.Color(0xe9c896) } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 horizon; varying vec3 vDir; void main(){ float h = clamp(vDir.y * 2.2, 0.0, 1.0); gl_FragColor = vec4(mix(horizon, top, pow(h, 0.55)), 1.0); }',
    })
  );
  skyDome.frustumCulled = false;
  scene.add(skyDome);
  scene.environmentIntensity = 0.7;

  // Sun with soft shadows
  const hemi = new THREE.HemisphereLight(0xffe2b8, 0x5a4a32, 0.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd7a3, 2.2);
  sun.castShadow = true;
  const mapSize = window.innerWidth < 800 ? 1024 : 2048;
  sun.shadow.mapSize.set(mapSize, mapSize);
  const sc = sun.shadow.camera;
  sc.left = -70;
  sc.right = 70;
  sc.top = 70;
  sc.bottom = -70;
  sc.near = 1;
  sc.far = 400;
  sun.shadow.bias = -0.0012;
  sun.shadow.normalBias = 0.08;
  scene.add(sun);
  scene.add(sun.target);
  window.__sun = sun;

  // Rickshaw model, scaled to ~2.8 m long and standing on the ground
  const model = assets.rickshaw.scene;
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const longest = Math.max(size.x, size.z);
  const k = 2.8 / longest;
  model.scale.setScalar(k);
  model.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(model);
  const c = b2.getCenter(new THREE.Vector3());
  model.position.x -= c.x;
  model.position.z -= c.z;
  model.position.y -= b2.min.y;
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  carModel.add(model);
  carModel.rotation.y = MODEL_YAW;
  // The driver sits in the rickshaw (seat position tuned by eye)
  driver = makeDriver(assets.people[DRIVER_FILE], carModel);
  driver.inst.position.set(0, 0.55, -0.2);
  // Headlights (glow at dusk)
  for (const sx of [-0.55, 0.55]) {
    const h = new THREE.Mesh(headGeo, headMat);
    h.position.set(sx, 0.9, 1.5);
    carModel.add(h);
  }
  window.__carSize = { x: size.x * k, y: size.y * k, z: size.z * k };
  scene.add(carRoot);

  world = buildWorld(scene, assets);
  window.__world = world;
}

// ---- Game state ----
const game = {
  time: ROUND_TIME,
  score: 0,
  deliveries: 0,
  carrying: false,
  cursor: 0,
  boost: 40,
  prevI: 0,
  coinsGot: 0,
  checksGot: 0,
  dustT: 0,
  elapsed: 0,
};
let best = Number(localStorage.getItem('rr-best') || 0);

function toast(text, secs = 2.2) {
  ui.msg.textContent = text;
  ui.msg.classList.add('show');
  msgTimer = secs;
}

function startGame() {
  sound.unlock();
  world.resetCoins();
  world.resetFlags();
  const start = at(0);
  vehicle.reset(start.x, start.z, start.heading);
  game.time = ROUND_TIME;
  game.score = 0;
  game.deliveries = 0;
  game.carrying = false;
  game.cursor = 0;
  game.boost = 40;
  game.coinsGot = 0;
  game.checksGot = 0;
  game.elapsed = 0;
  game.prevI = start.i;
  state = 'play';
  snapCamera();
  ui.title.classList.add('hidden');
  ui.over.classList.add('hidden');
  ui.pause.classList.add('hidden');
  ui.hud.classList.remove('hidden');
  if (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 820) ui.touch.classList.remove('hidden');
  toast('Pehla parcel uthao, neeli roshni wale point par jao', 3.5);
}

function gameOver() {
  state = 'over';
  const newBest = game.score > best;
  if (newBest) {
    best = game.score;
    localStorage.setItem('rr-best', String(best));
  }
  ui.overScore.textContent = Math.floor(game.score);
  ui.overBest.textContent = Math.floor(best);
  ui.overDeliv.textContent = game.deliveries;
  ui.overNote.textContent = newBest ? 'Naya best score!' : 'Dobara try karo, rasta yaad ho jayega.';
  ui.over.classList.remove('hidden');
  ui.touch.classList.add('hidden');
  ui.hud.classList.add('hidden');
}

function togglePause() {
  if (state === 'play') {
    state = 'paused';
    ui.pause.classList.remove('hidden');
  } else if (state === 'paused') {
    state = 'play';
    ui.pause.classList.add('hidden');
  }
}

input.onAction = (a) => {
  if (a === 'restart' && (state === 'play' || state === 'paused' || state === 'over')) startGame();
  if (a === 'mute') {
    const m = sound.toggleMute();
    ui.mute.textContent = m ? 'Sound off' : 'Sound on';
  }
  if (a === 'pause') togglePause();
  if (a === 'enter') {
    if (state === 'title' || state === 'over') startGame();
    else if (state === 'paused') togglePause();
  }
};
window.addEventListener('pointerdown', () => sound.unlock(), { once: false });

$('start-btn').addEventListener('click', () => startGame());
$('again-btn').addEventListener('click', () => startGame());
$('restart-btn').addEventListener('click', () => startGame());
$('resume-btn').addEventListener('click', () => togglePause());
ui.mute.addEventListener('click', () => {
  const m = sound.toggleMute();
  ui.mute.textContent = m ? 'Sound off' : 'Sound on';
});
ui.mute.textContent = sound.muted ? 'Sound off' : 'Sound on';

// ---- Per-frame game logic ----
const tmpPos = new THREE.Vector3();
function playStep(dt) {
  const info = nearest(vehicle.x, vehicle.z);
  const onRoad = info.i >= 0 && info.d < 4.2;
  const boostOk = game.boost > 0;
  const boosting = vehicle.update(dt, input, onRoad, boostOk);
  if (boosting) game.boost = Math.max(0, game.boost - 24 * dt);

  game.time -= dt;
  game.elapsed += dt;
  if (game.time <= 0) {
    game.time = 0;
    gameOver();
    return boosting;
  }

  // Coins
  for (const c of world.coins) {
    if (c.taken) continue;
    const dx = c.x - vehicle.x;
    const dz = c.z - vehicle.z;
    if (dx * dx + dz * dz < 2.8 * 2.8) {
      c.taken = true;
      game.score += 10;
      game.coinsGot++;
      game.boost = Math.min(100, game.boost + 3);
      sound.coin();
    }
  }
  // Boost pads on the main loop
  for (const p of world.pads) {
    p.cool = Math.max(0, p.cool - dt);
    if (p.cool > 0) continue;
    const dx = p.x - vehicle.x;
    const dz = p.z - vehicle.z;
    if (dx * dx + dz * dz < PAD_RADIUS * PAD_RADIUS) {
      p.cool = 2.5;
      game.boost = Math.min(100, game.boost + 35);
      toast('Boost pad! Meter bhar gaya', 1.2);
      sound.blip(300, 900, 0.3, 0.12);
    }
  }
  // Timed checkpoints across the main loop, in any direction
  for (const c of world.checks) {
    if (c.passed) continue;
    const dx = c.x - vehicle.x;
    const dz = c.z - vehicle.z;
    if (dx * dx + dz * dz < CHECK_RADIUS * CHECK_RADIUS) {
      c.passed = true;
      game.checksGot++;
      game.time += CHECK_BONUS_TIME;
      game.score += 25;
      toast('Checkpoint! +' + CHECK_BONUS_TIME + ' second', 1.8);
      sound.checkpoint();
    }
  }
  // Pickup and drop-off at the marked disc
  const stop = world.stops[game.cursor];
  const sd = Math.hypot(stop.cx - vehicle.x, stop.cz - vehicle.z);
  if (sd < STOP_RADIUS) {
    if (stop.type === 'pickup' && !game.carrying) {
      game.carrying = true;
      game.cursor = (game.cursor + 1) % world.stops.length;
      toast('Parcel mil gaya! Ab narangi roshni wale drop point par jao', 3);
      sound.blip(520, 780, 0.2, 0.16);
    } else if (stop.type === 'drop' && game.carrying) {
      game.carrying = false;
      game.deliveries++;
      game.score += 150;
      game.time += DELIVERY_BONUS_TIME;
      game.cursor = (game.cursor + 1) % world.stops.length;
      toast('Delivery ho gayi! +' + DELIVERY_BONUS_TIME + ' second', 2.6);
      sound.deliver();
    }
  }
  game.score += vehicle.speed * dt * 0.02;

  // Dust from the back wheels on dirt or road when moving fast enough
  game.dustT -= dt;
  if (vehicle.speed > 5 && game.dustT <= 0) {
    game.dustT = 0.05;
    const rx = Math.cos(vehicle.heading);
    const rz = -Math.sin(vehicle.heading);
    const bx = vehicle.x - Math.sin(vehicle.heading) * 1.2;
    const bz = vehicle.z - Math.cos(vehicle.heading) * 1.2;
    const gy = groundY(bx, bz);
    emitDust(world, bx + rx * 0.7, gy, bz + rz * 0.7, vehicle.speed);
    emitDust(world, bx - rx * 0.7, gy, bz - rz * 0.7, vehicle.speed);
  }
  return boosting;
}

function updateHUD(dt, boosting) {
  ui.time.textContent = Math.ceil(game.time);
  ui.time.classList.toggle('low', game.time < 15);
  ui.score.textContent = Math.floor(game.score);
  ui.best.textContent = Math.floor(best);
  ui.deliv.textContent = game.deliveries;
  ui.boost.style.width = game.boost.toFixed(1) + '%';
  ui.boost.classList.toggle('active', boosting);
  const tgt = world.stops[game.cursor];
  const dx = tgt.cx - vehicle.x;
  const dz = tgt.cz - vehicle.z;
  const bearing = (Math.atan2(dx, dz) - vehicle.heading) * (180 / Math.PI);
  ui.arrow.style.transform = 'rotate(' + bearing.toFixed(1) + 'deg)';
  const dist = Math.hypot(dx, dz);
  ui.dist.textContent = dist > 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m';
  ui.target.textContent = game.carrying ? 'Drop point' : 'Pickup point';
  world.drawMinimap(mmCtx, vehicle.x, vehicle.z, vehicle.heading, tgt.cx, tgt.cz, now / 1000);
  if (msgTimer > 0) {
    msgTimer -= dt;
    if (msgTimer <= 0) ui.msg.classList.remove('show');
  }
  const sp = Math.min(1, Math.max(0, (vehicle.speed - 16) / 18));
  ui.speed.style.opacity = (sp * (boosting ? 1 : 0.45)).toFixed(2);
}

// The sun's shadow box follows the car. Its centre is snapped to whole shadow-map texels
// in light space, so the shadows do not shimmer or slide as the car moves.
const SUN_OFFSET = new THREE.Vector3(-60, 90, 40); // sun position relative to the car
const _lightDir = new THREE.Vector3();
const _lightRight = new THREE.Vector3();
const _lightUp = new THREE.Vector3();
const _sunTarget = new THREE.Vector3();
const WORLD_UP = new THREE.Vector3(0, 1, 0);
function placeSun(sun, x, y, z) {
  const sc = sun.shadow.camera;
  const texel = (sc.right - sc.left) / sun.shadow.mapSize.x;
  _lightDir.copy(SUN_OFFSET).negate().normalize();
  _lightRight.crossVectors(_lightDir, WORLD_UP).normalize();
  _lightUp.crossVectors(_lightRight, _lightDir).normalize();
  _sunTarget.set(x, y, z);
  const r = _sunTarget.dot(_lightRight);
  const u = _sunTarget.dot(_lightUp);
  _sunTarget.addScaledVector(_lightRight, Math.round(r / texel) * texel - r);
  _sunTarget.addScaledVector(_lightUp, Math.round(u / texel) * texel - u);
  sun.target.position.copy(_sunTarget);
  sun.position.copy(_sunTarget).add(SUN_OFFSET);
  sun.target.updateMatrixWorld();
}

const camPos = new THREE.Vector3(0, 10, 0);
const camLook = new THREE.Vector3();
let fovNow = 62;
function snapCamera() {
  const h = vehicle.heading;
  camPos.set(vehicle.x - Math.sin(h) * 7.2, vehicle.y + 3.1, vehicle.z - Math.cos(h) * 7.2);
  camera.position.copy(camPos);
  camera.lookAt(vehicle.x + Math.sin(h) * 6, vehicle.y + 1.2, vehicle.z + Math.cos(h) * 6);
}
function updateCamera(dt, boosting, turntableT) {
  if (state === 'title' || state === 'over' || state === 'loading') {
    // Turntable view of the rickshaw
    const a = turntableT * 0.12;
    const dist = 7.5;
    const tx = vehicle.x + Math.sin(a) * dist;
    const tz = vehicle.z + Math.cos(a) * dist;
    camera.position.set(tx, vehicle.y + 2.6, tz);
    camera.lookAt(vehicle.x, vehicle.y + 1.0, vehicle.z);
    return;
  }
  const h = vehicle.heading;
  const fx = Math.sin(h);
  const fz = Math.cos(h);
  const sp = Math.min(vehicle.speed, 34);
  const back = 7.2 + sp * 0.06;
  const want = tmpPos.set(vehicle.x - fx * back, vehicle.y + 3.1 + sp * 0.02, vehicle.z - fz * back);
  camPos.lerp(want, 1 - Math.exp(-7 * dt));
  camera.position.copy(camPos);
  camLook.set(vehicle.x + fx * 6, vehicle.y + 1.2, vehicle.z + fz * 6);
  camera.lookAt(camLook);
  const targetFov = 62 + (boosting ? 13 : 0) + sp * 0.1;
  fovNow += (targetFov - fovNow) * (1 - Math.exp(-4 * dt));
  camera.fov = fovNow;
  camera.updateProjectionMatrix();
}

// ---- Main loop ----
let last = performance.now();
let t = 0;
let now = 0;
let frameCount = 0;
let fpsStart = performance.now();
window.__fps = 0;

function frame(stamp) {
  now = stamp;
  const dt = Math.min(0.033, (stamp - last) / 1000);
  last = stamp;
  t += dt;
  let boosting = false;
  if (state === 'play') {
    boosting = playStep(dt);
    if (state === 'play') updateHUD(dt, boosting);
  } else if (state === 'title') {
    vehicle.heading += dt * 0.35;
  }
  if (state !== 'loading') {
    const g = groundY(vehicle.x, vehicle.z);
    vehicle.y = g + 0.02;
    carRoot.position.set(vehicle.x, vehicle.y, vehicle.z);
    carRoot.rotation.y = vehicle.heading;
    const sp = Math.min(1, vehicle.speed / 14);
    carModel.position.y = Math.sin(t * 16) * 0.012 * sp;
    carModel.rotation.z = -vehicle.steerAmt * 0.05 * sp;
    carModel.rotation.x = (boosting ? -0.03 : 0) * sp;
    const sun = window.__sun;
    if (sun) placeSun(sun, vehicle.x, vehicle.y, vehicle.z);
    if (driver) driver.mixer.update(dt);
    world.update(t, dt, vehicle.x, vehicle.z);
    updateDust(world, dt);
    sound.setEngine(vehicle.speed / 34, input.gas ? 1 : 0);
  }
  updateCamera(dt, boosting, t);
  if (skyDome) skyDome.position.copy(camera.position);
  composer.render();

  frameCount++;
  const wall = stamp - fpsStart;
  if (wall >= 1000) {
    window.__fps = Math.round((frameCount * 1000) / wall);
    frameCount = 0;
    fpsStart = stamp;
  }
  requestAnimationFrame(frame);
}

function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloom.setSize(Math.round(w / 2), Math.round(h / 2));
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);

// ---- Boot ----
loadAll()
  .then((assets) => {
    setupWorld(assets);
    // Start the car on the first road sample, facing along the road
    const s = at(0);
    vehicle.reset(s.x, s.z, s.heading);
    vehicle.y = groundY(s.x, s.z);
    state = 'title';
    ui.loader.classList.add('hidden');
    ui.title.classList.remove('hidden');
    requestAnimationFrame((n) => {
      last = n;
      frame(n);
    });
    window.__rr = {
      startGame, input, vehicle, game, get state() { return state; }, world, toast, gl: renderer.info,
      setPaused: togglePause, checks: CHECK_COUNT, mainCount: MAIN_COUNT,
      camera, carRoot, driver,
    };
  })
  .catch((err) => {
    ui.loadText.textContent = 'Game load nahi hua. Page refresh karke dekho.';
    console.error('load failed', err && err.message);
  });

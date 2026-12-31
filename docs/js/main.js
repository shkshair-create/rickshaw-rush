// Rickshaw Rush: game loop, rules, HUD, camera and loading.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { nearest, groundY, at, regionAt, MAIN_COUNT, ROAD_HALF } from './track.js';
import { buildWorld, emitDust, updateDust, RACING_NAMES, CHECK_COUNT } from './world.js';
import { Vehicle } from './vehicle.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { makeDriver, makeTemplate, spawn as spawnRig, play as playClip, PEOPLE_FILES, CITIZEN_FILES, DRIVER_FILE, adultTemplate } from './people.js';
import { OnFoot, freeAt } from './onfoot.js';
import { buildInterior, disposeInterior, DOOR_REACH } from './interior.js';
import { makeCabin } from './cabin.js';
import { buildTraffic, TRAFFIC_FILES, TOWN_DEFS } from './traffic.js';
import { VEHICLES, VEHICLE_BY_ID, VEHICLE_FILES, buildVehicle, buildPolice } from './vehicles.js';
import { buildRailway, P as railPoint } from './railway.js';
import { buildLandmarks } from './landmarks.js';
import { buildDistricts } from './districts.js';
import { Brawl } from './fight.js';

// QA aid: ?zone=tokyo or ?zone=avenue starts the car inside that district (see startGame).
const DEBUG_ZONE = new URLSearchParams(location.search).get('zone');
const ZONE_START = { tokyo: { x: 650, z: -560 }, avenue: { x: -880, z: 600 } };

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
const CRASH_TIME = 3; // seconds lost on a traffic hit
const CRASH_COINS = 10; // wallet coins lost on a traffic hit
const CRASH_COOLDOWN = 1.0; // at most one crash per second
const EXPRESS_TIME = 50; // seconds to deliver an express parcel after pickup
const EXPRESS_TIP = 120; // score for an on-time express delivery
const EXPRESS_WALLET = 20;
const PARCEL_VALUE = { normal: 150, fragile: 220, express: 150, passenger: 130 };
const RAMP_COUNT = 6; // kicker ramps spread along the main loop
const RAMP_MIN_SPEED = 9; // m/s needed to leave a ramp
const AIR_G = 12; // gravity used for jumps (a bit floaty, so flips are readable)
const SPIN_RATE = 5.5; // rad/s of flip (nose up/down) or roll in the air
const NEAR_MIN = 2.6; // metres: closer than this is a crash, not a near miss
const NEAR_MAX = 4.4; // metres: a car passing this close, without touching, scores a close call
const CHASE_START = 40; // seconds into a round before the police can come
const CHASE_CATCH = 5.5; // metres: the police catch you
const CHASE_ESCAPE = 120; // metres: far enough ahead to lose them
const CHASE_GIVE_UP = 45; // seconds before the police give up
const TAU = Math.PI * 2;
const AIR_INPUT = { steer: 0, gas: false, brake: false, boost: false, drift: false }; // no steering or throttle in the air
const CHASE_GAP = 45; // seconds between two chases
const MISSIONS = [
  { text: 'Pehla parcel deliver karo', done: (g) => g.deliveries >= 1, reward: 40 },
  { text: 'Ramp se hawa mein udo', done: (g) => g.jumps >= 1, reward: 40 },
  { text: 'Drift karke 400 points banao', done: (g) => g.driftScore >= 400, reward: 60 },
  { text: '2 stunt karo (flip ya spin)', done: (g) => g.stunts >= 2, reward: 60 },
  { text: 'Gaadiyon ke bahut paas se 3 baar nikalo', done: (g) => g.nears >= 3, reward: 80 },
  { text: 'Police se bach ke niklo', done: (g) => g.escapes >= 1, reward: 100 },
  { text: '3 parcels deliver karo', done: (g) => g.deliveries >= 3, reward: 100 },
];
const UPG_MAX = 3;
const UPG = {
  speed: { name: 'Speed', base: 30 },
  boost: { name: 'Boost', base: 40 },
  handle: { name: 'Handling', base: 35 },
};

const $ = (id) => document.getElementById(id);
const ui = {
  loader: $('loader'), bar: $('bar'), loadText: $('load-text'),
  title: $('title'), over: $('over'), pause: $('pause'),
  hud: $('hud'), time: $('hud-time'), score: $('hud-score'), best: $('hud-best'), deliv: $('hud-deliv'),
  coins: $('hud-coins'), parcel: $('parcel'),
  boost: $('boost-fill'), msg: $('msg'), arrow: $('arrow'), dist: $('arrow-dist'), target: $('target-label'),
  overScore: $('over-score'), overBest: $('over-best'), overDeliv: $('over-deliv'), overNote: $('over-note'),
  overCoins: $('over-coins'), pauseCoins: $('pause-coins'), pauseMute: $('pause-mute'),
  speed: $('speedlines'), touch: $('touch'), canvasWrap: $('scene'), mute: $('mute-btn'),
  minimap: $('minimap'), flash: $('flash'), shopTitle: $('shop-title'), shopOver: $('shop-over'),
  vehTitle: $('veh-title'), vehPause: $('veh-pause'), vehOver: $('veh-over'),
  stunt: $('stunt'), chase: $('chase'), missions: $('missions'), timeLabel: $('time-label'),
  prompt: $('prompt'), use: $('use-btn'),
};
const mmCtx = ui.minimap.getContext('2d');

const sound = new Sound();
const input = new Input();
let state = 'loading'; // loading | title | play | paused | over
let msgTimer = 0;
let shake = 0; // camera shake strength, decays every frame
let hitFlash = 0; // red screen flash after a crash
let crashCool = 0;
let regionT = 0;
let shopMsg = '';

// ---- Renderer ----
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.localClippingEnabled = true; // the roof cut-away inside a car you drive
// Phones get a lower pixel ratio: the picture is sharp enough and the frame rate matters more there
const PR = Math.min(window.devicePixelRatio || 1, window.innerWidth < 800 ? 1.5 : 2);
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

// Quality: High (the default) or Low. Low draws at one pixel per CSS pixel, with no shadows and no bloom, which
// is kinder to slow phones and old laptops. The choice is kept on this device.
let quality = 'high';
try { quality = localStorage.getItem('rr-quality') === 'low' ? 'low' : 'high'; } catch (e) { /* private mode: this visit only */ }
function applyQuality() {
  const low = quality === 'low';
  renderer.setPixelRatio(low ? 1 : PR);
  composer.setPixelRatio(low ? 1 : PR);
  composer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = !low;
  bloom.enabled = !low;
  if (sunLight) sunLight.castShadow = !low;
  for (const el of document.querySelectorAll('.quality-btn')) el.textContent = 'Kwaliti: ' + (low ? 'low' : 'high');
}
function toggleQuality() {
  quality = quality === 'low' ? 'high' : 'low';
  try { localStorage.setItem('rr-quality', quality); } catch (e) { /* private mode: this visit only */ }
  applyQuality();
}

// ---- Loading ----
let loaded = 0;
const HOUSE_SETS = ['plaster', 'brick', 'wall_beige', 'roof_clay', 'roof_grey', 'wood_blue', 'floor_tile', 'floor_plank'];
const PBR_SETS = ['brick_amb', 'plaster_amb', 'roof_tile_amb', 'concrete_amb', 'pavers_amb'];
const TOTAL = 1 + 1 + NATURE.length + RACING_NAMES.length + PEOPLE_FILES.length + CITIZEN_FILES.length + TRAFFIC_FILES.length + VEHICLE_FILES.length + 9 + (HOUSE_SETS.length + PBR_SETS.length) * 3; // hdr, rickshaw, nature, racing, people, traffic, vehicles, texture maps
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
gltfLoader.setMeshoptDecoder(MeshoptDecoder); // the realistic characters are meshopt-compressed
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
  // Every file is requested at once so the slow network is not waited on file by file.
  const groundSet = (name) => Promise.all([
    loadTex('assets/textures/' + name + '/color.webp', true),
    loadTex('assets/textures/' + name + '/normal.webp', false),
    loadTex('assets/textures/' + name + '/roughness.webp', false),
  ]).then(([map, normal, rough]) => ({ map, normal, rough }));
  // PBR sets (colour, normal, roughness): house walls and roofs (Poly Haven, CC0), then extra ambientCG sets.
  const pbrSet = (base) => Promise.all([
    loadTex(base + 'color.webp', true),
    loadTex(base + 'normal.webp', false),
    loadTex(base + 'rough.webp', false),
  ]).then(([color, normal, rough]) => ({ color, normal, rough }));
  const [hdr, rickshaw, grass, asphalt, mud, houseSets, pbrSets, natureList, racingList, peopleList, citizenList, trafficList, vehicleList] = await Promise.all([
    loadHDR('assets/hdri/sky.hdr'),
    loadGLB('assets/models/rickshaw.glb'),
    groundSet('grass'),
    groundSet('asphalt'),
    groundSet('mud'),
    Promise.all(HOUSE_SETS.map((name) => pbrSet('assets/textures/house/' + name + '/'))),
    Promise.all(PBR_SETS.map((name) => pbrSet('assets/textures/pbr/' + name + '/'))),
    Promise.all(NATURE.map((name) => loadGLB('assets/models/nature/' + name + '.glb'))),
    Promise.all(RACING_NAMES.map((name) => loadGLB('assets/models/racing/' + name + '.gltf'))),
    Promise.all(PEOPLE_FILES.map((name) => loadGLB('assets/models/characters/' + name + '.glb'))),
    Promise.all(CITIZEN_FILES.map((name) => loadGLB('assets/models/citizens/' + name + '.glb'))),
    Promise.all(TRAFFIC_FILES.map((name) => loadGLB('assets/models/traffic/' + name + '.glb'))),
    Promise.all(VEHICLE_FILES.map((name) => loadGLB('assets/models/vehicles/' + name + '.glb'))),
  ]);
  const house = {};
  HOUSE_SETS.forEach((name, i) => { house[name] = houseSets[i]; });
  PBR_SETS.forEach((name, i) => { house[name] = pbrSets[i]; });
  const natureGLBs = {};
  NATURE.forEach((name, i) => { natureGLBs[name] = natureList[i]; });
  const racingGLTFs = {};
  RACING_NAMES.forEach((name, i) => { racingGLTFs[name] = racingList[i]; });
  const people = {};
  PEOPLE_FILES.forEach((name, i) => { people[name] = peopleList[i]; });
  CITIZEN_FILES.forEach((name, i) => { people[name] = citizenList[i]; });
  const trafficGLTFs = {};
  TRAFFIC_FILES.forEach((name, i) => { trafficGLTFs[name] = trafficList[i]; });
  const vehicleGLTFs = {};
  VEHICLE_FILES.forEach((name, i) => { vehicleGLTFs[name] = vehicleList[i]; });
  return {
    hdr,
    rickshaw,
    people,
    trafficGLTFs,
    vehicleGLTFs,
    tex: {
      grass,
      asphalt,
      mud,
      house,
    },
    models: { nature: natureGLBs, racing: racingGLTFs },
  };
}

let world = null;
let traffic = null;
let districts = null;
let skyDome = null;
let driver = null;
let footRig = null; // the on-foot character (same model as the driver)
let brawl = null; // pedestrians and street fighters near the character on foot (see fight.js)
let keysOn = !window.matchMedia('(pointer: coarse)').matches; // the keys help panel (K hides and shows it); off on touch screens
const hpWrap = $('hp-wrap');
const hpFill = $('hp-fill');
const keysPanel = $('keys-panel');
let railway = null; // the railway: train, station, crossing (see railway.js)
let railCool = 0; // short pause between "train" toasts
let landmarks = null; // bus station, water station and the tour spots (see landmarks.js)
let hemiLight = null; // set in setupWorld; the day and dusk switch changes it
let sunLight = null;
const headGlows = []; // the headlight glow sprites on the rickshaw
let duskOn = false; // dusk colours (a light change, not a new sky model)
let photoOn = false; // photo mode hides the HUD
// Day and dusk values: the sun, sky, fog, environment light, exposure and bloom
const LIGHT = {
  day: { sun: 0xffd7a3, sunI: 2.2, sky: 0xffe2b8, ground: 0x5a4a32, hemiI: 0.55, top: 0x3c5878, horizon: 0xe9c896, fog: 0xe9c896, env: 0.7, exp: 0.95, bloom: 0.22, glow: 0.6 },
  dusk: { sun: 0xff9a5a, sunI: 0.9, sky: 0x5a6a9a, ground: 0x2a2420, hemiI: 0.45, top: 0x1a2038, horizon: 0xc7765a, fog: 0x6a5a6e, env: 0.35, exp: 0.8, bloom: 0.4, glow: 1.0 },
};
const foot = new OnFoot(); // the player's position when out of the rickshaw
let onFoot = false;
let footYaw = 0; // camera yaw on foot (the walking direction is relative to it)
let footPitch = 0.32; // camera pitch on foot
let houseTex = null; // the house textures, shared by the rooms
let inside = null; // { inter, house } while the player is inside a village house
const vehicle = new Vehicle();
const carRoot = new THREE.Group();
const carModel = new THREE.Group();
carRoot.add(carModel);
const rickshawGroup = new THREE.Group(); // the auto rickshaw, driver and lamps
const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.4, 2.2) });
const headGeo = new THREE.SphereGeometry(0.16, 12, 8);

let glowTex = null;
function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function setupWorld(assets) {
  houseTex = assets.tex.house;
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
      uniforms: {
        top: { value: new THREE.Color(0x3c5878) },
        horizon: { value: new THREE.Color(0xe9c896) },
        uTime: { value: 0 },
      },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform float uTime; varying vec3 vDir;
        float sh(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float sn(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(sh(i), sh(i+vec2(1.0,0.0)), f.x), mix(sh(i+vec2(0.0,1.0)), sh(i+vec2(1.0,1.0)), f.x), f.y); }
        float fbm(vec2 p){ float a = 0.5; float v = 0.0; for (int i = 0; i < 4; i++) { v += a * sn(p); p = p * 2.03 + vec2(17.1, 9.3); a *= 0.5; } return v; }
        void main(){
          float h = clamp(vDir.y * 2.2, 0.0, 1.0);
          vec3 col = mix(horizon, top, pow(h, 0.55));
          // Soft clouds drifting over the upper sky, warm where they sit low
          vec2 cp = vDir.xz / (vDir.y + 0.2) * 1.4 + vec2(uTime * 0.01, uTime * 0.004);
          float c = fbm(cp);
          float cover = smoothstep(0.52, 0.8, c) * smoothstep(0.03, 0.3, vDir.y);
          vec3 cloudCol = mix(vec3(1.0, 0.86, 0.72), vec3(1.0, 0.97, 0.92), smoothstep(0.0, 0.5, vDir.y));
          col = mix(col, cloudCol, cover * 0.6);
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
  );
  skyDome.frustumCulled = false;
  scene.add(skyDome);
  scene.environmentIntensity = 0.7;

  // Sun with soft shadows
  const hemi = new THREE.HemisphereLight(0xffe2b8, 0x5a4a32, 0.55);
  scene.add(hemi);
  hemiLight = hemi;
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
  sunLight = sun;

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
  rickshawGroup.add(model);
  // The driver sits in the rickshaw (seat position tuned by eye)
  driver = makeDriver(assets.people[DRIVER_FILE], rickshawGroup);
  driver.inst.position.set(0, 0.55, -0.2);
  // The same character on foot: the player can leave the rickshaw and walk
  const footTpl = makeTemplate(assets.people[DRIVER_FILE]);
  // The seated driver for other cars gets its own copy of the scene: makeTemplate moves the scene it is given,
  // so sharing one would leave the other templates empty.
  const src = assets.people[DRIVER_FILE];
  driverTpl = makeTemplate({ scene: src.scene.clone(true), animations: src.animations });
  footRig = spawnRig(footTpl, footTpl.clips, 0, 0, 0, 0);
  footRig.inst.visible = false;
  scene.add(footRig.inst);
  playClip(footRig, 'idle');
  brawl = new Brawl(scene, assets.people, footRig, camera);
  // Headlights (glow at dusk)
  // Soft additive glow around each lamp, a sprite so it always faces the camera and costs almost nothing
  glowTex = makeGlowTexture();
  for (const sx of [-0.55, 0.55]) {
    const h = new THREE.Mesh(headGeo, headMat);
    h.position.set(sx, 0.9, 1.5);
    rickshawGroup.add(h);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xffd9a0, transparent: true, opacity: 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    glow.position.set(sx, 0.9, 1.6);
    glow.scale.setScalar(1.3);
    rickshawGroup.add(glow);
    headGlows.push(glow);
  }
  built.rickshaw = { def: VEHICLE_BY_ID.rickshaw, group: rickshawGroup, wheels: [], box: new THREE.Box3().setFromObject(rickshawGroup) };
  landmarks = buildLandmarks(scene, assets.vehicleGLTFs, glowTex);
  window.__carSize = { x: size.x * k, y: size.y * k, z: size.z * k };
  scene.add(carRoot);

  world = buildWorld(scene, assets);
  railway = buildRailway(scene, assets);
  window.__world = world;
  traffic = buildTraffic(scene, assets.trafficGLTFs);
  districts = buildDistricts(scene, { trafficGLTFs: assets.trafficGLTFs });
  for (const o of districts.obstacles) world.decorObstacles.push(o); // on-foot characters bump into them
}

// ---- Wallet and upgrades (kept in localStorage between rounds) ----
let wallet = Math.max(0, Math.floor(Number(localStorage.getItem('rr-coins')) || 0));
function loadUpg() {
  try {
    const o = JSON.parse(localStorage.getItem('rr-upg') || '{}');
    const lv = (k) => Math.min(UPG_MAX, Math.max(0, Math.floor(Number(o[k]) || 0)));
    return { speed: lv('speed'), boost: lv('boost'), handle: lv('handle') };
  } catch (e) {
    return { speed: 0, boost: 0, handle: 0 };
  }
}
let upg = loadUpg();

// ---- Vehicles: owned list and selection (kept in localStorage) ----
const built = {}; // vehicle id -> { def, group, wheels, box } once made
let curDef = VEHICLE_BY_ID.rickshaw;
let curBuilt = null;
let driverTpl = null; // the character template, also used for the seated driver in other cars
// Show or hide the driver and steering wheel inside a car (the rickshaw has its own driver and no wheel)
function setCabin(b, on) {
  if (!b || b.def.id === 'rickshaw') return;
  if (on && !b.cabin && driverTpl) b.cabin = makeCabin(b.group, driverTpl, b.def.kind === 'bike' ? 'bike' : 'car', adultTemplate(b.def.id));
  if (b.cabin) b.cabin.setActive(on);
}
let vehGLTFs = null;
let wheelRoll = 0;
let vehMsg = '';
const STAT_MAX = { top: 56, boost: 72, turn: 2.2, mass: 5.6 };
function loadOwned() {
  try {
    const list = JSON.parse(localStorage.getItem('rr-owned') || '[]');
    const ids = Array.isArray(list) ? list.filter((id) => VEHICLE_BY_ID[id]) : [];
    if (!ids.includes('rickshaw')) ids.unshift('rickshaw');
    return ids;
  } catch (e) {
    return ['rickshaw'];
  }
}
let owned = loadOwned();
let vehSel = localStorage.getItem('rr-veh') || 'rickshaw';

// ---- Parked cars: the cars you leave stay where you left them. A few stand on the verge in the village. ----
const parkedRoot = new THREE.Group();
scene.add(parkedRoot);
const parkedSet = []; // builds standing in the world right now (b.at is set while parked)
let parkSpots = null; // village spots, built once the car models are loaded
// [vehicle, loop sample, side of the road (1 or -1)]
const SPOT_PLAN = [['sedan', 3, 1], ['suv', -9, -1], ['pickup', 9, -1], ['bus', -21, 1], ['truck', 21, -1], ['bike', 15, 1]];

function parkBuilt(b, x, z, h) {
  if (!b.wrap) {
    b.wrap = new THREE.Group();
    parkedRoot.add(b.wrap);
  }
  b.wrap.position.set(x, groundY(x, z) + 0.02, z);
  b.wrap.rotation.y = h;
  b.wrap.add(b.group);
  b.at = { x, z, h };
  if (!parkedSet.includes(b)) parkedSet.push(b);
}
function unparkBuilt(b) {
  const i = parkedSet.indexOf(b);
  if (i >= 0) parkedSet.splice(i, 1);
  b.at = null;
}
// A spot is usable when no tree, rock or house is close to where the car would stand
function spotFree(x, z, len) {
  const reach = len / 2 + 0.6;
  for (const o of world.obstaclesNear(x, z)) {
    const d = Math.hypot(o.x - x, o.z - z);
    if (o.box ? d < Math.max(o.hx, o.hz) + reach : d < o.r + reach) return false;
  }
  return true;
}
function buildSpots() {
  parkSpots = [];
  for (const [id, idx, side] of SPOT_PLAN) {
    const def = VEHICLE_BY_ID[id];
    const off = ROAD_HALF + 1.3 + (def.len > 6 ? 0.8 : 0);
    let spot = null;
    for (const step of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) {
      const i = (((idx + step) % MAIN_COUNT) + MAIN_COUNT) % MAIN_COUNT;
      const a = at(i);
      const x = a.x - a.tz * side * off;
      const z = a.z + a.tx * side * off;
      if (spotFree(x, z, def.len)) {
        spot = { x, z, h: a.heading };
        break;
      }
    }
    if (spot) parkSpots.push({ built: buildVehicle(def, vehGLTFs, glowTex), ...spot });
  }
}
// Start of a round (and at boot): the player's own car is the garage choice, every village spot holds its car,
// and cars left behind in the world by the last round (dropped or taken from traffic) are cleared away.
function resetWorldCars() {
  if (!vehGLTFs) return;
  if (curBuilt !== built[vehSel]) setVehicle(vehSel);
  if (!parkSpots) buildSpots();
  const spotBuilds = parkSpots.map((s) => s.built);
  for (const b of parkedSet) {
    if (!spotBuilds.includes(b) && b.wrap) b.wrap.removeFromParent();
  }
  parkedSet.length = 0;
  for (const s of parkSpots) {
    if (s.built !== curBuilt) parkBuilt(s.built, s.x, s.z, s.h);
  }
}

// Swap the model in the car: the car's stats, camera distance and wheels follow the chosen vehicle
function setVehicle(id) {
  const def = VEHICLE_BY_ID[id];
  if (!def || !vehGLTFs && id !== 'rickshaw') return;
  if (!built[id]) built[id] = buildVehicle(def, vehGLTFs, glowTex);
  setCabin(curBuilt, false);
  unparkBuilt(built[id]);
  carModel.clear();
  carModel.add(built[id].group);
  curDef = def;
  curBuilt = built[id];
  wheelRoll = 0;
  applyUpgrades();
}

function addWallet(n) {
  wallet = Math.max(0, wallet + n);
  localStorage.setItem('rr-coins', String(wallet));
}

// Each level changes the vehicle tuning: speed, boost length and drain, and turning.
function applyUpgrades() {
  const b = curDef.stats;
  const st = vehicle.stats;
  st.top = b.top + 3 * upg.speed;
  st.accel = b.accel + 0.8 * upg.speed;
  st.boostTop = b.boostTop + 3 * upg.boost;
  st.boostAccel = b.boostAccel;
  st.drain = b.drain * (1 - 0.12 * upg.boost);
  st.turn = b.turn + 0.2 * upg.handle;
  st.mass = b.mass;
}

function upgCost(k) {
  return UPG[k].base * (upg[k] + 1);
}

function renderShop() {
  for (const box of [ui.shopTitle, ui.shopOver]) {
    box.textContent = '';
    for (const k of Object.keys(UPG)) {
      const b = document.createElement('button');
      b.className = 'btn shop-btn';
      const maxed = upg[k] >= UPG_MAX;
      const cost = upgCost(k);
      b.textContent = maxed ? UPG[k].name + ': MAX' : UPG[k].name + ' Lv ' + upg[k] + '/' + UPG_MAX + ' - ' + cost + ' coins';
      b.disabled = maxed || wallet < cost;
      b.dataset.buy = k;
      box.appendChild(b);
    }
    const note = document.createElement('div');
    note.className = 'shop-note';
    note.textContent = shopMsg;
    box.appendChild(note);
  }
  ui.coins.textContent = wallet;
  $('hud-coins-title').textContent = wallet;
  renderGarage();
}

// Vehicle cards: each shows four stat bars. Owned cards select the vehicle; locked ones are bought with coins.
function renderGarage() {
  const bar = (label, v) => {
    const row = document.createElement('div');
    row.className = 'vstat';
    const l = document.createElement('span');
    l.textContent = label;
    const track = document.createElement('div');
    track.className = 'vbar';
    const fill = document.createElement('i');
    fill.style.width = Math.round(Math.min(1, v) * 100) + '%';
    track.appendChild(fill);
    row.append(l, track);
    return row;
  };
  for (const box of [ui.vehTitle, ui.vehPause, ui.vehOver]) {
    box.textContent = '';
    for (const def of VEHICLES) {
      const isOwned = owned.includes(def.id);
      const isSel = def.id === vehSel;
      const b = document.createElement('button');
      b.className = 'vcard' + (isSel ? ' sel' : '') + (isOwned ? '' : ' locked');
      b.dataset.veh = def.id;
      const name = document.createElement('div');
      name.className = 'vname';
      name.textContent = def.name;
      const desc = document.createElement('div');
      desc.className = 'vdesc';
      desc.textContent = def.desc;
      const act = document.createElement('div');
      act.className = 'vact';
      act.textContent = isSel ? 'Chuna hua' : isOwned ? 'Chuno' : 'Kharido: ' + def.price + ' coins';
      b.append(name, desc,
        bar('Speed', def.stats.top / STAT_MAX.top),
        bar('Boost', def.stats.boostTop / STAT_MAX.boost),
        bar('Handling', def.stats.turn / STAT_MAX.turn),
        bar('Wazan', def.stats.mass / STAT_MAX.mass),
        act);
      box.appendChild(b);
    }
    const note = document.createElement('div');
    note.className = 'vnote';
    note.textContent = vehMsg;
    box.appendChild(note);
  }
}

function selectVehicle(id) {
  if (!VEHICLE_BY_ID[id] || !owned.includes(id)) return false;
  vehSel = id;
  localStorage.setItem('rr-veh', id);
  if (vehGLTFs) setVehicle(id);
  renderGarage();
  return true;
}

function buyVehicle(id) {
  const def = VEHICLE_BY_ID[id];
  if (!def || owned.includes(id)) return;
  if (wallet < def.price) {
    vehMsg = 'Coins kam hain. Parcel deliver karke kamao.';
    renderGarage();
    return;
  }
  addWallet(-def.price);
  owned.push(id);
  localStorage.setItem('rr-owned', JSON.stringify(owned));
  vehMsg = def.name + ' aapki garage mein aa gayi!';
  sound.coin();
  selectVehicle(id);
}

for (const box of [ui.vehTitle, ui.vehPause, ui.vehOver]) {
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-veh]');
    if (!b) return;
    const id = b.dataset.veh;
    if (owned.includes(id)) {
      if (id !== vehSel) {
        vehMsg = VEHICLE_BY_ID[id].name + ' chuni gayi.';
        selectVehicle(id);
      }
    } else {
      buyVehicle(id);
    }
  });
}

function buyUpg(k) {
  if (!UPG[k] || upg[k] >= UPG_MAX) return;
  const cost = upgCost(k);
  if (wallet < cost) {
    shopMsg = 'Coins kam hain. Parcel deliver karke kamao.';
  } else {
    addWallet(-cost);
    upg[k]++;
    localStorage.setItem('rr-upg', JSON.stringify(upg));
    applyUpgrades();
    shopMsg = UPG[k].name + ' upgrade ho gaya!';
    sound.coin();
  }
  renderShop();
}

for (const box of [ui.shopTitle, ui.shopOver]) {
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-buy]');
    if (b && !b.disabled) buyUpg(b.dataset.buy);
  });
}

// ---- Game state ----
const game = {
  time: ROUND_TIME,
  score: 0,
  deliveries: 0,
  carrying: false,
  parcel: null, // {type, value, late, deadline}
  cursor: 0,
  boost: 40,
  prevI: 0,
  coinsGot: 0,
  checksGot: 0,
  dustT: 0,
  elapsed: 0,
  tour: false, // long drive mode (no timer, no score pressure)
  tourDist: 0,
  chain: 0, // stunts and drifts in a row, for the score multiplier
  chainT: 0, // seconds left before the chain breaks
  stunts: 0,
  jumps: 0,
  driftScore: 0,
  driftRun: 0,
  nears: 0,
  escapes: 0,
  mIdx: 0, // current mission in MISSIONS
  stuntT: 0,
  stuntText: '',
};
function mult() {
  return Math.min(5, 1 + game.chain * 0.5);
}
// Stunt text on the HUD (flips, landings, close calls)
function showStunt(text, big = false) {
  game.stuntText = text;
  game.stuntT = 1.8;
  ui.stunt.textContent = text;
  ui.stunt.classList.toggle('big', big);
}
function addStuntPoints(text, pts) {
  game.stunts++;
  game.chain++;
  game.chainT = 5;
  const got = Math.round(pts * mult());
  game.score += got;
  showStunt(text + ' +' + got + (mult() > 1 ? '  x' + mult().toFixed(1) : ''), true);
  sound.blip(640, 980, 0.18, 0.14);
}
// Jumps and police chase state
const air = { on: false, h: 0, vy: 0, pitch: 0, roll: 0, pAcc: 0, rAcc: 0, t: 0, ramp: -1, cool: 0 };
const chase = { on: false, x: 0, z: 0, t: 0, nextAt: CHASE_START };
let ramps = null; // [{x, z, heading, y, cool}]
let policeCar = null;
let best = Number(localStorage.getItem('rr-best') || 0);

function toast(text, secs = 2.2) {
  ui.msg.textContent = text;
  ui.msg.classList.add('show');
  msgTimer = secs;
}

// Day and dusk: sets the sun, sky, fog, light, exposure and bloom from the LIGHT table
function applyLight() {
  if (!sunLight || !hemiLight || !skyDome) return;
  const L = duskOn ? LIGHT.dusk : LIGHT.day;
  sunLight.color.set(L.sun);
  sunLight.intensity = L.sunI;
  hemiLight.color.set(L.sky);
  hemiLight.groundColor.set(L.ground);
  hemiLight.intensity = L.hemiI;
  skyDome.material.uniforms.top.value.set(L.top);
  skyDome.material.uniforms.horizon.value.set(L.horizon);
  scene.fog.color.set(L.fog);
  scene.environmentIntensity = L.env;
  renderer.toneMappingExposure = L.exp;
  bloom.strength = L.bloom;
  for (const g of headGlows) g.material.opacity = L.glow;
}
function toggleDusk(on = !duskOn) {
  duskOn = on;
  applyLight();
  try { localStorage.setItem('rr-dusk', duskOn ? '1' : '0'); } catch (e) { /* private mode: keep it for this visit only */ }
  updateLightLabels();
}
function updateLightLabels() {
  const t = 'Shaam ka rang: ' + (duskOn ? 'chalu' : 'band');
  for (const el of document.querySelectorAll('.light-btn')) el.textContent = t;
}
// Photo mode: the HUD, the touch layer and the prompts are hidden, so the view can be photographed
function togglePhoto(on = !photoOn) {
  if (on && state !== 'play') return;
  photoOn = on;
  document.body.classList.toggle('photo', photoOn);
}

// Tour: the first time the car or the character reaches a spot, its guide note shows
function tourTick() {
  if (!landmarks || !game.tour) return;
  const x = onFoot ? foot.x : vehicle.x;
  const z = onFoot ? foot.z : vehicle.z;
  const s = landmarks.check(x, z);
  if (!s) return;
  const all = landmarks.seen === landmarks.spots.length;
  toast(all ? 'Sab jagah dekh li! Ab jitna chaho ghoomo, koi jaldi nahi' : s.guide, 4.2);
  sound.blip(440, 660, 0.2, 0.1);
}

function startGame(tour = false) {
  sound.unlock();
  clearInside();
  world.resetCoins();
  world.resetFlags();
  traffic.reset();
  const start = at(0);
  vehicle.reset(start.x, start.z, start.heading);
  resetWorldCars();
  enterPending = null;
  onFoot = false;
  footRig.inst.visible = false;
  footDragging = false;
  brawl.reset(); // full health, pedestrians away, no fight carried over from the last round
  game.time = ROUND_TIME;
  game.score = 0;
  game.deliveries = 0;
  game.carrying = false;
  game.parcel = null;
  game.cursor = 0;
  game.boost = 40;
  game.coinsGot = 0;
  game.checksGot = 0;
  game.elapsed = 0;
  game.tour = !!tour; // long drive: no timer, no score pressure, guide notes at the spots
  game.tourDist = 0;
  if (landmarks) landmarks.reset();
  if (DEBUG_ZONE && ZONE_START[DEBUG_ZONE]) {
    const zs = ZONE_START[DEBUG_ZONE];
    vehicle.reset(zs.x, zs.z, Math.PI / 2); // heading +x, along both district streets
  }
  document.body.classList.toggle('tour', game.tour);
  togglePhoto(false);
  Object.assign(game, { chain: 0, chainT: 0, stunts: 0, jumps: 0, driftScore: 0, driftRun: 0, nears: 0, escapes: 0, mIdx: 0, stuntT: 0, stuntText: '' });
  ui.stunt.textContent = '';
  renderMissions();
  resetAir();
  resetChase();
  chase.nextAt = CHASE_START;
  if (!ramps) ramps = buildRamps();
  if (!policeCar && vehGLTFs) {
    policeCar = buildPolice(vehGLTFs, glowTex);
    scene.add(policeCar.group);
  }
  game.prevI = start.i;
  crashCool = 0;
  shake = 0;
  hitFlash = 0;
  state = 'play';
  snapCamera();
  ui.title.classList.add('hidden');
  ui.over.classList.add('hidden');
  ui.pause.classList.add('hidden');
  ui.hud.classList.remove('hidden');
  if (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 820) ui.touch.classList.remove('hidden');
  updateTouchLayout();
  if (game.tour) toast('Lambi drive shuru. Koi samay nahi, koi score nahi. Gaadi chalao aur jagah dekho', 4.5);
  else toast('Pehla parcel uthao, neeli roshni wale point par jao', 3.5);
}

function gameOver() {
  state = 'over';
  resetChase();
  resetAir();
  const newBest = game.score > best;
  if (newBest) {
    best = game.score;
    localStorage.setItem('rr-best', String(best));
  }
  ui.overScore.textContent = Math.floor(game.score);
  ui.overBest.textContent = Math.floor(best);
  ui.overDeliv.textContent = game.deliveries;
  ui.overCoins.textContent = wallet;
  ui.overNote.textContent = newBest ? 'Naya best score!' : 'Dobara try karo, rasta yaad ho jayega.';
  shopMsg = '';
  renderShop();
  ui.over.classList.remove('hidden');
  ui.touch.classList.add('hidden');
  ui.hud.classList.add('hidden');
}

function togglePause() {
  if (state === 'play') {
    state = 'paused';
    togglePhoto(false);
    ui.pauseCoins.textContent = 'Coins: ' + wallet;
    renderGarage();
    updateMuteLabels();
    ui.pause.classList.remove('hidden');
  } else if (state === 'paused') {
    state = 'play';
    ui.pause.classList.add('hidden');
  }
}

function updateMuteLabels() {
  const t = sound.muted ? 'Sound off' : 'Sound on';
  ui.mute.textContent = t;
  ui.pauseMute.textContent = t;
}
updateMuteLabels();

input.onAction = (a) => {
  if (a === 'restart' && (state === 'play' || state === 'paused' || state === 'over')) startGame(game.tour);
  if (a === 'photo' && (state === 'play' || photoOn)) togglePhoto();
  if (a === 'mute') {
    sound.toggleMute();
    updateMuteLabels();
  }
  if (a === 'horn' && state === 'play') sound.horn();
  if (a === 'keys' && state === 'play') keysOn = !keysOn;
  if (a === 'use' && state === 'play') useVehicle();
  if (a === 'pause') togglePause();
  if (a === 'enter') {
    if (state === 'title' || state === 'over') startGame();
    else if (state === 'paused') togglePause();
  }
};
window.addEventListener('pointerdown', () => sound.unlock(), { once: false });

$('start-btn').addEventListener('click', () => startGame());
$('again-btn').addEventListener('click', () => startGame());
$('restart-btn').addEventListener('click', () => startGame(game.tour));
for (const el of document.querySelectorAll('.tour-btn')) el.addEventListener('click', () => startGame(true));
for (const el of document.querySelectorAll('.light-btn')) el.addEventListener('click', () => toggleDusk());
for (const el of document.querySelectorAll('.quality-btn')) el.addEventListener('click', () => toggleQuality());
$('pause-hud').addEventListener('click', () => togglePause());
$('photo-btn').addEventListener('click', () => togglePhoto());
$('photo-exit').addEventListener('click', () => togglePhoto(false));
$('resume-btn').addEventListener('click', () => togglePause());
ui.mute.addEventListener('click', () => {
  sound.toggleMute();
  updateMuteLabels();
});
ui.pauseMute.addEventListener('click', () => {
  sound.toggleMute();
  updateMuteLabels();
});

// ---- Parcels ----
function pickParcel() {
  const r = Math.random();
  // Passengers ride along instead of a parcel: they pay a fixed fare on drop
  const type = r < 0.45 ? 'normal' : r < 0.65 ? 'fragile' : r < 0.8 ? 'express' : 'passenger';
  return {
    type,
    value: PARCEL_VALUE[type],
    late: false,
    deadline: type === 'express' ? game.elapsed + EXPRESS_TIME : 0,
  };
}

function parcelLabel() {
  const p = game.parcel;
  if (!game.carrying || !p) return '';
  if (p.type === 'express') {
    return p.late ? 'Express: late' : 'Express: ' + Math.max(0, Math.ceil(p.deadline - game.elapsed)) + ' s';
  }
  if (p.type === 'passenger') return 'Passenger, kiraya ' + Math.round(p.value);
  const name = p.type === 'fragile' ? 'Nazuk parcel' : 'Normal parcel';
  return name + ', kimat ' + Math.round(p.value);
}

// ---- Per-frame game logic ----
const tmpPos = new THREE.Vector3();
// ---- Stunts: ramps, flips, landings ----
function buildRamps() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffb13b, roughness: 0.55, metalness: 0.05 });
  const out = [];
  for (let k = 1; k <= RAMP_COUNT; k++) {
    const p = at(Math.floor((MAIN_COUNT * k) / (RAMP_COUNT + 1)));
    // Wedge profile in the x-y plane, extruded across the road, then turned to face forward (+z)
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(5, 1.3);
    shape.lineTo(5, 0);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: ROAD_HALF * 2, bevelEnabled: false });
    geo.translate(0, 0, -ROAD_HALF);
    geo.rotateY(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const g = new THREE.Group();
    g.add(mesh);
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = p.heading;
    scene.add(g);
    out.push({ x: p.x, z: p.z, heading: p.heading, cool: 0 });
  }
  return out;
}
function resetAir() {
  Object.assign(air, { on: false, h: 0, vy: 0, pitch: 0, roll: 0, pAcc: 0, rAcc: 0, t: 0, ramp: -1 });
}
function startAir(speed, k, h0 = 0.02) {
  Object.assign(air, { on: true, h: h0, vy: 4 + speed * 0.22, pitch: 0, roll: 0, pAcc: 0, rAcc: 0, t: 0, ramp: k });
  game.jumps++;
  sound.blip(260, 620, 0.3, 0.14);
}
function checkRamps(dt) {
  if (!ramps) return;
  for (const r of ramps) r.cool = Math.max(0, r.cool - dt);
  if (air.on || vehicle.speed < RAMP_MIN_SPEED || vehicle.fwd < 0) return;
  for (let k = 0; k < ramps.length; k++) {
    const r = ramps[k];
    if (r.cool > 0) continue;
    const dx = vehicle.x - r.x;
    const dz = vehicle.z - r.z;
    const sh = Math.sin(r.heading);
    const ch = Math.cos(r.heading);
    const along = dx * sh + dz * ch;
    const side = dx * ch - dz * sh;
    if (along < -1.5 || along > 2.5 || Math.abs(side) > ROAD_HALF) continue;
    if (Math.cos(vehicle.heading - r.heading) < 0.6) continue;
    r.cool = 4;
    // Launch from the ramp surface (it rises 1.3 m over its 5 m length), so the car does not sink into it
    startAir(vehicle.speed, k, Math.max(0.02, 1.3 * Math.min(1, Math.max(0, along) / 5)));
    return;
  }
}
function updateAir(dt) {
  if (!air.on) return;
  air.t += dt;
  const pd = (input.gas ? SPIN_RATE : input.brake ? -SPIN_RATE : 0) * dt; // gas = nose up, brake = nose down
  air.pitch += pd;
  air.pAcc += Math.abs(pd);
  if (air.pAcc >= TAU) {
    air.pAcc -= TAU;
    addStuntPoints('Flip!', 250);
  }
  const rd = input.steer * SPIN_RATE * dt;
  air.roll += rd;
  air.rAcc += Math.abs(rd);
  if (air.rAcc >= TAU) {
    air.rAcc -= TAU;
    addStuntPoints('Barrel roll!', 180);
  }
  air.vy -= AIR_G * dt;
  air.h += air.vy * dt;
  if (air.h <= 0) landAir();
}
function landAir() {
  const wrap = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  const level = Math.abs(wrap(air.pitch)) < 0.5 && Math.abs(wrap(air.roll)) < 0.6;
  if (level) {
    addStuntPoints('Clean landing', Math.round(100 + air.t * 60));
  } else {
    // Landing on the nose or on the side: lose speed and the chain
    vehicle.fwd *= 0.55;
    vehicle.vx *= 0.55;
    vehicle.vz *= 0.55;
    game.chain = 0;
    game.chainT = 0;
    showStunt('Bad landing, chain toota');
  }
  resetAir();
}
function renderMissions() {
  const i = game.mIdx;
  const parts = [];
  if (i > 0) parts.push('<div class="done">' + MISSIONS[i - 1].text + '</div>');
  if (i < MISSIONS.length) {
    parts.push('<div><b>Goal:</b> ' + MISSIONS[i].text + ' (' + MISSIONS[i].reward + ' coins)</div>');
    if (i + 1 < MISSIONS.length) parts.push('<div style="opacity:.7">Agla: ' + MISSIONS[i + 1].text + '</div>');
  } else {
    parts.push('<div><b>Sab missions poore ho gaye!</b></div>');
  }
  ui.missions.innerHTML = parts.join(''); // text comes only from the MISSIONS list above
}
function checkMissions() {
  let changed = false;
  while (game.mIdx < MISSIONS.length && MISSIONS[game.mIdx].done(game)) {
    const m = MISSIONS[game.mIdx];
    game.mIdx++;
    changed = true;
    addWallet(m.reward);
    toast('Mission poora: ' + m.text + '. +' + m.reward + ' coins', 2.6);
    sound.checkpoint();
  }
  if (changed) renderMissions();
}

// ---- Police chase: the police car follows you; get far enough away to lose it ----
function resetChase() {
  chase.on = false;
  chase.t = 0;
  if (policeCar) policeCar.group.visible = false;
  ui.chase.classList.add('hidden');
}
function startChase() {
  const h = vehicle.heading;
  chase.on = true;
  chase.t = 0;
  chase.x = vehicle.x - Math.sin(h) * 34;
  chase.z = vehicle.z - Math.cos(h) * 34;
  policeCar.group.visible = true;
  ui.chase.classList.remove('hidden');
  toast('Police peecha kar rahi hai! ' + CHASE_ESCAPE + ' meter door jao, to chhoot jaoge', 3.2);
  sound.blip(420, 760, 0.5, 0.2);
}
function endChase() {
  chase.on = false;
  chase.nextAt = game.elapsed + CHASE_GAP;
  policeCar.group.visible = false;
  ui.chase.classList.add('hidden');
}
function updateChase(dt) {
  chase.t += dt;
  const dx = vehicle.x - chase.x;
  const dz = vehicle.z - chase.z;
  const d = Math.hypot(dx, dz);
  const sp = Math.min(30, Math.max(10, vehicle.speed * 0.85 + 1));
  if (d > 0.01) {
    chase.x += (dx / d) * sp * dt;
    chase.z += (dz / d) * sp * dt;
  }
  const g = policeCar.group;
  g.position.set(chase.x, groundY(chase.x, chase.z) + 0.02, chase.z);
  g.rotation.y = Math.atan2(dx, dz);
  const flash = Math.floor(chase.t * 5) % 2 === 0; // siren bars alternate
  policeCar.redMat.color.setRGB(flash ? 3 : 0.4, 0.2, 0.2);
  policeCar.blueMat.color.setRGB(flash ? 0.2 : 0.4, 0.5, flash ? 3 : 0.4);
  for (const w of policeCar.wheels) w.spin.rotation.x += (sp * dt) / 0.32;
  if (d < CHASE_CATCH) {
    game.time -= 4;
    addWallet(-15);
    shake = 0.9;
    hitFlash = 1;
    sound.crash();
    toast('Police ne pakad liya! -4 second, -15 coins', 2.4);
    vehicle.bump(chase.x, chase.z, 1);
    endChase();
  } else if (d > CHASE_ESCAPE) {
    game.escapes++;
    addWallet(40);
    game.score += Math.round(300 * mult());
    toast('Police chhoot gayi! +40 coins', 2.4);
    sound.deliver();
    endChase();
  } else if (chase.t > CHASE_GIVE_UP) {
    toast('Police ne peecha chhod diya', 2);
    endChase();
  }
}

function playStep(dt) {
  if (onFoot) return footStep(dt);
  input.takeJump(); // Space is the drift key in the rickshaw, so a jump press is dropped here
  input.takeFight(); // no punching from the rickshaw
  brawl.update(dt, null, null, { active: false }); // pedestrians out of sight while riding
  const info = nearest(vehicle.x, vehicle.z);
  const onRoad = info.i >= 0 && info.d < 4.2;
  const boostOk = game.boost > 0;
  checkRamps(dt);
  const boosting = vehicle.update(dt, air.on ? AIR_INPUT : input, onRoad, boostOk && !air.on);
  updateAir(dt);
  if (boosting) game.boost = Math.max(0, game.boost - vehicle.stats.drain * dt);

  // Drift: holding Shift or Space slides the rickshaw and fills the boost meter
  if (vehicle.drifting && !air.on) {
    if (game.driftRun === 0) {
      game.chain++;
      sound.blip(330, 420, 0.1, 0.05);
    }
    const pts = vehicle.speed * Math.abs(vehicle.lat) * dt * 1.2;
    game.driftRun += pts;
    game.driftScore += pts;
    game.score += pts * mult();
    game.boost = Math.min(100, game.boost + 14 * dt);
    game.chainT = Math.max(game.chainT, 2);
  } else if (game.driftRun > 0) {
    if (game.driftRun >= 50) showStunt('Drift +' + Math.round(game.driftRun), game.driftRun >= 200);
    game.driftRun = 0;
  }
  if (game.chainT > 0) {
    game.chainT -= dt;
    if (game.chainT <= 0) game.chain = 0;
  }

  game.elapsed += dt;
  if (game.tour) {
    game.tourDist += vehicle.speed * dt;
  } else {
    game.time -= dt;
    if (game.time <= 0) {
      game.time = 0;
      gameOver();
      return boosting;
    }
  }

  // Region ambience (wind, market, lake water, birds), checked twice a second
  regionT -= dt;
  if (regionT <= 0) {
    regionT = 0.5;
    const r = regionAt(vehicle.x, vehicle.z);
    sound.setRegion(r ? r.name : 'plains');
  }

  // Traffic: a touch with a car costs time and coins, and shakes the screen
  crashCool = Math.max(0, crashCool - dt);
  const heavy = curDef.stats.mass >= 2.3; // trucks and buses push cars aside and lose less time
  const rawHits = traffic.update(dt, vehicle.x, vehicle.z, vehicle.speed, heavy);
  const hits = air.h > 1.2 ? [] : rawHits; // flying over a car does not count as a hit
  if (hits.length && crashCool <= 0 && game.tour) {
    // Tour: a light bump, no time or coins lost
    crashCool = CRASH_COOLDOWN;
    const h = hits[0];
    vehicle.bump(h.x, h.z, 0.4);
    shake = 0.4;
    sound.crash();
    toast('Halki si takkar. Koi nuksan nahi, aaram se chalo', 1.6);
  } else if (hits.length && crashCool <= 0) {
    crashCool = CRASH_COOLDOWN;
    const h = hits[0];
    const lost = heavy ? CRASH_TIME * 0.4 : CRASH_TIME;
    const coins = heavy ? Math.round(CRASH_COINS * 0.4) : CRASH_COINS;
    vehicle.bump(h.x, h.z, heavy ? 0.3 : 1);
    game.time -= lost;
    addWallet(-coins);
    shake = heavy ? 0.9 : 0.6;
    hitFlash = 1;
    sound.crash();
    const lostTxt = Math.round(lost * 10) / 10;
    if (game.parcel && game.parcel.type === 'fragile') {
      game.parcel.value = Math.max(40, game.parcel.value * 0.6);
      toast('Takkar! -' + lostTxt + ' second, -' + coins + ' coins. Nazuk parcel ki kimat ghati', 2.4);
    } else {
      toast('Takkar! -' + lostTxt + ' second, -' + coins + ' coins', 1.8);
    }
  }

  // Near misses: a car passes close without touching it
  for (const c of traffic.list) {
    c.nearCool = Math.max(0, (c.nearCool || 0) - dt);
    if (c.nearCool > 0 || air.on || vehicle.speed < 8) continue;
    const nd = Math.hypot(c.x - vehicle.x, c.z - vehicle.z);
    if (nd > NEAR_MIN && nd < NEAR_MAX) {
      c.nearCool = 2.5;
      game.nears++;
      game.boost = Math.min(100, game.boost + 6);
      addStuntPoints('Close call!', 40);
    }
  }
  // Police: they come after a while in a round, if there is still time left
  if (!game.tour && !chase.on && !air.on && policeCar && game.elapsed > chase.nextAt && game.time > 25) startChase();
  if (chase.on) updateChase(dt);

  // Coins
  for (const c of world.coins) {
    if (c.taken) continue;
    const dx = c.x - vehicle.x;
    const dz = c.z - vehicle.z;
    if (dx * dx + dz * dz < 2.8 * 2.8) {
      c.taken = true;
      game.score += 10;
      game.coinsGot++;
      addWallet(1);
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
    if (c.passed || game.tour) continue;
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
  if (!game.tour && sd < STOP_RADIUS) {
    if (stop.type === 'pickup' && !game.carrying) {
      game.carrying = true;
      game.parcel = pickParcel();
      game.cursor = (game.cursor + 1) % world.stops.length;
      const t = game.parcel.type;
      const hint = t === 'fragile'
        ? 'Nazuk parcel mila! Dhire chalao, takkar se kimat ghatti hai'
        : t === 'express'
          ? 'Express parcel! ' + EXPRESS_TIME + ' second mein drop karo, tip milega'
          : t === 'passenger'
            ? 'Passenger baith gaya! Narangi roshni wale point par utaro, kiraya milega'
            : 'Parcel mil gaya! Ab narangi roshni wale drop point par jao';
      toast(hint, 3.2);
      sound.blip(520, 780, 0.2, 0.16);
    } else if (stop.type === 'drop' && game.carrying) {
      const p = game.parcel;
      game.carrying = false;
      game.deliveries++;
      let pay = Math.round(p.value);
      let msg = (p.type === 'passenger' ? 'Passenger utar gaya! +' : 'Delivery ho gayi! +') + DELIVERY_BONUS_TIME + ' second';
      if (p.type === 'express' && !p.late) {
        pay += EXPRESS_TIP;
        addWallet(EXPRESS_WALLET);
        msg = 'Express time par! +' + EXPRESS_TIP + ' tip';
      }
      game.score += pay;
      addWallet(Math.floor(p.value / 10));
      game.parcel = null;
      game.time += DELIVERY_BONUS_TIME;
      game.cursor = (game.cursor + 1) % world.stops.length;
      toast(msg, 2.6);
      sound.deliver();
    }
  }
  // Express parcels that run out of time lose their tip
  const p = game.parcel;
  if (game.carrying && p && p.type === 'express' && !p.late && game.elapsed > p.deadline) {
    p.late = true;
    toast('Express late ho gaya, tip nahi milega', 2.4);
  }
  game.score += vehicle.speed * dt * 0.02;
  if (!game.tour) checkMissions();

  // Dust from the back wheels on dirt or road when moving fast enough
  game.dustT -= dt;
  if (vehicle.speed > 7 && !air.on && game.dustT <= 0) {
    // Small, thin puffs from the back wheels only; boost makes them a little more, never a cloud
    game.dustT = boosting ? 0.06 : 0.12;
    const rx = Math.cos(vehicle.heading);
    const rz = -Math.sin(vehicle.heading);
    const bx = vehicle.x - Math.sin(vehicle.heading) * 1.2;
    const bz = vehicle.z - Math.cos(vehicle.heading) * 1.2;
    const gy = groundY(bx, bz);
    const puff = boosting ? vehicle.speed * 0.8 : vehicle.speed * 0.5;
    emitDust(world, bx + rx * 0.7, gy, bz + rz * 0.7, puff);
    emitDust(world, bx - rx * 0.7, gy, bz - rz * 0.7, puff);
  }
  return boosting;
}

function updateHUD(dt, boosting) {
  updateFightHUD();
  const fx = onFoot ? foot.x : vehicle.x;
  const fz = onFoot ? foot.z : vehicle.z;
  const fh = onFoot ? footYaw : vehicle.heading;
  const spd = onFoot ? 0 : vehicle.speed;
  if (game.tour) {
    ui.timeLabel.textContent = 'Safar (km)';
    ui.time.textContent = (game.tourDist / 1000).toFixed(2);
    ui.time.classList.remove('low');
  } else {
    ui.timeLabel.textContent = 'Samay';
    ui.time.textContent = Math.ceil(game.time);
    ui.time.classList.toggle('low', game.time < 15);
  }
  ui.score.textContent = Math.floor(game.score);
  ui.best.textContent = Math.floor(best);
  ui.deliv.textContent = game.deliveries;
  ui.coins.textContent = wallet;
  ui.parcel.textContent = parcelLabel();
  ui.boost.style.width = game.boost.toFixed(1) + '%';
  ui.boost.classList.toggle('active', boosting);
  // The tour compass points to the nearest spot not seen yet; otherwise it points to the parcel stop
  const spot = game.tour && landmarks ? landmarks.nextFrom(fx, fz) : null;
  const tgt = game.tour ? { cx: spot ? spot.x : fx, cz: spot ? spot.z : fz } : world.stops[game.cursor];
  const dx = tgt.cx - fx;
  const dz = tgt.cz - fz;
  const bearing = (Math.atan2(dx, dz) - fh) * (180 / Math.PI);
  ui.arrow.style.transform = 'rotate(' + bearing.toFixed(1) + 'deg)';
  const dist = Math.hypot(dx, dz);
  ui.dist.textContent = dist > 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m';
  ui.target.textContent = game.tour ? (spot ? 'Agli jagah: ' + spot.name : 'Sab jagah dekh li') : (game.carrying ? 'Drop point' : 'Pickup point');
  world.drawMinimap(mmCtx, fx, fz, fh, tgt.cx, tgt.cz, now / 1000);
  if (msgTimer > 0) {
    msgTimer -= dt;
    if (msgTimer <= 0) ui.msg.classList.remove('show');
  }
  if (!onFoot && vehicle.drifting && !air.on) {
    ui.stunt.textContent = 'Drift +' + Math.round(game.driftRun);
    ui.stunt.classList.remove('big');
  } else if (game.stuntT > 0) {
    game.stuntT -= dt;
    if (game.stuntT <= 0) ui.stunt.textContent = '';
  }
  const sp = Math.min(1, Math.max(0, (spd - 16) / 18));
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
let shotCam = null; // QA close-up camera, see window.__rr.shot
function snapCamera() {
  const h = vehicle.heading;
  camPos.set(vehicle.x - Math.sin(h) * curDef.camBack, vehicle.y + curDef.camUp, vehicle.z - Math.cos(h) * curDef.camBack);
  camera.position.copy(camPos);
  camera.lookAt(vehicle.x + Math.sin(h) * 6, vehicle.y + 1.2, vehicle.z + Math.cos(h) * 6);
}
function updateCamera(dt, boosting, turntableT) {
  if (shotCam) { camera.position.copy(shotCam.pos); camera.lookAt(shotCam.look); return; } // QA close-up (null in play)
  if (onFoot && state === 'play') {
    if (railway && railway.riding) railway.placeCamera(camera, footYaw); // window view from the train
    else updateFootCamera(dt);
    return;
  }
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
  const back = curDef.camBack + sp * 0.06;
  const want = tmpPos.set(vehicle.x - fx * back, vehicle.y + curDef.camUp + sp * 0.02, vehicle.z - fz * back);
  camPos.lerp(want, 1 - Math.exp(-7 * dt));
  camera.position.copy(camPos);
  camLook.set(vehicle.x + fx * 6, vehicle.y + 1.2, vehicle.z + fz * 6);
  camera.lookAt(camLook);
  // The view widens when you go fast or boost, so speed feels like speed
  const fast = Math.min(1, Math.max(0, (vehicle.speed - 12) / 22));
  const targetFov = 62 + (boosting ? 14 : 0) + fast * 9;
  fovNow += (targetFov - fovNow) * (1 - Math.exp(-4 * dt));
  camera.fov = fovNow;
  camera.updateProjectionMatrix();
}

// ---- On foot: leave the rickshaw (or any car) and walk around ----
const FOOT_CAM_DIST = 4.2;
const FOOT_FOV = 62;
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
let footDragging = false;
let footDragLast = { x: 0, y: 0 };
let footDragT = 0; // seconds left of manual camera control (auto-follow waits)
let enterPending = null; // a moving traffic car the player has flagged down; the player gets in once it stops
function vehicleRadius() {
  return 1.8 + (curDef.stats.mass >= 2.3 ? 1.0 : 0); // trucks and buses are longer
}
function vehicleReach() {
  return vehicleRadius() + 1.2;
}
function footDist() {
  return Math.hypot(foot.x - vehicle.x, foot.z - vehicle.z);
}
function footObstacles(px = foot.x, pz = foot.z) {
  if (inside) return inside.inter.obstacles.slice(); // in a room only its walls and furniture are solid
  const obs = world.obstaclesNear(px, pz);
  obs.push({ x: vehicle.x, z: vehicle.z, r: vehicleRadius() }); // the car you left is a solid
  // Parked cars are solid along their length
  for (const b of parkedSet) {
    if (!b.at) continue;
    const half = b.def.len / 2;
    const n = Math.max(1, Math.round((2 * half - 2.6) / 2.2) + 1);
    const sx = Math.sin(b.at.h);
    const sz = Math.cos(b.at.h);
    for (let k = 0; k < n; k++) {
      const t = n === 1 ? 0 : -half + 1.3 + (k * (2 * half - 2.6)) / (n - 1);
      obs.push({ x: b.at.x + sx * t, z: b.at.z + sz * t, r: 1.3 });
    }
  }
  return obs;
}
// The village house whose door is within reach of (x, z), if any (shops are not walk-in)
function houseAt(x, z) {
  let best = null;
  let bd = DOOR_REACH;
  for (const h of world.houses || []) {
    if (h.kind !== 'house') continue;
    const d = Math.hypot(x - h.doorX, z - h.doorZ);
    if (d < bd) {
      best = h;
      bd = d;
    }
  }
  return best;
}
function roomDoorDist() {
  return Math.hypot(foot.x - inside.inter.doorX, foot.z - inside.inter.doorZ);
}
function clearInside() {
  if (!inside) return;
  disposeInterior(inside.inter);
  inside = null;
  foot.fixedY = null;
}
// Walk in through a house door: the room is built out of the way, and the character stands inside it
function enterHouse(h) {
  if (chase.on) {
    toast('Police peeche hai, abhi ghar mein nahi ja sakte', 2.2);
    return;
  }
  clearInside();
  const inter = buildInterior(Math.abs(Math.round(h.x) + Math.round(h.z)), houseTex);
  scene.add(inter.group);
  inside = { inter, house: h };
  foot.fixedY = 0; // the room floor, not the village ground
  foot.place(inter.spawn.x, inter.spawn.z, inter.spawn.h);
  foot.y = 0;
  footYaw = inter.spawn.h;
  footDragT = 0;
  updateFootCamera(1); // jump the camera in, so it does not glide over from the village
  toast('Ghar ke andar. Bahar jaane ke liye darwaze ke paas E dabao', 2.6);
}
// Walk out of the room: the character is put on the step in front of the house door
function leaveHouse() {
  const h = inside.house;
  clearInside();
  const fx = Math.sin(h.rot);
  const fz = Math.cos(h.rot);
  const spots = [
    [h.doorX, h.doorZ],
    [h.doorX + fx * 0.6, h.doorZ + fz * 0.6],
    [h.doorX + fz * 0.9, h.doorZ - fx * 0.9],
    [h.doorX - fz * 0.9, h.doorZ + fx * 0.9],
  ];
  let [x, z] = spots[0];
  for (const [sx, sz] of spots) {
    if (freeAt(sx, sz, footObstacles(sx, sz))) {
      x = sx;
      z = sz;
      break;
    }
  }
  foot.place(x, z, h.rot);
  footYaw = h.rot;
  footDragT = 0;
  toast('Bahar aa gaye', 1.6);
}
// Inside a room the camera pulls in until it is back within the walls
function roomCamDist(cp) {
  const b = inside.inter.bounds;
  let d = FOOT_CAM_DIST;
  while (d > 0.5) {
    const x = foot.x - Math.sin(footYaw) * cp * d;
    const z = foot.z - Math.cos(footYaw) * cp * d;
    if (x > b.x0 + 0.2 && x < b.x1 - 0.2 && z > b.z0 + 0.2 && z < b.z1 - 0.2) break;
    d -= 0.1;
  }
  return d;
}
function updateTouchLayout() {
  ui.touch.classList.toggle('foot', onFoot);
}
function leaveVehicle() {
  if (chase.on) {
    toast('Police peeche hai, abhi gaadi mein hi raho', 2.2);
    return;
  }
  if (air.on || air.h > 0.05) {
    toast('Hawa mein ho, utarna mana hai', 1.8);
    return;
  }
  if (vehicle.speed > 3.5) {
    toast('Pehle gaadi roko, phir utro', 1.8);
    return;
  }
  const h = vehicle.heading;
  const d = vehicleRadius() + 0.9;
  const rx = -Math.cos(h); // right side of the rickshaw
  const rz = Math.sin(h);
  const spots = [[rx, rz], [-rx, -rz], [-Math.sin(h), -Math.cos(h)]];
  for (const [ux, uz] of spots) {
    const x = vehicle.x + ux * d;
    const z = vehicle.z + uz * d;
    if (freeAt(x, z, footObstacles(x, z))) {
      foot.place(x, z, h);
      setCabin(curBuilt, false);
      onFoot = true;
      vehicle.vx = 0;
      vehicle.vz = 0;
      vehicle.fwd = 0;
      vehicle.lat = 0;
      vehicle.drifting = false;
      footYaw = h;
      footDragT = 0;
      footRig.inst.visible = true;
      updateTouchLayout();
      toast('Utar gaye. Stick ya WASD se chalo', 2.6);
      return;
    }
  }
  toast('Yahan jagah nahi hai, thoda aage ya peeche jao', 2);
}
function enterVehicle() {
  if (footDist() > vehicleReach()) {
    toast('Gaadi thodi door hai, uske paas jao', 1.8);
    return;
  }
  onFoot = false;
  footRig.inst.visible = false;
  footDragging = false;
  setCabin(curBuilt, true);
  snapCamera();
  updateTouchLayout();
  toast('Gaadi mein baith gaye', 1.4);
}
// What the player can get into from where they stand: the own car, a parked car, or a traffic car close by
function findEnterTarget() {
  if (footDist() <= vehicleReach()) return { kind: 'own' };
  let best = null;
  let bd = Infinity;
  for (const b of parkedSet) {
    if (!b.at) continue;
    const d = Math.hypot(foot.x - b.at.x, foot.z - b.at.z);
    if (d <= b.def.len / 2 + 1.2 && d < bd) {
      best = b;
      bd = d;
    }
  }
  if (best) return { kind: 'parked', b: best };
  let tc = null;
  let td = 3.4;
  for (const c of traffic.list) {
    const d = Math.hypot(foot.x - c.x, foot.z - c.z);
    if (d < td) {
      tc = c;
      td = d;
    }
  }
  if (tc) return { kind: 'traffic', c: tc };
  return null;
}
// Get into a car that is not the one you are in (a parked car, or a car taken from traffic).
// The car you leave stays where you left it.
function enterCar(b, x, z, h) {
  enterPending = null;
  if (curBuilt && curBuilt !== b) {
    setCabin(curBuilt, false);
    parkBuilt(curBuilt, vehicle.x, vehicle.z, vehicle.heading);
  }
  unparkBuilt(b);
  carModel.clear();
  carModel.add(b.group);
  curDef = b.def;
  curBuilt = b;
  wheelRoll = 0;
  applyUpgrades();
  vehicle.reset(x, z, h);
  vehicle.y = groundY(x, z);
  setCabin(b, true);
  snapCamera();
  onFoot = false;
  footRig.inst.visible = false;
  footDragging = false;
  footDragT = 0;
  updateTouchLayout();
  toast('Gaadi mein baith gaye: ' + b.def.name, 1.8);
}
// Take a car out of the traffic: it leaves the road and its model becomes the car you drive
function enterTraffic(c) {
  const x = c.x;
  const z = c.z;
  const h = c.root.rotation.y;
  const group = traffic.take(c);
  if (!group) return;
  const b = { def: TOWN_DEFS[c.name], group, wheels: [], box: new THREE.Box3().setFromObject(group), lamps: [], under: null };
  enterCar(b, x, z, h);
}
function useVehicle() {
  if (!onFoot) {
    leaveVehicle();
    return;
  }
  if (railway && !inside && railway.riding) {
    // Get off at the platform, when the train has stopped there
    const p = railway.exitRide();
    if (p) {
      foot.x = p.x;
      foot.z = p.z;
      foot.y = p.y;
      foot.fixedY = railway.floorAt(p.x, p.z);
      toast('Station par utar gaye', 1.8);
    } else toast('Station par rukne do, phir utrna', 1.8);
    return;
  }
  if (railway && !inside) {
    const b = railway.doorNear(foot.x, foot.z);
    if (b) {
      railway.board(b.car);
      footYaw = railway.windowYaw();
      footDragT = 0;
      toast('Train mein baith gaye. Drag karke bahar dekho', 2.6);
      return;
    }
  }
  if (inside) {
    if (roomDoorDist() <= DOOR_REACH) leaveHouse();
    else toast('Darwaze ke paas jao', 1.6);
    return;
  }
  const t = findEnterTarget();
  if (!t) {
    const h = houseAt(foot.x, foot.z);
    if (h) enterHouse(h);
    else toast('Gaadi ke paas jao', 1.6);
  } else if (t.kind === 'own') {
    enterVehicle();
  } else if (t.kind === 'parked') {
    enterCar(t.b, t.b.at.x, t.b.at.z, t.b.at.h);
  } else if (t.c.v > 0.8) {
    // A moving car: it brakes, and the player gets in once it has stopped
    traffic.pull(t.c, 6);
    enterPending = t.c;
    toast('Gaadi ruk rahi hai...', 2);
  } else {
    enterTraffic(t.c);
  }
}
function updatePrompt() {
  let text = '';
  if (state === 'play') {
    if (onFoot && inside) {
      if (roomDoorDist() <= DOOR_REACH) text = 'Press E to go out';
    } else if (onFoot && railway && railway.riding) {
      text = railway.stateText();
    } else if (onFoot && railway && railway.doorNear(foot.x, foot.z)) {
      text = 'Press E to board train';
    } else if (onFoot) {
      const t = findEnterTarget();
      if (t) text = t.kind === 'traffic' && t.c.v > 0.8 ? 'Press E to stop and enter' : 'Press E to enter';
      else if (houseAt(foot.x, foot.z)) text = 'Press E to go inside';
    } else if (vehicle.speed <= 3.5 && !air.on) {
      text = 'Press E to get out';
    }
  }
  ui.prompt.textContent = text;
  ui.prompt.classList.toggle('hidden', !text);
  ui.use.textContent = onFoot ? 'Baitho' : 'Utaro';
}
// One step on foot. Time still runs, coins are collected, cars can knock the character over.
// There are no deliveries or checkpoints on foot: get back in the rickshaw for those.
function footStep(dt) {
  const mv = input.move;
  const fight = input.takeFight(); // F / G or the punch and kick buttons since the last step
  const down = brawl.isDown; // knocked out: lying still until up again
  const fightOk = !inside && !(railway && railway.riding);
  if (railway && railway.riding) {
    railway.syncRider(foot); // seated in the train: the character moves with the carriage
  } else {
    if (!inside) foot.fixedY = railway ? railway.floorAt(foot.x, foot.z) : null; // platform floor
    const jump = input.takeJump();
    foot.update(dt, down ? 0 : mv.x, down ? 0 : mv.y, footYaw, !down && input.held('run'), !down && jump, footObstacles());
    if (railway && !inside && railway.hitAt(foot.x, foot.z)) {
      // A moving carriage pushes the character off the track
      const c = railway.centerNear(foot.x, foot.z);
      foot.knock(c.x, c.z, 2.5, footObstacles());
      if (railCool <= 0) toast('Train ke saamne se hato!', 2);
      railCool = 1.5;
    }
  }
  if (fightOk) fightStep(dt, fight);
  else brawl.update(dt, null, null, { active: false });
  if (inside) {
    const b = inside.inter.bounds;
    if (foot.x < b.x0 || foot.x > b.x1 || foot.z < b.z0 || foot.z > b.z1) leaveHouse(); // walked out through the door
  }
  if (footDragT > 0) footDragT -= dt;
  else if (foot.speed > 0.5) footYaw += wrapA(foot.heading - footYaw) * (1 - Math.exp(-3 * dt));
  game.time -= dt;
  game.elapsed += dt;
  if (game.time <= 0) {
    game.time = 0;
    gameOver();
    return false;
  }
  for (const c of world.coins) {
    if (c.taken) continue;
    const dx = c.x - foot.x;
    const dz = c.z - foot.z;
    if (dx * dx + dz * dz < 2.2 * 2.2) {
      c.taken = true;
      game.score += 10;
      game.coinsGot++;
      addWallet(1);
      sound.coin();
    }
  }
  crashCool = Math.max(0, crashCool - dt);
  const hits = inside ? [] : traffic.update(dt, foot.x, foot.z, 0, false); // no traffic in a room
  if (hits.length && crashCool <= 0) {
    crashCool = CRASH_COOLDOWN;
    foot.knock(hits[0].x, hits[0].z, 2.5, footObstacles());
    shake = 0.5;
    hitFlash = 0.8;
    sound.crash();
    toast('Gaadi ne takkar maari! Sadak se door raho', 2);
  }
  if (enterPending) {
    const c = enterPending;
    if (!traffic.list.includes(c) || Math.hypot(c.x - foot.x, c.z - foot.z) > 4.5) enterPending = null;
    else if (c.v <= 0.8) enterTraffic(c);
  }
  return false;
}
// Punches, kicks and the people who fight back (fight.js). Nobody ends the game here:
// a knocked-out character gets up again at the last safe spot, and the pedestrians get up or walk off.
function fightStep(dt, fight) {
  const evs = brawl.update(dt, { x: foot.x, z: foot.z, heading: foot.heading }, footObstacles, {
    active: true, punch: fight.punch, kick: fight.kick, block: input.held('block'),
  });
  for (const e of evs) {
    if (e.type === 'hit') {
      sound.blip(e.kind === 'kick' ? 150 : 260, 90, 0.1, 0.12);
    } else if (e.type === 'hurt') {
      sound.blip(120, 70, 0.14, 0.1);
      if (!e.blocked) {
        shake = Math.max(shake, 0.35);
        hitFlash = Math.max(hitFlash, 0.45);
      }
    } else if (e.type === 'aggro') {
      toast('Ek aadmi jawab de raha hai! Bachav dabakar rakho', 2.4);
    } else if (e.type === 'down') {
      shake = Math.max(shake, 0.6);
      hitFlash = Math.max(hitFlash, 0.8);
      toast('Aap gir gaye. Thodi der mein utth jaoge', 2.4);
    } else if (e.type === 'respawn') {
      foot.place(e.x, e.z, e.h);
      footYaw = e.h;
      footDragT = 0;
      toast('Utth gaye. Phir se chalo', 2.2);
    }
  }
}

// Health bar and keys panel: only while on foot outside rooms and trains
function updateFightHUD() {
  const onWalk = onFoot && !inside && !(railway && railway.riding);
  hpWrap.classList.toggle('hidden', !onWalk);
  hpFill.style.width = Math.max(0, Math.round((brawl.hp / 100) * 100)) + '%';
  hpFill.classList.toggle('low', brawl.hp < 35);
  keysPanel.classList.toggle('hidden', !keysOn);
}

// Camera behind the character, orbiting with the drag on the screen
function updateFootCamera(dt) {
  const ty = foot.y + 1.0; // look at the waist, so the whole figure stays on screen
  const cp = Math.cos(footPitch);
  const sp = Math.sin(footPitch);
  const dist = inside ? roomCamDist(cp) : FOOT_CAM_DIST;
  const want = tmpPos.set(
    foot.x - Math.sin(footYaw) * cp * dist,
    ty + sp * dist,
    foot.z - Math.cos(footYaw) * cp * dist
  );
  camPos.lerp(want, 1 - Math.exp(-12 * dt));
  camera.position.copy(camPos);
  camLook.set(foot.x, ty, foot.z);
  camera.lookAt(camLook);
  fovNow += (FOOT_FOV - fovNow) * (1 - Math.exp(-4 * dt));
  camera.fov = fovNow;
  camera.updateProjectionMatrix();
}
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (!onFoot || state !== 'play') return;
  footDragging = true;
  footDragLast = { x: e.clientX, y: e.clientY };
});
window.addEventListener('pointermove', (e) => {
  if (!footDragging) return;
  footYaw += (e.clientX - footDragLast.x) * 0.008;
  footPitch = Math.max(0.08, Math.min(0.9, footPitch + (e.clientY - footDragLast.y) * 0.005));
  footDragLast = { x: e.clientX, y: e.clientY };
  footDragT = 1.5;
});
const endFootDrag = () => {
  footDragging = false;
};
window.addEventListener('pointerup', endFootDrag);
window.addEventListener('pointercancel', endFootDrag);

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
    tourTick();
    updatePrompt();
  } else if (state === 'title') {
    vehicle.heading += dt * 0.35;
  }
  if (state !== 'loading') {
    const g = groundY(vehicle.x, vehicle.z);
    vehicle.y = g + 0.02 + air.h;
    carRoot.position.set(vehicle.x, vehicle.y, vehicle.z);
    carRoot.rotation.y = vehicle.heading;
    const sp = Math.min(1, vehicle.speed / 14);
    carModel.position.y = Math.sin(t * 16) * 0.012 * sp;
    carModel.rotation.z = -vehicle.steerAmt * 0.05 * sp;
    carModel.rotation.x = air.on ? -air.pitch : (boosting ? -0.03 : 0) * sp;
    carModel.rotation.z += air.on ? air.roll : 0;
    // A drift slides the body a little sideways relative to the road
    carModel.rotation.y = state === 'play' && !air.on ? -Math.max(-0.5, Math.min(0.5, Math.atan2(vehicle.lat, Math.max(1, vehicle.fwd)) * 0.6)) : 0;
    // Wheels roll with the speed and the front pair steers
    if (curBuilt && curBuilt.wheels.length) {
      wheelRoll += (vehicle.fwd * dt) / curDef.wheelR;
      for (const w of curBuilt.wheels) {
        w.spin.rotation.x = (w.base || 0) + wheelRoll;
        if (w.front) w.pivot.rotation.y = vehicle.steerAmt * 0.45;
      }
    }
    // Camera, sun and streaming follow the character on foot, otherwise the rickshaw
    const fx = onFoot ? foot.x : vehicle.x;
    const fy = onFoot ? foot.y : vehicle.y;
    const fz = onFoot ? foot.z : vehicle.z;
    const sun = window.__sun;
    if (sun) placeSun(sun, fx, fy, fz);
    if (curBuilt && curBuilt.cabin) curBuilt.cabin.update(dt, vehicle.steerAmt);
    if (driver) {
      driver.mixer.update(dt);
      driver.inst.visible = !onFoot; // the driver stays in the rickshaw only while you ride it
    }
    if (footRig) {
      footRig.inst.visible = onFoot; // seated in the train too (syncRider sets the seat)
      if (onFoot) {
        footRig.inst.position.set(foot.x, foot.y, foot.z);
        footRig.inst.rotation.y = foot.heading;
        playClip(footRig, foot.state);
        footRig.mixer.update(dt);
      }
    }
    // Streaming follows the house while inside (the room itself is far away, in an empty pocket)
    world.update(t, dt, inside ? inside.house.x : fx, inside ? inside.house.z : fz);
    if (districts) districts.tick(t, dt, fx, fz);
    if (railway) {
      if (railCool > 0) railCool -= dt;
      if (!onFoot && railway.riding) railway.stopRide();
      for (const ev of railway.update(dt, t)) {
        if (ev.type === 'stop' && onFoot && !inside && !railway.riding) {
          const sp = railPoint(150, 4.5); // the station's middle
          if (Math.hypot(foot.x - sp.x, foot.z - sp.z) < 90) toast('Station par gaadi ruki hai. Chadhne ke liye E dabao', 2.6);
        } else if (ev.type === 'dismount') {
          // The train went into a depot while the character was riding: they step off beside it
          foot.x = ev.x;
          foot.z = ev.z;
          foot.y = ev.y;
          foot.fixedY = null;
          toast('Depot aa gaya, utar jao', 2);
        }
      }
      if (!onFoot && railCool <= 0 && railway.hitAt(vehicle.x, vehicle.z)) {
        // Rickshaw on the line when a carriage comes past: slow down and warn
        vehicle.speed *= 0.4;
        railCool = 1.5;
        shake = 0.4;
        toast('Train aa rahi hai! Track se hato', 2);
      }
    }
    updateDust(world, dt);
    sound.setEngine(onFoot ? 0 : vehicle.speed / 34, !onFoot && input.gas ? 1 : 0);
  }
  updateCamera(dt, boosting, t);
  // Crash shake: a random offset that dies away (the camera pose is rebuilt every frame, so it does not add up)
  // Going very fast adds a faint constant tremor (a few centimetres), on top of crash shakes
  const rush = state === 'play' ? Math.max(0, (vehicle.speed - 24) / 20) * 0.12 : 0;
  if (rush > 0.001) {
    camera.position.x += (Math.random() - 0.5) * rush * 0.5;
    camera.position.y += (Math.random() - 0.5) * rush * 0.3;
  }
  if (shake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * shake * 0.5;
    camera.position.y += (Math.random() - 0.5) * shake * 0.3;
    shake *= Math.exp(-6 * dt);
  } else {
    shake = 0;
  }
  if (hitFlash > 0.01) {
    ui.flash.style.opacity = hitFlash.toFixed(2);
    hitFlash *= Math.exp(-4 * dt);
  } else if (ui.flash.style.opacity !== '0') {
    hitFlash = 0;
    ui.flash.style.opacity = '0';
  }
  if (skyDome) {
    skyDome.position.copy(camera.position);
    skyDome.material.uniforms.uTime.value = t;
  }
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
    toggleDusk(localStorage.getItem('rr-dusk') === '1');
    applyQuality();
    vehGLTFs = assets.vehicleGLTFs;
    setVehicle(owned.includes(vehSel) ? vehSel : 'rickshaw');
    // Start the car on the first road sample, facing along the road
    const s = at(0);
    vehicle.reset(s.x, s.z, s.heading);
    vehicle.y = groundY(s.x, s.z);
    resetWorldCars();
    state = 'title';
    renderShop();
    ui.loader.classList.add('hidden');
    ui.title.classList.remove('hidden');
    requestAnimationFrame((n) => {
      last = n;
      frame(n);
    });
    // Offline cache for the big files; registered after the title is up so it never delays the start.
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js?v=2026-12-31a').catch(() => {});
    window.__rr = {
      leave: () => leaveVehicle(), enter: () => enterVehicle(), foot, onFoot: () => onFoot, footRig: () => footRig,
      get ramps() { return ramps; }, air, chase, mult, forceChase: () => { if (state === 'play' && policeCar) startChase(); },
      forceJump: () => { if (state === 'play') startAir(Math.max(vehicle.speed, 12), 0); },
      startGame, input, vehicle, game, get state() { return state; }, world, traffic, toast, gl: renderer.info,
      setPaused: togglePause, checks: CHECK_COUNT, mainCount: MAIN_COUNT,
      camera, carRoot, driver, sound, buyUpg, addWallet, snap: snapCamera,
      selectVehicle, buyVehicle, VEHICLES, get veh() { return curDef.id; }, get owned() { return owned.slice(); },
      get vehBox() {
        const s = curBuilt.box.getSize(new THREE.Vector3());
        return { x: +s.x.toFixed(2), y: +s.y.toFixed(2), z: +s.z.toFixed(2), wheels: curBuilt.wheels.length };
      },
      get heavy() { return curDef.stats.mass >= 2.3; },
      get wallet() { return wallet; }, upg, UPG, CRASH_TIME,
      get shake() { return shake; }, get hitFlash() { return hitFlash; },
      get parked() { return parkedSet.map((b) => ({ name: b.def.name, x: +b.at.x.toFixed(1), z: +b.at.z.toFixed(1) })); },
      get spots() { return parkSpots ? parkSpots.map((s) => ({ name: s.built.def.name, x: +s.x.toFixed(1), z: +s.z.toFixed(1) })) : []; },
      cabin: () => { const c = curBuilt && curBuilt.cabin; if (!c) return null; const w = (o) => { const v = new THREE.Vector3(); o.getWorldPosition(v); return v.toArray().map((q) => +q.toFixed(2)); }; const bb = new THREE.Box3().setFromObject(curBuilt.group); return { on: c.root.visible, wheelRot: +c.wheel.rotation.z.toFixed(2), rig: c.rig.inst.position.toArray().map((v) => +v.toFixed(2)), steer: +vehicle.steerAmt.toFixed(2), rigWorld: w(c.rig.inst), wheelWorld: w(c.wheel), bodyMin: bb.min.toArray().map((q) => +q.toFixed(2)), bodyMax: bb.max.toArray().map((q) => +q.toFixed(2)), camera: w(camera) }; },
      enterKind: () => { const t = onFoot ? findEnterTarget() : null; return t ? t.kind : null; },
      get pending() { return enterPending ? enterPending.name : null; },
      footObs: (x, z) => footObstacles(x, z),
      inside: () => (inside ? { name: inside.inter.name, x: +foot.x.toFixed(2), z: +foot.z.toFixed(2), y: +foot.y.toFixed(2) } : null),
      roomBounds: () => (inside ? inside.inter.bounds : null),
      roomDoor: () => (inside ? { x: inside.inter.doorX, z: inside.inter.doorZ } : null),
      roomPoints: () => (inside ? inside.inter.points : null),
      footStep: (dt) => footStep(dt), // the real per-frame on-foot step, for the QA walk
      railway: () => railway, // train and station state, for the QA run
      landmarks: () => landmarks, districts: () => districts, gameState: () => game, togglePhoto, toggleDusk, isDusk: () => duskOn, isPhoto: () => photoOn,
      sunLight: () => sunLight, lightNow: () => ({ sun: sunLight.intensity, hemi: hemiLight.intensity, env: scene.environmentIntensity, exp: renderer.toneMappingExposure }),
      setFootYaw: (v) => { footYaw = v; footDragT = 1e9; }, // hold the camera yaw still for the QA walk
      ped: () => (world.people ? world.people.list.filter((p) => p.cit).slice(0, 12).map((p) => ({ x: p.bx, y: p.inst.position.y, z: p.bz, walker: p.walker, vis: p.inst.visible, leg: p.bones && p.bones.thigh_l ? +p.bones.thigh_l.quaternion.x.toFixed(4) : null })) : []),
      houses: () => (world.houses || []).filter((h) => h.kind === 'house').map((h) => ({ x: +h.x.toFixed(2), z: +h.z.toFixed(2), rot: h.rot, doorX: +h.doorX.toFixed(2), doorZ: +h.doorZ.toFixed(2) })),
      brawl: () => brawl, // street fighters and pedestrians on foot, for the QA run
      shot: (c) => { shotCam = c ? { pos: new THREE.Vector3(...c.pos), look: new THREE.Vector3(...c.look) } : null; }, // QA: fixed camera
      enterNear: () => { const h = houseAt(foot.x, foot.z); if (h) enterHouse(h); return h ? true : false; },
    };
  })
  .catch((err) => {
    ui.loadText.textContent = 'Game load nahi hua. Page refresh karke dekho.';
    console.error('load failed', err && err.message);
  });

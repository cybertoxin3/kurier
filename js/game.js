// Курьер: Невский проспект — бесконечный раннер (Three.js)
(() => {
'use strict';

const A = window.ASSETS;

// ------------------------------------------------------------ настройки
const LANES      = [-2.4, 0, 2.4];
const ROAD_HALF  = 5.6;
const SIDEWALK   = 5.0;
const BUILD_X    = ROAD_HALF + SIDEWALK;
const SPAWN_Z    = -190;
const DESPAWN_Z  = 18;
const GRAVITY    = 32;
const JUMP_V     = 12;
const STAND_H    = 1.75;
const SLIDE_H    = 0.85;
const SLIDE_TIME = 0.8;
const LOW_H      = 1.0;     // низкое ограждение — перепрыгнуть
const OVER_Y     = 1.25;    // шлагбаум сверху — подкатиться
const ONCOMING   = 9;       // собственная скорость встречного транспорта
const START_SPEED = 17, MAX_SPEED = 38;

// ------------------------------------------------------------ рендер
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const HAZE = 0xc9d3dc;
scene.background = new THREE.Color(0x9fb8d2);
scene.fog = new THREE.Fog(HAZE, 90, 330);

const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 900);
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w / h < 1 ? 75 : 62;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// свет: небо + солнце с мягкими тенями
scene.add(new THREE.HemisphereLight(0xdde8f5, 0x8a7d6b, 1.3));
const sun = new THREE.DirectionalLight(0xfff0dc, 2.8);
sun.position.set(-28, 38, 12);
sun.target.position.set(0, 0, -25);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 60, bottom: -60, near: 1, far: 160 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

// карта окружения для отражений в машинах и стёклах
function buildEnvironment() {
  const pm = new THREE.PMREMGenerator(renderer);
  const s = new THREE.Scene();
  const geo = new THREE.SphereGeometry(50, 48, 24);
  const pos = geo.attributes.position, cols = [], c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 50;
    if (y > 0) c.setRGB(0.45 + 0.4 * (1 - y), 0.6 + 0.3 * (1 - y), 0.85 + 0.1 * (1 - y));
    else c.setRGB(0.3, 0.28, 0.26);
    cols.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  s.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const sunBall = new THREE.Mesh(new THREE.SphereGeometry(4, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 8, 7) }));
  sunBall.position.set(-25, 30, 15);
  s.add(sunBall);
  const wall = new THREE.MeshBasicMaterial({ color: 0x9a8670 });
  for (const sx of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(6, 22, 120), wall); b.position.set(sx * 18, 6, 0); s.add(b); }
  const env = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  return env;
}
scene.environment = buildEnvironment();

const maxAniso = renderer.capabilities.getMaxAnisotropy();
const loader = new THREE.TextureLoader();
function photo(name) {
  const t = loader.load(A[name].src);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[(Math.random() * arr.length) | 0];
const shadowy = (m, cast = true, receive = false) => { m.traverse(o => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } }); return m; };

// ------------------------------------------------------------ небо (облака с фото Невского)
if (A.sky) {
  const skyTex = photo('sky');
  skyTex.wrapS = THREE.MirroredRepeatWrapping;
  skyTex.repeat.set(2, 1);
  const sky = new THREE.Mesh(
    new THREE.CylinderGeometry(600, 600, 420, 64, 1, true),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, toneMapped: false })
  );
  sky.position.y = 175;
  scene.add(sky);
}

// ------------------------------------------------------------ дорога
const ROAD_LEN = 460, ROAD_TILE = 20;
const ROAD_Z = -ROAD_LEN / 2 + 35;
function noise(g, w, h, n, lo, hi, size = 2, alpha = 1) {
  for (let i = 0; i < n; i++) {
    const v = (lo + Math.random() * (hi - lo)) | 0;
    g.fillStyle = `rgba(${v},${v},${v},${alpha})`;
    g.fillRect(Math.random() * w, Math.random() * h, size, size);
  }
}
const roadTex = canvasTex(1024, 1024, (g, w, h) => {
  g.fillStyle = '#4a4c4f'; g.fillRect(0, 0, w, h);
  noise(g, w, h, 5000, 40, 90, 14, 0.06);          // крупные пятна
  noise(g, w, h, 60000, 55, 120, 2, 0.5);          // щебень
  noise(g, w, h, 8000, 120, 170, 1, 0.6);          // светлые камешки
  const px = x => (x + ROAD_HALF) / (2 * ROAD_HALF) * w;
  // накатанные колеи — темнее
  g.fillStyle = 'rgba(20,20,22,.16)';
  for (const lx of LANES) for (const d of [-0.75, 0.75]) g.fillRect(px(lx + d) - 22, 0, 44, h);
  // заплатки
  for (let i = 0; i < 5; i++) {
    g.fillStyle = `rgba(${30 + Math.random() * 20},${30 + Math.random() * 20},${34 + Math.random() * 20},.22)`;
    g.fillRect(Math.random() * w, Math.random() * h, 40 + Math.random() * 120, 30 + Math.random() * 160);
  }
  // трещины
  g.strokeStyle = 'rgba(15,15,15,.55)'; g.lineWidth = 1.5;
  for (let i = 0; i < 18; i++) {
    let x = Math.random() * w, y = Math.random() * h;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 8; k++) { x += rnd(-14, 14); y += rnd(4, 18); g.lineTo(x, y); }
    g.stroke();
  }
  // трамвайные рельсы в каждой полосе: желобок + блестящая головка
  for (const lx of LANES) for (const d of [-0.72, 0.72]) {
    g.fillStyle = '#26272a'; g.fillRect(px(lx + d) - 7, 0, 14, h);
    g.fillStyle = '#8f9399'; g.fillRect(px(lx + d) - 3, 0, 6, h);
    g.fillStyle = 'rgba(230,232,236,.8)'; g.fillRect(px(lx + d) - 1, 0, 2, h);
  }
  // разметка, немного стёртая
  const paint = (x, y, ww, hh) => {
    g.fillStyle = 'rgba(236,235,226,.92)'; g.fillRect(x, y, ww, hh);
    g.fillStyle = 'rgba(74,76,79,.5)';
    for (let i = 0; i < hh * ww / 30; i++) g.fillRect(x + Math.random() * ww, y + Math.random() * hh, 2, 2);
  };
  for (const x of [-1.2, 1.2]) paint(px(x) - 6, 0, 12, h * 0.4);
  for (const x of [-ROAD_HALF + 0.3, ROAD_HALF - 0.3]) paint(px(x) - 8, 0, 16, h);
});
roadTex.wrapS = roadTex.wrapT = THREE.RepeatWrapping;
roadTex.repeat.set(1, ROAD_LEN / ROAD_TILE);
const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF * 2, ROAD_LEN),
  new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.92, metalness: 0 }));
road.rotation.x = -Math.PI / 2;
road.position.z = ROAD_Z;
road.receiveShadow = true;
scene.add(road);

// тротуары — гранитные плиты
const walkTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#6e6862'; g.fillRect(0, 0, w, h);
  const T = 128;
  for (let y = 0; y < h; y += T) for (let x = 0; x < w; x += T) {
    const v = 150 + Math.random() * 28;
    g.fillStyle = `rgb(${v | 0},${(v - 6) | 0},${(v - 14) | 0})`;
    g.fillRect(x + 2, y + 2, T - 4, T - 4);
    for (let i = 0; i < 700; i++) {
      const q = v + rnd(-35, 35);
      g.fillStyle = `rgba(${q | 0},${(q - 6) | 0},${(q - 14) | 0},.6)`;
      g.fillRect(x + 2 + Math.random() * (T - 6), y + 2 + Math.random() * (T - 6), 2, 2);
    }
  }
});
walkTex.wrapS = walkTex.wrapT = THREE.RepeatWrapping;
walkTex.repeat.set(SIDEWALK / 4, ROAD_LEN / 4);
const walkMat = new THREE.MeshStandardMaterial({ map: walkTex, roughness: 0.85 });
const graniteMat = new THREE.MeshStandardMaterial({ color: 0x8d857c, roughness: 0.7 });
for (const s of [-1, 1]) {
  const walk = new THREE.Mesh(new THREE.PlaneGeometry(SIDEWALK, ROAD_LEN), walkMat);
  walk.rotation.x = -Math.PI / 2;
  walk.position.set(s * (ROAD_HALF + SIDEWALK / 2), 0.18, ROAD_Z);
  walk.receiveShadow = true;
  scene.add(walk);
  const curb = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.2, ROAD_LEN), graniteMat);
  curb.position.set(s * (ROAD_HALF + 0.17), 0.09, ROAD_Z);
  curb.receiveShadow = true;
  scene.add(curb);
}

// контактная сеть
const wireMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a });
for (const lx of LANES) {
  const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, ROAD_LEN, 4).rotateX(Math.PI / 2), wireMat);
  wire.position.set(lx, 6.6, ROAD_Z);
  scene.add(wire);
}

// ------------------------------------------------------------ дома Невского (фото фасадов → рельеф)
// При загрузке из каждого фото фасада вычисляются карты: высота (окна вдавлены, наличники и карнизы
// выступают), нормали (свет и тени на лепнине) и шероховатость (стёкла блестят и отражают небо).
// Фасад — плотная сетка, смещённая по карте высот, поэтому под углом видна настоящая глубина.
let facadeKeys = Object.keys(A).filter(k => k.startsWith('nv_'));
if (!facadeKeys.length) facadeKeys = Object.keys(A).filter(k => k.startsWith('facade'));   // запасной вариант
const FACADES = [];
let facadesReady = false;
const RELIEF = 0.5;          // полный перепад рельефа, м
const BLOCK_D = 40;          // глубина квартала, м
const GAP_W = 13;            // ширина боковой улицы, м

function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = s / n;
      s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / n;
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}
function dataTex(w, h, fill) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), id = g.createImageData(w, h);
  fill(id.data);
  g.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = maxAniso;
  return t;
}
function buildReliefMaps(img, metersH) {
  const w = Math.min(768, img.width), h = Math.round(w * img.height / img.width);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = (0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 255;
  const fine = boxBlur(L, w, h, 2);
  const local = boxBlur(L, w, h, Math.max(8, Math.round(h / 22)));
  const H = new Float32Array(w * h), glass = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const d = fine[i] - local[i];                       // темнее окружения → окно/проём
    // три уровня: проём (вглубь), плоскость стены, лепнина/наличники (наружу) — чёткие архитектурные грани
    H[i] = d < -0.045 ? 0 : d > 0.06 ? 0.85 : 0.55;
    glass[i] = Math.min(1, Math.max(0, (local[i] - fine[i] - 0.04) * 7));
  }
  const Hs = boxBlur(H, w, h, 1);
  const k = RELIEF / (metersH / h) * 0.9;               // наклон в метрах на пиксель
  const height = dataTex(w, h, d => { for (let i = 0; i < w * h; i++) { const v = Hs[i] * 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; } });
  const normal = dataTex(w, h, d => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const dx = (Hs[y * w + Math.min(w - 1, x + 1)] - Hs[y * w + Math.max(0, x - 1)]) * 0.5 * k;
      const dy = (Hs[Math.max(0, y - 1) * w + x] - Hs[Math.min(h - 1, y + 1) * w + x]) * 0.5 * k;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      d[i * 4] = (-dx * inv * 0.5 + 0.5) * 255;
      d[i * 4 + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      d[i * 4 + 2] = (inv * 0.5 + 0.5) * 255;
      d[i * 4 + 3] = 255;
    }
  });
  // R — затенение в углублениях, G — шероховатость, B — металличность (стекло)
  const orm = dataTex(w, h, d => {
    for (let i = 0; i < w * h; i++) {
      d[i * 4] = Math.min(1, 0.45 + Hs[i] * 0.9) * 255;
      d[i * 4 + 1] = (0.92 - glass[i] * 0.8) * 255;
      d[i * 4 + 2] = glass[i] * 0.55 * 255;
      d[i * 4 + 3] = 255;
    }
  });
  return { height, normal, orm };
}
function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
async function prepareFacades(onProgress) {
  for (let n = 0; n < facadeKeys.length; n++) {
    const k = facadeKeys[n];
    const img = await loadImage(A[k].src);
    const hm = A[k].hm || 20, aspect = A[k].w / A[k].h;
    const map = new THREE.Texture(img);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = maxAniso; map.needsUpdate = true;
    const R = buildReliefMaps(img, hm);
    const H = hm, Lm = H * aspect;
    const face = new THREE.MeshStandardMaterial({
      map, normalMap: R.normal, displacementMap: R.height, displacementScale: RELIEF, displacementBias: -RELIEF * 0.55,
      roughnessMap: R.orm, metalnessMap: R.orm, aoMap: R.orm, aoMapIntensity: 0.9, roughness: 1, metalness: 1,
      emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.32, envMapIntensity: 1.2,
    });
    // плотная сетка: ~4 вершины на метр
    const geo = new THREE.PlaneGeometry(Lm, H, Math.min(220, Math.round(Lm * 4)), Math.min(120, Math.round(H * 4)));
    // боковая стена (видна у перекрёстков) — тот же фасад без рельефа, обрезанный по глубине квартала
    const sideMap = map.clone(); sideMap.needsUpdate = true;
    sideMap.wrapS = THREE.RepeatWrapping; sideMap.repeat.x = Math.min(1, (BLOCK_D / H) / aspect);
    const sideFace = new THREE.MeshStandardMaterial({ map: sideMap, roughness: 0.9, emissive: 0xffffff, emissiveMap: sideMap, emissiveIntensity: 0.3 });
    const col = new THREE.Color(A[k].col || '#cdb999');
    FACADES.push({
      key: k, aspect, hm, L: Lm, face, geo, sideFace,
      wall: new THREE.MeshStandardMaterial({ color: col, roughness: 0.9 }),
      cornice: new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.92), roughness: 0.8 }),
      flat: new THREE.MeshStandardMaterial({ map, roughness: 0.9, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.3 }),
    });
    if (onProgress) onProgress((n + 1) / facadeKeys.length);
    await new Promise(r => setTimeout(r, 0));     // не блокировать страницу
  }
  facadesReady = true;
}

// петербургские крыши — окрашенное кровельное железо
const ROOF_MATS = [0x5c6467, 0x4f6a5c, 0x6b5a50, 0x585f66].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.55 }));
const plinthMat = new THREE.MeshStandardMaterial({ color: 0x6d625a, roughness: 0.75 });
const chimneyMat = new THREE.MeshStandardMaterial({ color: 0xb9ab98, roughness: 0.9 });
const roofMat = ROOF_MATS[0];
const sideStreetMat = new THREE.MeshStandardMaterial({ map: roadTex.clone(), roughness: 0.92 });
sideStreetMat.map.needsUpdate = true;
const buildings = { '-1': [], '1': [] };
const lastWasGap = { '-1': true, '1': true };
let facadeQueue = [];
function nextFacade() {                 // перемешанная очередь — дома не повторяются подряд
  if (!facadeQueue.length) facadeQueue = FACADES.slice().sort(() => Math.random() - 0.5);
  return facadeQueue.pop();
}
const own = m => { m.userData.own = true; return m; };   // свою геометрию удаляем вместе с домом

function makeBuilding(side, frontZ) {
  const f = nextFacade();
  const H = f.hm, L = f.L, D = BLOCK_D;
  const g = new THREE.Group();
  const toRoad = -side;
  const face = new THREE.Mesh(f.geo, f.face);
  face.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
  face.position.y = H / 2;
  g.add(face);
  // объём квартала: торцы покрыты фасадами (видны в боковых улицах)
  const body = own(new THREE.Mesh(new THREE.BoxGeometry(D, H, L - 0.04),
    [f.wall, f.wall, roofMat, roofMat, f.sideFace, f.sideFace]));
  body.position.set(side * (D / 2 + RELIEF * 0.6), H / 2, 0);
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  // карниз, выступающий над тротуаром
  const cornice = own(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.55, L), f.cornice));
  cornice.position.set(toRoad * 0.35, H + 0.05, 0);
  cornice.castShadow = true; g.add(cornice);
  const corniceTop = own(new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.12, L + 0.2), f.cornice));
  corniceTop.position.set(toRoad * 0.45, H + 0.38, 0); g.add(corniceTop);
  // гранитный цоколь
  const plinth = own(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.75, L), plinthMat));
  plinth.position.set(toRoad * 0.1, 0.37, 0);
  plinth.receiveShadow = true; g.add(plinth);
  // скатная железная крыша и трубы
  const roofW = 8, slope = 0.32;
  const roof = own(new THREE.Mesh(new THREE.BoxGeometry(roofW, 0.15, L), pick(ROOF_MATS)));
  roof.rotation.z = side * slope;
  roof.position.set(side * (roofW / 2 * Math.cos(slope) - 0.1), H + 0.35 + roofW / 2 * Math.sin(slope), 0);
  roof.castShadow = true; g.add(roof);
  for (let i = 0, n = Math.max(1, Math.round(L / 9)); i < n; i++) {
    const ch = own(new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.6, 0.9), chimneyMat));
    const d = rnd(2.5, 5.5);
    ch.position.set(side * d, H + 0.35 + d * Math.tan(slope) + 0.5, -L / 2 + (i + 0.5) * L / n + rnd(-1, 1));
    ch.castShadow = true; g.add(ch);
  }
  g.position.set(side * BUILD_X, 0, frontZ - L / 2);
  g.userData.len = L;
  scene.add(g);
  buildings[side].push(g);
  lastWasGap[side] = false;
  return g;
}

// боковая улица: проезд между кварталами, в глубине — фасад дома напротив
function makeGap(side, frontZ, len = GAP_W) {
  const g = new THREE.Group();
  const street = own(new THREE.Mesh(new THREE.PlaneGeometry(BLOCK_D + 6, len), sideStreetMat));
  street.rotation.x = -Math.PI / 2;
  street.position.set(side * (BLOCK_D + 6) / 2, 0.03, 0);
  street.receiveShadow = true; g.add(street);
  const f = nextFacade();
  const W = len + 16, Hh = W / f.aspect;
  const far = own(new THREE.Mesh(new THREE.PlaneGeometry(W, Hh), f.flat));
  far.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
  far.position.set(side * (BLOCK_D + 3), Hh / 2, 0);
  g.add(far);
  g.position.set(side * BUILD_X, 0, frontZ - len / 2);
  g.userData.len = len;
  scene.add(g);
  buildings[side].push(g);
  lastWasGap[side] = true;
  return g;
}
// пустое место — участок занят достопримечательностью
function makeSpacer(side, frontZ, len) {
  const g = new THREE.Group();
  g.position.set(side * BUILD_X, 0, frontZ - len / 2);
  g.userData.len = len;
  scene.add(g);
  buildings[side].push(g);
  lastWasGap[side] = true;
  return g;
}

// ------------------------------------------------------------ достопримечательности Невского
// По ходу забега в реальном порядке: Зелёный мост через Мойку → Казанский собор с колоннадой
// и сквером → Казанский мост через канал Грибоедова → Екатерининский сад → Аничков мост
// через Фонтанку с конными скульптурами. Затем цикл повторяется.
const regions = [];        // зарезервированные участки улицы {sides, front, back, group}
const LANDMARK_ORDER = ['moika', 'kazan', 'griboedov', 'catherine', 'fontanka'];
let landmarkIdx = 0, nextLandmarkAt = 60;

const stoneTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#bcae90'; g.fillRect(0, 0, w, h);
  noise(g, w, h, 9000, 120, 220, 2, 0.18);
  g.strokeStyle = 'rgba(80,70,55,.22)'; g.lineWidth = 2;
  for (let y = 0; y < h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
});
stoneTex.wrapS = stoneTex.wrapT = THREE.RepeatWrapping;
const stoneMat = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.85 });
const copperMat = new THREE.MeshStandardMaterial({ color: 0x4f8f7a, roughness: 0.45, metalness: 0.35 });
const goldMat = new THREE.MeshStandardMaterial({ color: 0xd8a93e, roughness: 0.25, metalness: 1 });
const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x2e2b27, roughness: 0.4, metalness: 0.75 });
const graniteDark = new THREE.MeshStandardMaterial({ color: 0x6e5f58, roughness: 0.6 });
const waterTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#4a5c62'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const y = Math.random() * h, x = Math.random() * w, l = 10 + Math.random() * 40;
    g.strokeStyle = `rgba(${Math.random() < 0.5 ? '210,225,230' : '20,35,40'},${0.15 + Math.random() * 0.25})`;
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 3, x + l, y); g.stroke();
  }
});
waterTex.wrapS = waterTex.wrapT = THREE.RepeatWrapping;
waterTex.repeat.set(30, 4);
const waterMat = new THREE.MeshPhysicalMaterial({ map: waterTex, color: 0x9fb4b8, roughness: 0.12, metalness: 0.05, clearcoat: 1, envMapIntensity: 1.4 });
const lawnTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#4f7a34'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${(40 + Math.random() * 60) | 0},${(90 + Math.random() * 70) | 0},${(30 + Math.random() * 30) | 0},.6)`;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 3);
  }
});
lawnTex.wrapS = lawnTex.wrapT = THREE.RepeatWrapping;
lawnTex.repeat.set(8, 8);
const lawnMat = new THREE.MeshStandardMaterial({ map: lawnTex, roughness: 0.95 });
const gravelMat = new THREE.MeshStandardMaterial({ color: 0xc9b79a, roughness: 0.95 });
const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x3a6128, roughness: 0.9 });
const railTex = canvasTex(256, 64, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#1e2421'; g.lineWidth = 6; g.strokeRect(3, 4, w - 6, h - 8);
  g.lineWidth = 3;
  for (let x = 0; x <= w; x += 32) {
    g.beginPath(); g.moveTo(x, 4); g.lineTo(x, h - 4); g.stroke();
    g.beginPath(); g.arc(x + 16, h / 2, 11, 0, Math.PI * 2); g.stroke();
  }
});
function railing(len, h = 1.1) {        // чугунная решётка
  const t = railTex.clone(); t.needsUpdate = true;
  t.wrapS = THREE.RepeatWrapping; t.repeat.set(Math.max(1, Math.round(len / (h * 4))), 1);
  return new THREE.Mesh(new THREE.PlaneGeometry(len, h),
    new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.5, roughness: 0.5 }));
}

// липы
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3b2c, roughness: 0.9 });
const leafMats = [0x3f6b2f, 0x4d7a35, 0x35602a].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, flatShading: true }));
const trunkGeo = new THREE.CylinderGeometry(0.14, 0.22, 3.4, 7).translate(0, 1.7, 0);
const leafGeo = new THREE.IcosahedronGeometry(1, 1);
function makeTree(sc = 1) {
  const g = new THREE.Group();
  const t = new THREE.Mesh(trunkGeo, trunkMat); t.castShadow = true; g.add(t);
  const mat = pick(leafMats);
  for (let i = 0; i < 5; i++) {
    const b = new THREE.Mesh(leafGeo, mat);
    b.position.set(rnd(-1, 1), 4.2 + rnd(-0.4, 1.6), rnd(-1, 1));
    b.scale.setScalar(rnd(1.3, 2.0)); b.castShadow = true; g.add(b);
  }
  g.scale.setScalar(sc * rnd(0.85, 1.15));
  g.rotation.y = rnd(0, 6.28);
  return g;
}
// бронзовая фигура в длинном плаще (памятник)
function makeFigure() {
  const g = new THREE.Group();
  const add = (geo, x, y, z, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, bronzeMat); m.position.set(x, y, z); m.rotation.set(rx, 0, rz); m.castShadow = true; g.add(m); return m; };
  add(new THREE.CylinderGeometry(0.28, 0.5, 1.5, 12), 0, 0.75, 0);
  add(new THREE.CylinderGeometry(0.26, 0.3, 0.6, 12), 0, 1.75, 0);
  add(new THREE.SphereGeometry(0.15, 12, 10), 0, 2.2, 0);
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 8), 0.35, 1.9, -0.2, -0.9, -0.4);
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.75, 8), -0.32, 1.6, 0, 0, 0.25);
  return g;
}
// конная группа: вздыбленный конь и укротитель
function makeHorseTamer() {
  const g = new THREE.Group();
  const horse = new THREE.Group(); horse.rotation.z = 0.5; horse.position.y = 0.3; g.add(horse);
  const add = (parent, geo, x, y, z, rz = 0) => { const m = new THREE.Mesh(geo, bronzeMat); m.position.set(x, y, z); m.rotation.z = rz; m.castShadow = true; parent.add(m); return m; };
  add(horse, new THREE.CapsuleGeometry(0.45, 1.5, 6, 12), 0, 1.5, 0, Math.PI / 2);          // туловище
  add(horse, new THREE.CapsuleGeometry(0.22, 0.7, 4, 10), 0.95, 2.1, 0, -0.6);             // шея
  add(horse, new THREE.BoxGeometry(0.62, 0.28, 0.26), 1.35, 2.5, 0, -0.4);                 // голова
  for (const z of [-0.22, 0.22]) {
    add(horse, new THREE.CapsuleGeometry(0.11, 1.0, 4, 8), -0.6, 0.75, z);                 // задние ноги
    add(horse, new THREE.CapsuleGeometry(0.1, 0.8, 4, 8), 0.8, 1.05, z, 1.2);              // передние поджаты
  }
  add(horse, new THREE.CapsuleGeometry(0.08, 0.9, 4, 8), -1.1, 1.4, 0, 0.8);               // хвост
  const man = makeFigure();
  man.scale.setScalar(0.95); man.position.set(1.35, 0, 0.55); man.rotation.z = -0.25;
  g.add(man);
  return g;
}

// мост через канал (Мойка, Грибоедова, Фонтанка)
function makeCanal(len, withHorses) {
  const g = new THREE.Group();
  const water = new THREE.Mesh(new THREE.PlaneGeometry(340, len - 2), waterMat);
  water.rotation.x = -Math.PI / 2; water.position.set(0, -2.4, -len / 2); water.receiveShadow = true; g.add(water);
  for (const s of [-1, 1]) {
    // гранитные набережные по обе стороны канала
    for (const ez of [-0.6, -len + 0.6]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(160, 2.8, 1.2), graniteMat);
      wall.position.set(s * (BUILD_X + 80), -1.0, ez); wall.receiveShadow = true; g.add(wall);
      const r = railing(160, 1.0); r.position.set(s * (BUILD_X + 80), 0.9, ez); g.add(r);
    }
    // облицовка моста и чугунная решётка вдоль тротуара
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.6, len), graniteMat);
    fascia.position.set(s * (BUILD_X + 0.4), -1.1, -len / 2); g.add(fascia);
    const r = railing(len - 1.6); r.rotation.y = Math.PI / 2; r.position.set(s * (BUILD_X - 0.15), 0.73, -len / 2); g.add(r);
    for (const near of [true, false]) {
      const z = near ? -0.6 : -len + 0.6;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.5, 0.9), graniteMat);
      post.position.set(s * (BUILD_X - 0.15), 0.93, z); post.castShadow = true; g.add(post);
      if (withHorses) {
        const ped = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.2, 4.2), graniteDark);
        ped.position.set(s * (BUILD_X - 1.8), 1.28, near ? -3 : -len + 3); ped.castShadow = true; g.add(ped);
        const ht = makeHorseTamer();
        ht.position.set(ped.position.x, 2.38, ped.position.z);
        ht.rotation.y = near ? -Math.PI / 2 : Math.PI / 2;     // кони смотрят прочь от моста
        g.add(ht);
      }
    }
    // дома на дальней набережной смотрят на канал
    let x = BUILD_X + BLOCK_D + 0.5;
    while (x < 170) {
      const f = pick(FACADES);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(f.L, f.hm), f.flat);
      face.position.set(s * (x + f.L / 2), f.hm / 2, -len - 0.2); g.add(face);
      const blk = new THREE.Mesh(new THREE.BoxGeometry(f.L, f.hm, 14), f.wall);
      blk.position.set(s * (x + f.L / 2), f.hm / 2, -len - 7.3); g.add(blk);
      x += f.L;
    }
  }
  return g;
}

// Казанский собор: полукруглая колоннада, обращённая к проспекту, купол, сквер с фонтаном
function makeKazan() {
  const len = 120, g = new THREE.Group(), X0 = BUILD_X;
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(95, len), walkMat);
  plaza.rotation.x = -Math.PI / 2; plaza.position.set(X0 + 47, 0.19, -len / 2); plaza.receiveShadow = true; g.add(plaza);
  // сквер: газоны с живой изгородью и деревьями
  for (const zc of [-len * 0.25, -len * 0.75]) {
    const lawn = new THREE.Mesh(new THREE.PlaneGeometry(20, 32), lawnMat);
    lawn.rotation.x = -Math.PI / 2; lawn.position.set(X0 + 15, 0.22, zc); lawn.receiveShadow = true; g.add(lawn);
    for (const [w, d, x, z] of [[20.6, 0.6, 15, 16], [20.6, 0.6, 15, -16], [0.6, 32, 5, 0], [0.6, 32, 25, 0]]) {
      const hedge = new THREE.Mesh(new THREE.BoxGeometry(w, 0.7, d), hedgeMat);
      hedge.position.set(X0 + x, 0.55, zc + z); hedge.castShadow = true; g.add(hedge);
    }
    for (let i = 0; i < 2; i++) { const t = makeTree(0.8); t.position.set(X0 + rnd(6, 10), 0.2, zc + (i ? 13 : -13)); g.add(t); }
  }
  // фонтан
  const fx = X0 + 15, fz = -len / 2;
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(4, 4.3, 0.7, 40), graniteMat);
  basin.position.set(fx, 0.55, fz); basin.receiveShadow = true; g.add(basin);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(3.7, 40), waterMat);
  pool.rotation.x = -Math.PI / 2; pool.position.set(fx, 0.92, fz); g.add(pool);
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.07, 3.6, 14, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, roughness: 0.1, side: THREE.DoubleSide }));
  jet.position.set(fx, 2.7, fz); g.add(jet);
  // колоннада: два ряда коринфских колонн по дуге
  const cx = X0 - 6, cz = -len / 2, R = 44, A0 = 1.05, N = 34;   // колоннада обнимает площадь, концы — у тротуара
  const colGeo = new THREE.CylinderGeometry(0.55, 0.62, 11, 14).translate(0, 6.5, 0);
  const capGeo = new THREE.BoxGeometry(1.5, 0.6, 1.5).translate(0, 12.3, 0);
  const cols = new THREE.InstancedMesh(colGeo, stoneMat, N * 2), caps = new THREE.InstancedMesh(capGeo, stoneMat, N * 2);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let n = 0;
  for (const rr of [R, R + 3.4]) for (let i = 0; i < N; i++) {
    const th = -A0 + 2 * A0 * i / (N - 1);
    P.set(cx + rr * Math.cos(th), 0.2, cz + rr * Math.sin(th));
    Q.setFromAxisAngle(up, -th);
    M.compose(P, Q, S); cols.setMatrixAt(n, M); caps.setMatrixAt(n, M); n++;
  }
  cols.castShadow = caps.castShadow = true;
  g.add(cols, caps);
  // ступени, антаблемент и аттик — сегментами по дуге
  for (let i = 0; i < N - 1; i++) {
    const t0 = -A0 + 2 * A0 * i / (N - 1), t1 = -A0 + 2 * A0 * (i + 1) / (N - 1), tm = (t0 + t1) / 2;
    const rm = R + 1.7, chord = 2 * rm * Math.sin((t1 - t0) / 2) + 0.15;
    for (const [w, h, y] of [[7, 0.9, 0.6], [5.2, 2.2, 13.7], [4.6, 1.3, 15.45]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, chord), stoneMat);
      b.position.set(cx + rm * Math.cos(tm), y, cz + rm * Math.sin(tm));
      b.rotation.y = -tm; b.castShadow = true; g.add(b);
    }
  }
  // торцевые портики
  for (const sgn of [-1, 1]) {
    const th = sgn * A0;
    const pav = new THREE.Mesh(new THREE.BoxGeometry(9, 16, 10), stoneMat);
    pav.position.set(cx + (R + 1.7) * Math.cos(th), 8.2, cz + (R + 1.7) * Math.sin(th));
    pav.rotation.y = -th; pav.castShadow = true; g.add(pav);
  }
  // центральный портик с фронтоном
  const tri = new THREE.Shape([new THREE.Vector2(-10, 0), new THREE.Vector2(10, 0), new THREE.Vector2(0, 5)]);
  const ped = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 5, bevelEnabled: false }).rotateY(-Math.PI / 2), stoneMat);
  ped.position.set(cx + R + 4.2, 16.1, cz); ped.castShadow = true; g.add(ped);
  // собор: основной объём, барабан, купол, фонарик, крест
  const bodyC = new THREE.Mesh(new THREE.BoxGeometry(28, 22, 30), stoneMat);
  bodyC.position.set(cx + R + 20, 11, cz); bodyC.castShadow = true; g.add(bodyC);
  const domeX = cx + R + 20;
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(8, 8.5, 9, 32), stoneMat);
  drum.position.set(domeX, 26.5, cz); drum.castShadow = true; g.add(drum);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(8.6, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), copperMat);
  dome.position.set(domeX, 31, cz); dome.castShadow = true; g.add(dome);
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 4, 12), stoneMat);
  lantern.position.set(domeX, 41.5, cz); g.add(lantern);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), copperMat);
  cap.position.set(domeX, 43.5, cz); g.add(cap);
  const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.25, 3.2, 0.25), goldMat); c1.position.set(domeX, 46.6, cz); g.add(c1);
  const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 1.5), goldMat); c2.position.set(domeX, 47.3, cz); g.add(c2);
  // памятники полководцам у концов колоннады
  for (const sgn of [-1, 1]) {
    const pz = cz + sgn * R * Math.sin(A0), px0 = cx + R * Math.cos(A0) - 9;
    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.2, 2.4), graniteDark);
    pedestal.position.set(px0, 1.8, pz); pedestal.castShadow = true; g.add(pedestal);
    const fig = makeFigure(); fig.scale.setScalar(1.6); fig.position.set(px0, 3.4, pz); fig.rotation.y = -Math.PI / 2; g.add(fig);
  }
  // липы вдоль проспекта (центр оставлен открытым — вид на собор)
  for (let z = -4; z > -len + 4; z -= 7) if (Math.abs(z - cz) > 46) { const t = makeTree(); t.position.set(X0 + 2.5, 0.2, z); g.add(t); }
  return g;
}

// Екатерининский сад: ограда, липы, дорожки, памятник в центре, классическое здание в глубине
function makeCatherine() {
  const len = 95, g = new THREE.Group(), X0 = BUILD_X, mz = -len / 2, mx = X0 + 40;
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(82, len), lawnMat);
  lawn.rotation.x = -Math.PI / 2; lawn.position.set(X0 + 41, 0.2, -len / 2); lawn.receiveShadow = true; g.add(lawn);
  const path = new THREE.Mesh(new THREE.PlaneGeometry(82, 5), gravelMat);
  path.rotation.x = -Math.PI / 2; path.position.set(X0 + 41, 0.22, mz); path.receiveShadow = true; g.add(path);
  const ring = new THREE.Mesh(new THREE.RingGeometry(9, 12.5, 48), gravelMat);
  ring.rotation.x = -Math.PI / 2; ring.position.set(mx, 0.23, mz); ring.receiveShadow = true; g.add(ring);
  // ограда с гранитными столбами
  const fence = railing(len, 1.7); fence.rotation.y = Math.PI / 2; fence.position.set(X0 + 0.3, 1.05, -len / 2); g.add(fence);
  for (let z = 0; z >= -len; z -= 8) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.2, 0.7), graniteMat);
    p.position.set(X0 + 0.3, 1.1, z); p.castShadow = true; g.add(p);
  }
  // липы
  for (let x = X0 + 5; x < X0 + 78; x += 7) for (let z = -5; z > -len + 4; z -= 7) {
    const tx = x + rnd(-1.5, 1.5), tz = z + rnd(-1.5, 1.5);
    if (Math.hypot(tx - mx, tz - mz) < 15 || Math.abs(tz - mz) < 4) continue;
    const t = makeTree(); t.position.set(tx, 0.2, tz); g.add(t);
  }
  // памятник
  const steps = new THREE.Mesh(new THREE.CylinderGeometry(5, 5.6, 0.8, 32), graniteMat);
  steps.position.set(mx, 0.6, mz); steps.castShadow = true; g.add(steps);
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.4, 5.5, 24), graniteDark);
  ped.position.set(mx, 3.75, mz); ped.castShadow = true; g.add(ped);
  const fig = makeFigure(); fig.scale.setScalar(2.4); fig.position.set(mx, 6.5, mz); fig.rotation.y = -Math.PI / 2; g.add(fig);
  // здание в глубине сада
  const f = FACADES.slice().sort((a, b) => b.L - a.L)[0];
  const face = new THREE.Mesh(new THREE.PlaneGeometry(f.L, f.hm), f.flat);
  face.rotation.y = -Math.PI / 2; face.position.set(X0 + 86, f.hm / 2, -len / 2); g.add(face);
  const blk = new THREE.Mesh(new THREE.BoxGeometry(14, f.hm, f.L), f.wall);
  blk.position.set(X0 + 93.1, f.hm / 2, -len / 2); g.add(blk);
  return g;
}

const LANDMARKS = {
  moika:     { sides: [-1, 1], len: 38, make: () => makeCanal(38, false) },
  kazan:     { sides: [1],     len: 120, make: makeKazan },
  griboedov: { sides: [-1, 1], len: 34, make: () => makeCanal(34, false) },
  catherine: { sides: [1],     len: 95, make: makeCatherine },
  fontanka:  { sides: [-1, 1], len: 56, make: () => makeCanal(56, true) },
};
const SHARED_GEOS = new Set([trunkGeo, leafGeo]);
function sideBackZ(side) {
  let z = Infinity;
  for (const b of buildings[side]) z = Math.min(z, b.position.z - b.userData.len / 2);
  for (const r of regions) if (r.sides.includes(side)) z = Math.min(z, r.back);
  return z;
}
function reserveLandmark() {
  const L = LANDMARKS[LANDMARK_ORDER[landmarkIdx++ % LANDMARK_ORDER.length]];
  const front = Math.min(...L.sides.map(sideBackZ)) - 0.5;
  const group = L.make();
  group.traverse(o => { if (o.isMesh && !SHARED_GEOS.has(o.geometry)) o.userData.own = true; });
  group.position.z = front;
  scene.add(group);
  regions.push({ sides: L.sides, front, back: front - L.len, group });
}

function makeNext(side, frontZ) {
  // ближайший впереди зарезервированный участок на этой стороне
  let r = null;
  for (const q of regions) if (q.sides.includes(side) && q.back < frontZ - 0.01 && (!r || q.front > r.front)) r = q;
  if (r) {
    if (frontZ <= r.front + 0.01) return makeSpacer(side, frontZ, frontZ - r.back);
    const room = frontZ - r.front;
    if (!facadeQueue.length) facadeQueue = FACADES.slice().sort(() => Math.random() - 0.5);
    const f = facadeQueue[facadeQueue.length - 1];
    if (f.L > room) return room < 5 ? makeSpacer(side, frontZ, room) : makeGap(side, frontZ, room);
  }
  return !lastWasGap[side] && Math.random() < 0.2 ? makeGap(side, frontZ) : makeBuilding(side, frontZ);
}
function disposeBuilding(b) { scene.remove(b); b.traverse(o => { if (o.userData.own && o.geometry) o.geometry.dispose(); }); }
function fillBuildings() {
  if (!facadesReady) return;
  for (const r of regions) disposeBuilding(r.group);
  regions.length = 0;
  for (const side of [-1, 1]) {
    for (const b of buildings[side]) disposeBuilding(b);
    buildings[side] = [];
    lastWasGap[side] = true;
    let z = 40 + rnd(0, 10);
    while (z > -300) { const b = makeNext(side, z); z -= b.userData.len; }
  }
}
function updateBuildings(dz) {
  for (let i = regions.length - 1; i >= 0; i--) {
    const r = regions[i];
    r.front += dz; r.back += dz; r.group.position.z += dz;
    if (r.back > 40) { disposeBuilding(r.group); regions.splice(i, 1); }
  }
  for (const side of [-1, 1]) {
    const list = buildings[side];
    let backZ = Infinity;
    for (const b of list) { b.position.z += dz; backZ = Math.min(backZ, b.position.z - b.userData.len / 2); }
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      if (b.position.z - b.userData.len / 2 > 30) {
        disposeBuilding(b); list.splice(i, 1);
        const nb = makeNext(side, backZ);
        backZ = nb.position.z - nb.userData.len / 2;
      }
    }
  }
}

// петербургские фонари
const ironMat = new THREE.MeshStandardMaterial({ color: 0x1f2522, roughness: 0.5, metalness: 0.6 });
const globeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1d0, emissiveIntensity: 0.6, roughness: 0.2 });
const lampTemplate = (() => {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.8, 12), ironMat); base.position.y = 0.4; g.add(base);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 5.6, 12), ironMat); post.position.y = 3.2; g.add(post);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 8, 16), ironMat); ring.rotation.x = Math.PI / 2; ring.position.y = 4.2; g.add(ring);
  for (const d of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.035, 6, 16, Math.PI / 2), ironMat);
    arm.position.set(d * 0.0, 5.55, 0); arm.rotation.y = d < 0 ? Math.PI : 0; g.add(arm);
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), globeMat);
    globe.position.set(d * 0.45, 5.75, 0); g.add(globe);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.18, 12), ironMat);
    cap.position.set(d * 0.45, 6.02, 0); g.add(cap);
  }
  return shadowy(g);
})();
const lamps = [];
for (let z = 30, i = 0; z > -230; z -= 30, i++) for (const s of [-1, 1]) {
  const l = lampTemplate.clone();
  l.position.set(s * (ROAD_HALF + 0.75), 0.18, z - (s > 0 ? 15 : 0));
  scene.add(l); lamps.push(l);
}
const LAMP_SPAN = 30 * Math.ceil(260 / 30);
function updateLamps(dz) { for (const l of lamps) { l.position.z += dz; if (l.position.z > 30) l.position.z -= LAMP_SPAN; } }

// ------------------------------------------------------------ курьер на жёлтом электромопеде
// Иерархия: player → body (рыскание при дрифте, крен в повороте, падение)
//          → pitch (шарнир у заднего колеса — «вилли») → bike (мопед + водитель)
const mYellow = new THREE.MeshPhysicalMaterial({ color: 0xf5c400, roughness: 0.32, metalness: 0.15, clearcoat: 0.9 });
const mBlack  = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.6 });
const mTyre   = new THREE.MeshStandardMaterial({ color: 0x0f0f10, roughness: 0.92 });
const mSteel  = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.3, metalness: 1 });
const mLamp   = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3cf, emissiveIntensity: 1.5 });
const mTail   = new THREE.MeshStandardMaterial({ color: 0x990000, emissive: 0xff1a1a, emissiveIntensity: 1.2 });
const mCoat   = new THREE.MeshStandardMaterial({ color: 0xf2bf00, roughness: 0.75 });
const mStripe = new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.3, metalness: 0.5, emissive: 0x222222 });
const mPants  = new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.85 });
const mShoe   = new THREE.MeshStandardMaterial({ color: 0xf0f0f0, roughness: 0.6 });
const mSkin   = new THREE.MeshStandardMaterial({ color: 0xd9a888, roughness: 0.8 });
const mBox    = new THREE.MeshStandardMaterial({ map: photo('motobox'), roughness: 0.5 });   // короб — из фото пользователя

const V = (x, y, z) => new THREE.Vector3(x, y, z);
function part(geo, mat) { const m = new THREE.Mesh(geo, mat); m.castShadow = true; return m; }
function box(w, h, d, mat) { return part(new THREE.BoxGeometry(w, h, d), mat); }
function rod(a, b, r, mat) {                    // стержень между двумя точками
  const v = new THREE.Vector3().subVectors(b, a);
  const m = part(new THREE.CylinderGeometry(r, r, v.length(), 10), mat);
  m.position.copy(a).addScaledVector(v, 0.5);
  m.quaternion.setFromUnitVectors(V(0, 1, 0), v.normalize());
  return m;
}
function limb(len, rTop, rBot, mat) {           // цилиндр, свисающий от шарнира
  const g = new THREE.Group();
  const m = part(new THREE.CylinderGeometry(rTop, rBot, len, 12), mat);
  m.position.y = -len / 2;
  g.add(m);
  return g;
}
function makeWheel() {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  spin.rotation.y = Math.PI / 2;                // диск в плоскости YZ, ось — X
  g.add(spin);
  spin.add(part(new THREE.TorusGeometry(0.265, 0.06, 12, 32), mTyre));
  spin.add(part(new THREE.TorusGeometry(0.205, 0.018, 8, 32), mSteel));
  for (let i = 0; i < 9; i++) { const s = box(0.012, 0.4, 0.012, mSteel); s.rotation.z = i * Math.PI / 9; spin.add(s); }
  const hub = part(new THREE.CylinderGeometry(0.055, 0.055, 0.1, 12), mBlack); hub.rotation.x = Math.PI / 2; spin.add(hub);
  return { g, spin };
}

const player = new THREE.Group();
scene.add(player);
const body = new THREE.Group();
player.add(body);
const pitch = new THREE.Group();
pitch.position.z = 0.62;
body.add(pitch);
const bike = new THREE.Group();
bike.position.z = -0.62;
pitch.add(bike);

const wheelF = makeWheel(), wheelR = makeWheel();
wheelF.g.position.set(0, 0.32, -0.62); wheelR.g.position.set(0, 0.32, 0.62);
bike.add(wheelF.g, wheelR.g);
// вилка, рулевая колонка, руль с зеркалами
for (const x of [-0.07, 0.07]) bike.add(rod(V(x, 0.98, -0.5), V(x, 0.32, -0.62), 0.024, mSteel));
const steerHead = part(new THREE.CylinderGeometry(0.065, 0.065, 0.24, 12), mYellow);
steerHead.position.set(0, 0.98, -0.5); steerHead.rotation.x = -0.2; bike.add(steerHead);
bike.add(rod(V(0, 1.0, -0.5), V(0, 1.12, -0.44), 0.025, mBlack));
const bar = part(new THREE.CylinderGeometry(0.018, 0.018, 0.66, 8), mBlack);
bar.rotation.z = Math.PI / 2; bar.position.set(0, 1.12, -0.44); bike.add(bar);
for (const s of [-1, 1]) {
  bike.add(rod(V(s * 0.2, 1.12, -0.44), V(s * 0.26, 1.32, -0.42), 0.008, mBlack));
  const mirror = box(0.09, 0.055, 0.02, mBlack); mirror.position.set(s * 0.26, 1.34, -0.42); bike.add(mirror);
}
// фара и проволочная корзина спереди
const lamp = part(new THREE.CylinderGeometry(0.06, 0.07, 0.06, 14), mLamp);
lamp.rotation.x = Math.PI / 2; lamp.position.set(0, 0.9, -0.6); bike.add(lamp);
const basket = new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.BoxGeometry(0.42, 0.2, 0.3, 6, 2, 4)),
  new THREE.LineBasicMaterial({ color: 0x111111 }));
basket.position.set(0, 0.84, -0.82); bike.add(basket);
for (const s of [-1, 1]) bike.add(rod(V(s * 0.07, 0.6, -0.6), V(s * 0.15, 0.74, -0.8), 0.01, mBlack));
// жёлтый корпус, площадка для ног, сиденье
bike.add(rod(V(0, 0.92, -0.48), V(0, 0.42, -0.15), 0.065, mYellow));
const deck = box(0.3, 0.07, 0.5, mBlack); deck.position.set(0, 0.36, -0.05); bike.add(deck);
const shell = box(0.26, 0.34, 0.62, mYellow); shell.position.set(0, 0.6, 0.32); shell.rotation.x = 0.12; bike.add(shell);
const seat = box(0.25, 0.09, 0.5, mBlack); seat.position.set(0, 0.82, 0.2); bike.add(seat);
for (const s of [-1, 1]) bike.add(rod(V(s * 0.1, 0.45, 0.15), V(s * 0.1, 0.32, 0.62), 0.03, mBlack));
// багажник, крыло, термокороб и стоп-сигнал
const fender = box(0.13, 0.05, 0.42, mYellow); fender.position.set(0, 0.63, 0.66); bike.add(fender);
const rack = box(0.4, 0.03, 0.42, mBlack); rack.position.set(0, 0.87, 0.68); bike.add(rack);
for (const s of [-1, 1]) bike.add(rod(V(s * 0.18, 0.87, 0.86), V(s * 0.11, 0.32, 0.62), 0.014, mBlack));
const crate = part(new THREE.BoxGeometry(0.5, 0.46, 0.46), [mBox, mBox, mYellow, mBlack, mBox, mYellow]);
crate.position.set(0, 1.12, 0.68); bike.add(crate);
const lid = box(0.53, 0.04, 0.49, mYellow); lid.position.set(0, 1.36, 0.68); bike.add(lid);
const tailLight = box(0.18, 0.05, 0.03, mTail); tailLight.position.set(0, 0.68, 0.89); bike.add(tailLight);

// водитель: жёлтая куртка с капюшоном и светоотражающими полосами, тёмные брюки, белые кроссовки
const rig = {};
const hips = new THREE.Group();
hips.position.set(0, 0.9, 0.18);
bike.add(hips);
for (const s of [-1, 1]) {
  const thigh = limb(0.42, 0.085, 0.07, mPants); thigh.position.x = s * 0.11; thigh.rotation.x = 1.4; hips.add(thigh);
  const shin = limb(0.42, 0.065, 0.05, mPants); shin.position.y = -0.42; shin.rotation.x = -1.25; thigh.add(shin);
  const knee = part(new THREE.SphereGeometry(0.07, 10, 8), mPants); shin.add(knee);
  const shoe = box(0.11, 0.09, 0.27, mShoe); shoe.position.set(0, -0.44, -0.07); shin.add(shoe);
}
const torso = new THREE.Group();
torso.rotation.x = -0.32;
hips.add(torso);
const coat = part(new THREE.LatheGeometry([[0.2, -0.05], [0.23, 0.1], [0.22, 0.3], [0.215, 0.45], [0.19, 0.55], [0.11, 0.62], [0.001, 0.635]]
  .map(([r, y]) => new THREE.Vector2(r, y)), 22), mCoat);
coat.scale.z = 0.78; torso.add(coat);
for (const y of [0.22, 0.3]) {
  const band = part(new THREE.CylinderGeometry(0.224, 0.224, 0.035, 22, 1, true), mStripe);
  band.scale.z = 0.79; band.position.y = y; torso.add(band);
}
const head = new THREE.Group();
head.position.y = 0.73;
torso.add(head);
const hood = part(new THREE.SphereGeometry(0.155, 22, 16), mCoat);
hood.scale.set(1, 1.15, 1.08); head.add(hood);
const face = new THREE.Mesh(new THREE.CircleGeometry(0.085, 18), mSkin);
face.position.set(0, -0.01, -0.158); face.rotation.y = Math.PI; head.add(face);
for (const s of [-1, 1]) {
  const side = s < 0 ? 'L' : 'R';
  const arm = limb(0.3, 0.072, 0.062, mCoat); arm.position.set(s * 0.24, 0.5, 0); arm.rotation.set(1.55, 0, s * 0.06); torso.add(arm);
  const band = part(new THREE.CylinderGeometry(0.074, 0.072, 0.045, 12), mStripe); band.position.y = -0.18; arm.add(band);
  const fore = limb(0.28, 0.06, 0.05, mCoat); fore.position.y = -0.3; fore.rotation.x = -0.35; arm.add(fore);
  const glove = part(new THREE.SphereGeometry(0.05, 10, 8), mBlack); glove.position.y = -0.3; fore.add(glove);
  rig['arm' + side] = arm;
}
Object.assign(rig, { torso, head });

// --- следы шин на асфальте (дрифт)
const SKID_N = 700;
const skidMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x070707, transparent: true, opacity: 0.78, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
  SKID_N);
skidMesh.frustumCulled = false;
scene.add(skidMesh);
const skids = [];                 // {x, z, len, ang}
let skidHead = 0;
const skidPrev = [null, null];    // предыдущая точка заднего и переднего колеса
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = V(0, 1, 0);
function clearSkids() {
  skids.length = 0; skidHead = 0; skidPrev[0] = skidPrev[1] = null;
  _m.makeScale(0, 0, 0);
  for (let i = 0; i < SKID_N; i++) skidMesh.setMatrixAt(i, _m);
  skidMesh.instanceMatrix.needsUpdate = true;
}
function addSkid(k, x, z, width) {
  const p = skidPrev[k];
  skidPrev[k] = { x, z };
  if (!p) return;
  const dx = x - p.x, dz = z - p.z, len = Math.hypot(dx, dz);
  if (len < 0.02) return;
  const rec = { x: (x + p.x) / 2, z: (z + p.z) / 2, len: len + 0.06, ang: Math.atan2(dx, dz), w: width, i: skidHead };
  skids.push(rec);
  skidHead = (skidHead + 1) % SKID_N;
  if (skids.length > SKID_N) skids.shift();
}
function updateSkids(dz) {
  for (const p of skidPrev) if (p) p.z += dz;
  for (let n = skids.length - 1; n >= 0; n--) {
    const r = skids[n];
    r.z += dz;
    if (r.z > 25) { _m.makeScale(0, 0, 0); skidMesh.setMatrixAt(r.i, _m); skids.splice(n, 1); continue; }
    _q.setFromAxisAngle(_up, r.ang);
    _m.compose(_p.set(r.x, 0.025, r.z), _q, _s.set(r.w, 1, r.len));
    skidMesh.setMatrixAt(r.i, _m);
  }
  skidMesh.instanceMatrix.needsUpdate = true;
}
clearSkids();

const blobTex = canvasTex(64, 64, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  r.addColorStop(0, 'rgba(0,0,0,.55)'); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, w, h);
});
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.0), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2;
shadow.position.y = 0.02;
scene.add(shadow);

// пыль из-под ног при подкате
const dustTex = canvasTex(64, 64, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  r.addColorStop(0, 'rgba(200,190,175,.7)'); r.addColorStop(1, 'rgba(200,190,175,0)');
  g.fillStyle = r; g.fillRect(0, 0, w, h);
});
const dust = [];
for (let i = 0; i < 40; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, transparent: true, depthWrite: false, opacity: 0 }));
  s.visible = false; scene.add(s);
  dust.push({ s, life: 0, vx: 0, vy: 0, vz: 0 });
}
let dustIdx = 0;
function emitDust(x, z) {
  const d = dust[dustIdx++ % dust.length];
  d.life = 0.55;
  d.s.position.set(x + rnd(-0.3, 0.3), 0.15, z !== undefined ? z + rnd(-0.2, 0.2) : rnd(-0.9, -0.2));
  d.vx = rnd(-1.2, 1.2); d.vy = rnd(0.4, 1.4); d.vz = rnd(4, 8);
  d.s.visible = true;
}
function updateDust(dt) {
  for (const d of dust) {
    if (d.life <= 0) continue;
    d.life -= dt;
    d.s.position.x += d.vx * dt; d.s.position.y += d.vy * dt; d.s.position.z += d.vz * dt;
    const k = 1 - d.life / 0.55;
    d.s.scale.setScalar(0.4 + k * 1.2);
    d.s.material.opacity = 0.75 * (1 - k);
    if (d.life <= 0) d.s.visible = false;
  }
}

// ------------------------------------------------------------ материалы транспорта
const paintCache = {};
function paint(color) {
  return paintCache[color] || (paintCache[color] = new THREE.MeshPhysicalMaterial({
    color, metalness: 0.12, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.7,
  }));
}
const glassMat  = new THREE.MeshPhysicalMaterial({ color: 0x0a1015, metalness: 0.2, roughness: 0.04, clearcoat: 1, envMapIntensity: 1.8 });
const tyreMat   = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92 });
const rimMat    = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 1, roughness: 0.28 });
const trimMat   = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.55, metalness: 0.2 });
const headMat   = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4d8, emissiveIntensity: 1.6, roughness: 0.1 });
const tailMat   = new THREE.MeshStandardMaterial({ color: 0x8a0d0d, emissive: 0xc01010, emissiveIntensity: 0.8, roughness: 0.2 });
const plateTex  = canvasTex(256, 56, (g, w, h) => {
  g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#111'; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4);
  g.fillStyle = '#111'; g.font = 'bold 38px Arial'; g.textBaseline = 'middle';
  g.fillText('А 178 МР', 14, h / 2 + 2);
  g.font = 'bold 22px Arial'; g.fillText('78', 205, h / 2 - 6);
  g.fillStyle = '#1b4fa0'; g.fillRect(200, 38, 44, 10);
});
const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.4 });

// Кузов по боковому профилю (x — вдоль машины, вперёд = +x) с вырезанными арками колёс
function bodyShape(L, wb, r, y0, top) {
  const s = new THREE.Shape();
  s.moveTo(-L / 2, y0);
  s.lineTo(-wb / 2 - r, y0); s.absarc(-wb / 2, y0, r, Math.PI, 0, true);
  s.lineTo(wb / 2 - r, y0);  s.absarc(wb / 2, y0, r, Math.PI, 0, true);
  s.lineTo(L / 2, y0);
  for (const [x, y] of top) s.lineTo(x, y);
  s.closePath();
  return s;
}
function polyShape(pts) { return new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))); }
// Выдавливание профиля на ширину машины и поворот так, чтобы перед смотрел на игрока (+z)
function extrude(shape, width, bevel = 0.06) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.01, width - bevel * 2), bevelEnabled: true,
    bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 14 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}
function addWheels(g, W, wb, rw, inset = 0.16) {
  const tyre = new THREE.CylinderGeometry(rw, rw, 0.26, 24).rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(rw * 0.6, rw * 0.6, 0.27, 18).rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(rw * 0.18, rw * 0.18, 0.29, 10).rotateZ(Math.PI / 2);
  for (const x of [-1, 1]) for (const z of [-wb / 2, wb / 2]) {
    const t = new THREE.Mesh(tyre, tyreMat); t.position.set(x * (W / 2 - inset), rw, z); g.add(t);
    const m = new THREE.Mesh(rim, rimMat); m.position.copy(t.position); g.add(m);
    const h = new THREE.Mesh(hub, trimMat); h.position.copy(t.position); g.add(h);
  }
}
function addLights(g, W, L, yFront, yRear, zFrontInset = 0.06) {
  for (const x of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.12), headMat);
    hl.position.set(x * (W / 2 - 0.32), yFront, L / 2 - zFrontInset); g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.1), tailMat);
    tl.position.set(x * (W / 2 - 0.3), yRear, -L / 2 + 0.05); g.add(tl);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.1), trimMat);
    mirror.position.set(x * (W / 2 + 0.08), yFront + 0.35, L / 2 - 1.7); g.add(mirror);
  }
  const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.4, 0.16, 0.08), trimMat);
  grille.position.set(0, yFront - 0.12, L / 2 - 0.02); g.add(grille);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.11, 0.03), plateMat);
  plate.position.set(0, yFront - 0.32, L / 2 + 0.03); g.add(plate);
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(W - 0.1, 0.16, 0.14), trimMat);
  bumper.position.set(0, 0.4, L / 2 + 0.0); g.add(bumper);
}

// Модели легковых машин: длина, ширина, база, радиус колеса, профиль кузова и стёкол
const CAR_MODELS = {
  sedan: { L: 4.5, W: 1.78, wb: 2.65, rw: 0.32, jump: 1.2,
    top: [[2.3, 0.5], [2.3, 0.72], [2.1, 0.86], [0.95, 0.98], [-1.5, 1.0], [-2.22, 0.95], [-2.32, 0.7], [-2.3, 0.45]],
    glass: [[0.98, 0.95], [0.12, 1.42], [-0.95, 1.44], [-1.62, 0.98]], roof: [0.08, -0.92, 1.43],
    colors: [0x111214, 0xe9e9e9, 0x8f969e, 0x7a1418, 0x1d3f7a, 0x3b3f44, 0x5c4a3a] },
  hatch: { L: 4.0, W: 1.74, wb: 2.5, rw: 0.31, jump: 1.25,
    top: [[2.05, 0.5], [2.05, 0.72], [1.85, 0.88], [0.78, 0.98], [-1.72, 1.02], [-2.02, 0.96], [-2.05, 0.45]],
    glass: [[0.8, 0.95], [-0.02, 1.45], [-1.62, 1.46], [-1.9, 1.0]], roof: [-0.05, -1.6, 1.44],
    colors: [0xd23a2a, 0xe9e9e9, 0x2f6fb0, 0x8f969e, 0x2d5b3a] },
  taxi: { L: 4.5, W: 1.78, wb: 2.65, rw: 0.32, jump: 1.2, taxi: true,
    top: [[2.3, 0.5], [2.3, 0.72], [2.1, 0.86], [0.95, 0.98], [-1.5, 1.0], [-2.22, 0.95], [-2.32, 0.7], [-2.3, 0.45]],
    glass: [[0.98, 0.95], [0.12, 1.42], [-0.95, 1.44], [-1.62, 0.98]], roof: [0.08, -0.92, 1.43],
    colors: [0xf2c200] },
  suv: { L: 4.65, W: 1.9, wb: 2.75, rw: 0.38, jump: 1.45,
    top: [[2.32, 0.55], [2.34, 0.88], [2.12, 1.06], [1.0, 1.14], [-2.02, 1.17], [-2.32, 1.1], [-2.34, 0.55]],
    glass: [[1.02, 1.1], [0.32, 1.64], [-1.98, 1.66], [-2.22, 1.14]], roof: [0.28, -1.98, 1.65],
    colors: [0x111214, 0xe9e9e9, 0x4a5056, 0x23324a] },
  van: { L: 5.9, W: 2.05, wb: 3.45, rw: 0.36, jump: Infinity,     // маршрутка — не перепрыгнуть
    top: [[2.95, 0.55], [2.98, 0.88], [2.62, 1.15], [-2.92, 1.2], [-2.95, 0.55]],
    glass: [[2.58, 1.12], [1.86, 2.08], [-2.88, 2.08], [-2.88, 1.15]],
    shell: [[1.92, 2.0], [1.7, 2.5], [-2.9, 2.52], [-2.9, 2.0]],
    colors: [0xf0f0ee, 0xf2c200] },
};
const carTemplates = {};
function carTemplate(type) {
  if (carTemplates[type]) return carTemplates[type];
  const M = CAR_MODELS[type];
  const g = new THREE.Group();
  const P = paint(M.colors[0]);
  const body = new THREE.Mesh(extrude(bodyShape(M.L, M.wb, M.rw + 0.05, M.rw, M.top), M.W, 0.08), P);
  body.userData.paint = true; g.add(body);
  const glass = new THREE.Mesh(extrude(polyShape(M.glass), M.W - 0.2, 0.05), glassMat); g.add(glass);
  if (M.roof) {
    const [z1, z2, y] = M.roof;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(M.W - 0.26, 0.06, z1 - z2), P);
    roof.position.set(0, y + 0.02, (z1 + z2) / 2); roof.userData.paint = true; g.add(roof);
    // стойки между окнами
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(M.W - 0.16, 0.42, 0.1), P);
    pillar.position.set(0, (y + M.glass[0][1]) / 2 + 0.03, (z1 + z2) / 2 + 0.05); pillar.userData.paint = true; g.add(pillar);
  }
  if (M.shell) {
    const shell = new THREE.Mesh(extrude(polyShape(M.shell), M.W, 0.08), P); shell.userData.paint = true; g.add(shell);
    for (let z = -2.6; z < 1.4; z += 1.15) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(M.W - 0.12, 0.95, 0.12), P);
      p.position.set(0, 1.6, z); p.userData.paint = true; g.add(p);
    }
  }
  if (M.taxi) {
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.2, 0.24), new THREE.MeshStandardMaterial({ map: canvasTex(128, 48, (c, w, h) => {
      c.fillStyle = '#f2c200'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#111'; for (let i = 0; i < 8; i++) c.fillRect(i * 16 + (i % 2 ? 8 : 0), 0, 8, 8);
      c.font = 'bold 26px Arial'; c.textAlign = 'center'; c.fillText('ТАКСИ', w / 2, 38);
    }), emissive: 0x332200 }));
    sign.position.set(0, M.roof[2] + 0.15, -0.4); g.add(sign);
  }
  addWheels(g, M.W, M.wb, M.rw);
  addLights(g, M.W, M.L, M.top[1][1] - 0.02, M.top[M.top.length - 2][1] - 0.15);
  shadowy(g);
  return (carTemplates[type] = g);
}
function makeCar(type) {
  const M = CAR_MODELS[type];
  const g = carTemplate(type).clone();
  const P = paint(pick(M.colors));
  g.traverse(o => { if (o.userData.paint) o.material = P; });
  return { mesh: g, kind: 'vehicle', w: M.W, len: M.L, jumpH: M.jump, vehicle: true };
}

// автобус
const busSideTex = canvasTex(1024, 256, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  const grd = g.createLinearGradient(0, h * 0.18, 0, h * 0.62);
  grd.addColorStop(0, '#2c3a45'); grd.addColorStop(0.5, '#101820'); grd.addColorStop(1, '#1c2a33');
  g.fillStyle = grd; g.fillRect(0, h * 0.18, w, h * 0.44);
  g.fillStyle = '#ffffff'; for (let x = 0; x < w; x += 128) g.fillRect(x, h * 0.18, 8, h * 0.44);
  g.fillStyle = 'rgba(0,0,0,.25)'; for (const x of [150, 560, 900]) g.fillRect(x, h * 0.2, 70, h * 0.78);
});
const busFrontTex = canvasTex(256, 320, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#111'; g.fillRect(14, 8, w - 28, 34);
  g.fillStyle = '#ffae00'; g.font = 'bold 24px Arial'; g.textAlign = 'center'; g.fillText('7  НЕВСКИЙ ПР.', w / 2, 33);
  const grd = g.createLinearGradient(0, 50, 0, 210);
  grd.addColorStop(0, '#3a4a58'); grd.addColorStop(1, '#0d151c');
  g.fillStyle = grd; g.fillRect(10, 50, w - 20, 160);
  g.fillStyle = '#222'; g.fillRect(40, 260, w - 80, 26);
  g.fillStyle = '#fff6d8'; g.fillRect(16, 240, 40, 16); g.fillRect(w - 56, 240, 40, 16);
});
const BUS_COLORS = [0x2b8a4b, 0x1f6fb5, 0xd8a400];
const TROLLEY_COLORS = [0x1f6fb5, 0xf2c200, 0x2b8a4b];
function makeBus(trolley = false) {
  const g = new THREE.Group();
  const W = 2.55, L = 12, H = 3.0;
  const col = pick(trolley ? TROLLEY_COLORS : BUS_COLORS);
  if (trolley) {
    // троллейбус: две штанги от крыши к контактной сети
    const a = 0.82, len = 5;
    for (const x of [-0.35, 0.35]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, len, 6), trimMat);
      pole.rotation.x = -a;
      pole.position.set(x, H + 0.25 + Math.cos(a) * len / 2, -L / 2 + 4 - Math.sin(a) * len / 2);
      g.add(pole);
    }
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.3, 1.4), trimMat);
    base.position.set(0, H + 0.1, -L / 2 + 4); g.add(base);
  }
  const side = new THREE.MeshPhysicalMaterial({ map: busSideTex, color: col, roughness: 0.35, clearcoat: 1 });
  const front = new THREE.MeshPhysicalMaterial({ map: busFrontTex, color: col, roughness: 0.3, clearcoat: 1 });
  const roof = new THREE.MeshStandardMaterial({ color: 0xdcdcdc, roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H - 0.35, L), [side, side, roof, trimMat, front, side]);
  body.position.y = 0.35 + (H - 0.35) / 2; g.add(body);
  const shield = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.25, 1.4), glassMat);
  shield.position.set(0, 2.05, L / 2 + 0.01); g.add(shield);
  const ac = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.25, 2.6), roof); ac.position.set(0, H + 0.12, -1); g.add(ac);
  addWheels(g, W, 6.2, 0.5, 0.2);
  shadowy(g);
  return { mesh: g, kind: 'vehicle', w: W, len: L, jumpH: Infinity, vehicle: true };
}

// трамваи — перед из фото пользователя
const TRAMS = [
  { front: 'tram1', body: '#ece2c9', stripe: '#2f9d93' },
  { front: 'tram2', body: '#ece2c9', stripe: '#2f9d93' },
  { front: 'tram3', body: '#d3242b', stripe: '#1c1c1c' },
].map(t => ({
  front: new THREE.MeshBasicMaterial({ map: photo(t.front), toneMapped: false }),
  side: new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 1, map: canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = t.body; g.fillRect(0, 0, w, h);
    const grd = g.createLinearGradient(0, h * 0.16, 0, h * 0.6);
    grd.addColorStop(0, '#3b4b58'); grd.addColorStop(0.5, '#121b22'); grd.addColorStop(1, '#25333d');
    for (let x = 16; x < w - 50; x += 100) { g.fillStyle = grd; g.fillRect(x, h * 0.16, 82, h * 0.44); }
    g.fillStyle = t.stripe; g.fillRect(0, h * 0.7, w, h * 0.14);
    g.fillStyle = 'rgba(0,0,0,.3)'; for (const x of [240, 660]) g.fillRect(x, h * 0.14, 64, h * 0.84);
  }) }),
}));
const tramRoof = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.5, metalness: 0.4 });
const pantoMat = new THREE.MeshStandardMaterial({ color: 0xd62a20, roughness: 0.4 });
const TRAM_H = 3.4;
function makeTram() {
  const v = pick(TRAMS);
  const g = new THREE.Group();
  const W = 2.5, L = 13, H = TRAM_H - 0.35;
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, L), [v.side, v.side, tramRoof, tramRoof, v.front, v.side]);
  body.position.y = 0.35 + H / 2; g.add(body);
  for (const z of [-4, 4]) {
    const bogie = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.45, 2.4), trimMat);
    bogie.position.set(0, 0.25, z); g.add(bogie);
  }
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.3, 3), tramRoof); box.position.set(0, TRAM_H + 0.15, -1); g.add(box);
  const p1 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.0, 6).rotateX(Math.PI / 2), pantoMat);
  p1.position.set(0, TRAM_H + 0.95, 0.6); p1.rotation.x = 0.8; g.add(p1);
  const p2 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.05), pantoMat);
  p2.position.set(0, TRAM_H + 1.7, 0.0); g.add(p2);
  shadowy(g);
  return { mesh: g, kind: 'vehicle', w: W, len: L, jumpH: Infinity, vehicle: true };
}

// дорожные работы
const stripeTex = canvasTex(256, 64, (g, w, h) => {
  g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#d8232a';
  for (let x = -h; x < w + h; x += 48) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 24, h); g.lineTo(x + 24 + h, 0); g.lineTo(x + h, 0); g.fill(); }
});
const signTex = canvasTex(256, 96, (g, w, h) => {
  g.fillStyle = '#ffd21f'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#1d1d1f'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
  g.font = 'bold 54px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('РЕМОНТ', w / 2, h / 2 + 2);
});
const stripeMat = new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.45 });
const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.5 });
const metalMat = new THREE.MeshStandardMaterial({ color: 0x6a6f75, roughness: 0.4, metalness: 0.8 });
const plasticRed = new THREE.MeshStandardMaterial({ color: 0xc81e1e, roughness: 0.5 });

function makeLow() {
  const g = new THREE.Group();
  // пластиковые блоки-ограждения
  for (const x of [-0.56, 0.56]) {
    const block = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.7, 0.42), x < 0 ? plasticRed : new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 }));
    block.position.set(x, 0.35, 0); g.add(block);
  }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.24, 0.08), stripeMat);
  bar.position.set(0, 0.85, 0); g.add(bar);
  for (const x of [-1.0, 1.0]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.3, 0.06), metalMat); post.position.set(x, 0.75, 0); g.add(post);
  }
  shadowy(g);
  return { mesh: g, kind: 'low', w: 2.2, len: 0.5, vehicle: false };
}
function makeOver() {
  const g = new THREE.Group();
  const sign = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.75, 0.12), [metalMat, metalMat, metalMat, metalMat, signMat, metalMat]);
  sign.position.y = OVER_Y + 0.5; g.add(sign);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.3, 10).rotateZ(Math.PI / 2), stripeMat);
  bar.position.y = OVER_Y + 0.05; g.add(bar);
  for (const x of [-1.12, 1.12]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, OVER_Y + 0.9, 8), metalMat);
    post.position.set(x, (OVER_Y + 0.9) / 2, 0); g.add(post);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.7), plasticRed);
    foot.position.set(x, 0.06, 0); g.add(foot);
  }
  shadowy(g);
  return { mesh: g, kind: 'over', w: 2.3, len: 0.4, vehicle: false };
}

// заказы
const orderTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#ffd21f'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#1d1d1f'; g.lineWidth = 9;
  g.beginPath();
  for (let a = 0; a < Math.PI * 5; a += 0.1) {
    const r = 4 + a * 3.4;
    const x = w / 2 + Math.cos(a) * r, y = h / 2 + Math.sin(a) * r;
    a === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
  }
  g.stroke();
});
const orderMat = new THREE.MeshStandardMaterial({ map: orderTex, emissive: 0x4a3400, roughness: 0.5 });
const orderGeo = new THREE.BoxGeometry(0.6, 0.6, 0.6);

// ------------------------------------------------------------ звук (Web Audio, без файлов)
let actx = null;
function audio() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; } }
  if (actx && actx.state === 'suspended') actx.resume();
  return actx;
}
function beep(freq, dur, type = 'square', vol = 0.08, slide = 0) {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, a.currentTime);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, a.currentTime + dur);
  g.gain.setValueAtTime(vol, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
  o.connect(g).connect(a.destination);
  o.start(); o.stop(a.currentTime + dur);
}
function noiseBurst(dur, vol, filterFreq) {
  const a = audio(); if (!a) return;
  const len = a.sampleRate * dur, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
  const s = a.createBufferSource(), g = a.createGain(), f = a.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = filterFreq;
  g.gain.value = vol; s.buffer = buf; s.connect(f).connect(g).connect(a.destination); s.start();
}
const sfx = {
  order: () => { beep(880, 0.08, 'square', 0.05); setTimeout(() => beep(1320, 0.1, 'square', 0.05), 60); },
  jump:  () => beep(300, 0.18, 'triangle', 0.1, 2.2),
  slide: () => noiseBurst(0.45, 0.25, 900),
  horn:  () => { beep(392, 0.28, 'square', 0.035); beep(494, 0.28, 'square', 0.035); },
  crash: () => { noiseBurst(0.5, 0.4, 3000); beep(120, 0.4, 'sawtooth', 0.12, 0.4); },
};

// ------------------------------------------------------------ состояние игры
const $ = id => document.getElementById(id);
const ui = { score: $('score'), orders: $('orders'), pause: $('pauseNote') };
$('menuImg').src = A.moto_menu.src;

let state = 'menu';             // menu | play | pause | dying | over
let obstacles = [], orders = [];
let speed, distance, orderCount, elapsed, nextRowAt, dieTimer;
let lane, px, py, vy, slideT, runT, shake;
let visualX = LANES[1], visualVX = 0;
const LANE_VISUAL_RESPONSE = 20;
let wheelieT = 0, driftT = 0, driftDir = 1, lastDir = 0, stunt = 0;
const WHEELIE_TIME = 1.3, DRIFT_TIME = 1.0;
let camOff = 0;

function clearWorld() {
  for (const o of obstacles) scene.remove(o.mesh);
  for (const c of orders) scene.remove(c.mesh);
  obstacles = []; orders = [];
}
function reset() {
  clearWorld();
  fillBuildings();
  speed = START_SPEED; distance = 0; orderCount = 0; elapsed = 0; nextRowAt = 40;
  landmarkIdx = 0; nextLandmarkAt = 60;
  lane = 1; px = LANES[1]; py = 0; vy = 0; slideT = 0; runT = 0; shake = 0;
  visualX = px; visualVX = 0;
  body.rotation.set(0, 0, 0); body.position.set(0, 0, 0); pitch.rotation.x = 0;
  wheelieT = 0; driftT = 0; lastDir = 0; stunt = 0;
  clearSkids();
  for (let z = -115; z > SPAWN_Z; z -= 36) spawnRow(z);
}

// Встречный транспорт едет быстрее статичных объектов — проверяем, не «проедет» ли он сквозь них
function laneFreeForVehicle(l, z, len) {
  const statics = obstacles.filter(o => o.lane === l).concat(orders.filter(c => c.lane === l).map(c => ({ mesh: c.mesh, len: 0.6, vehicle: false })));
  for (const o of statics) {
    const gap = o.mesh.position.z - z;
    const need = len / 2 + o.len / 2 + 1.5;
    if (Math.abs(gap) < need) return false;
    if (!o.vehicle && gap > 0 && o.mesh.position.z + speed * ((gap - need) / ONCOMING) < 8) return false;
  }
  return true;
}

function addObstacle(o, l, z) {
  o.lane = l;
  o.mesh.position.set(LANES[l], 0, z);
  o.honked = false;
  scene.add(o.mesh);
  obstacles.push(o);
}

// больше трамваев, троллейбусов и машин; дорожных работ — мало
const VEHICLE_TABLE = [['sedan', 9], ['hatch', 6], ['taxi', 7], ['suv', 5], ['van', 4], ['bus', 20], ['trolley', 22], ['tram', 27]];
const VEHICLE_SUM = VEHICLE_TABLE.reduce((s, v) => s + v[1], 0);
const VEHICLE_LEN = { sedan: 4.5, hatch: 4.0, taxi: 4.5, suv: 4.65, van: 5.9, bus: 12, trolley: 12, tram: 13 };
function pickVehicle() {
  let r = Math.random() * VEHICLE_SUM;
  for (const [t, w] of VEHICLE_TABLE) { if ((r -= w) < 0) return t; }
  return 'sedan';
}
function makeVehicle(t) { return t === 'tram' ? makeTram() : t === 'bus' ? makeBus() : t === 'trolley' ? makeBus(true) : makeCar(t); }

function spawnRow(z) {
  const hard = Math.min(1, elapsed / 150);
  const lanes = [0, 1, 2].sort(() => Math.random() - 0.5);
  const n = Math.random() < 0.45 + hard * 0.35 ? 2 : 1;      // максимум 2 полосы — одна всегда свободна
  for (let i = 0; i < n; i++) {
    const l = lanes[i];
    let o = null;
    if (Math.random() < 0.95) {        // 95% — транспорт, 5% — дорожные работы
      let t = pickVehicle();
      if (!laneFreeForVehicle(l, z, VEHICLE_LEN[t])) t = 'hatch';
      if (laneFreeForVehicle(l, z, VEHICLE_LEN[t])) o = makeVehicle(t);
    }
    if (!o) { if (Math.random() < 0.05) o = makeLow(); else continue; }   // транспорт не влез — полоса остаётся пустой
    addObstacle(o, l, z);
  }
  if (Math.random() < 0.7) {
    const l = lanes[n + ((Math.random() * (3 - n)) | 0)];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(orderGeo, orderMat);
      m.position.set(LANES[l], 0.95, z - 4 - i * 3);
      m.castShadow = true;
      scene.add(m);
      orders.push({ mesh: m, lane: l });
    }
  }
}

// ------------------------------------------------------------ управление
sfx.wheelie = () => beep(140, 0.6, 'sawtooth', 0.04, 2.2);
sfx.drift = () => { noiseBurst(0.8, 0.22, 2600); beep(1250, 0.7, 'triangle', 0.02, 0.6); };
function moveLane(d) {
  if (state !== 'play') return;
  const nl = Math.max(0, Math.min(2, lane + d));
  if (nl !== lane) { lane = nl; lastDir = d; }
}
// ↑ — поднять переднее колесо
function wheelie() {
  if (state !== 'play' || wheelieT > 0) return;
  wheelieT = WHEELIE_TIME; driftT = 0; sfx.wheelie();
}
// ↓ — дрифт: заднее колесо уходит в одну сторону, потом в другую; на асфальте остаются следы
function drift() {
  if (state !== 'play' || driftT > 0) return;
  driftT = DRIFT_TIME; wheelieT = 0;
  driftDir = lastDir || (Math.random() < 0.5 ? -1 : 1);
  sfx.drift();
}
function start(practice) {
  if (!facadesReady || !rewards.begin(practice)) return;
  audio();
  reset();
  ui.score.textContent = 0;
  ui.orders.textContent = 0;
  state = 'play';
}
function togglePause() {
  if (state === 'play') { state = 'pause'; ui.pause.style.display = 'block'; }
  else if (state === 'pause') { state = 'play'; ui.pause.style.display = 'none'; }
}

window.addEventListener('keydown', e => {
  const k = e.code;
  if (e.target.closest?.('button, select, summary')) return;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(k)) e.preventDefault();
  if (state === 'menu' || state === 'over') {
    if (k === 'Space' || k === 'Enter') rewards.keyboardStart();
    return;
  }
  if (k === 'KeyP' || k === 'Escape') { togglePause(); return; }
  if (state === 'pause') return;
  if (k === 'ArrowLeft' || k === 'KeyA') moveLane(-1);
  else if (k === 'ArrowRight' || k === 'KeyD') moveLane(1);
  else if (k === 'ArrowUp' || k === 'KeyW' || k === 'Space') wheelie();
  else if (k === 'ArrowDown' || k === 'KeyS') drift();
});
window.addEventListener('blur', () => { if (state === 'play') togglePause(); });

let touch = null;
canvas.addEventListener('touchstart', e => { const t = e.changedTouches[0]; touch = { x: t.clientX, y: t.clientY }; }, { passive: true });
canvas.addEventListener('touchend', e => {
  if (!touch) return;
  const t = e.changedTouches[0], dx = t.clientX - touch.x, dy = t.clientY - touch.y;
  touch = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 25) return;
  if (Math.abs(dx) > Math.abs(dy)) moveLane(dx > 0 ? 1 : -1);
  else if (dy < 0) wheelie(); else drift();
}, { passive: true });

// ------------------------------------------------------------ столкновения
function collides(o) {
  const ox = o.mesh.position.x, oz = o.mesh.position.z;
  if (Math.abs(px - ox) > o.w / 2 + 0.32) return false;
  return Math.abs(oz) <= o.len / 2 + 0.75;          // мопед ~1,9 м длиной
}

function crash() {
  state = 'dying';
  dieTimer = 0;
  shake = 0.6;
  sfx.crash();
  rewards.settle(currentScore(), orderCount);
}
function gameOver(delivered = false) {
  state = 'over';
  ui.pause.style.display = 'none';
  rewards.finish(currentScore(), orderCount, elapsed, delivered);
}
const currentScore = () => Math.floor(distance / 2) + orderCount * 25 + Math.floor(stunt);

// ------------------------------------------------------------ главный цикл
function scrollWorld(dz) {
  roadTex.offset.y += dz / ROAD_TILE;
  walkTex.offset.y += dz / 4;
  updateBuildings(dz);
  updateLamps(dz);
  updateSkids(dz);
}

function update(dt) {
  elapsed += dt;
  speed = Math.min(MAX_SPEED, START_SPEED + elapsed * 0.14);
  const dz = speed * dt;
  distance += dz;
  scrollWorld(dz);

  if (facadesReady && distance >= nextLandmarkAt) { reserveLandmark(); nextLandmarkAt = distance + 280; }
  if (distance >= nextRowAt) {
    const hard = Math.min(1, elapsed / 150);
    spawnRow(SPAWN_Z);
    nextRowAt = distance + 30 - hard * 12;
  }

  for (let i = obstacles.length - 1; i >= 0; i--) {
    const o = obstacles[i];
    o.mesh.position.z += dz + (o.vehicle ? ONCOMING * dt : 0);
    if (o.vehicle && !o.honked && o.lane === lane && o.mesh.position.z > -45 && o.mesh.position.z < -20) { o.honked = true; sfx.horn(); }
    if (o.mesh.position.z - o.len / 2 > DESPAWN_Z) { scene.remove(o.mesh); obstacles.splice(i, 1); continue; }
    if (collides(o)) { crash(); return; }
  }
  for (let i = orders.length - 1; i >= 0; i--) {
    const c = orders[i];
    c.mesh.position.z += dz;
    c.mesh.rotation.y += dt * 3;
    if (Math.abs(c.mesh.position.x - px) < 0.9 && Math.abs(c.mesh.position.z) < 1.0) {
      orderCount++; sfx.order();
      scene.remove(c.mesh); orders.splice(i, 1); continue;
    }
    if (c.mesh.position.z > DESPAWN_Z) { scene.remove(c.mesh); orders.splice(i, 1); }
  }

  // курьер
  px += (LANES[lane] - px) * Math.min(1, dt * 11);
  if (wheelieT > 0) { wheelieT -= dt; stunt += dt * 30; }
  if (driftT > 0) {
    driftT -= dt; stunt += dt * 40;
    // следы обоих колёс с учётом разворота корпуса
    const a = body.rotation.y, x0 = player.position.x, sa = Math.sin(a), ca = Math.cos(a);
    addSkid(0, x0 + 0.62 * sa, 0.62 * ca, 0.17);
    addSkid(1, x0 - 0.62 * sa, -0.62 * ca, 0.13);
    if (Math.random() < 0.9) emitDust(x0 + 0.62 * sa, 0.62 * ca);
  } else skidPrev[0] = skidPrev[1] = null;
  runT += dt * (8 + speed * 0.25);

  ui.score.textContent = currentScore();
  ui.orders.textContent = orderCount;
}

function updateDying(dt) {
  dieTimer += dt;
  // мопед заваливается набок и скользит
  const fall = driftDir || 1;
  body.rotation.z += (fall * 1.35 - body.rotation.z) * Math.min(1, dt * 6);
  body.rotation.y += fall * dt * 1.5;
  body.position.z = Math.min(1.4, dieTimer * 3);
  pitch.rotation.x *= 0.85;
  if (dieTimer > 1.0) gameOver();
}

const lerp = (a, b, k) => a + (b - a) * k;
function applyVisuals(dt) {
  const k = Math.min(1, dt * 12);
  if (state === 'play') {
    // Плавный боковой ход модели с сохранением скорости при смене направления.
    const targetX = LANES[lane];
    const offset = visualX - targetX;
    const response = visualVX + LANE_VISUAL_RESPONSE * offset;
    const decay = Math.exp(-LANE_VISUAL_RESPONSE * dt);
    visualX = targetX + (offset + response * dt) * decay;
    visualVX = (visualVX - LANE_VISUAL_RESPONSE * response * dt) * decay;
  }
  let yaw = 0, slideX = 0;
  if (driftT > 0) {
    const ph = Math.sin((1 - driftT / DRIFT_TIME) * Math.PI * 2);   // влево-вправо
    yaw = driftDir * 0.75 * ph;
    slideX = driftDir * 0.25 * ph;
  }
  player.position.set(visualX + slideX, 0, 0);
  if (state === 'play' || state === 'menu') {
    // крен в повороте (как у мотоцикла) и рыскание при дрифте
    const lean = -0.25 * Math.tanh(visualVX / 10) - yaw * 0.3;
    body.rotation.z += (lean - body.rotation.z) * k;
    body.rotation.y += (yaw - body.rotation.y) * k;
    const wobble = wheelieT > 0 ? 0.72 + Math.sin(runT * 0.7) * 0.06 : 0;
    pitch.rotation.x += (wobble - pitch.rotation.x) * Math.min(1, dt * (wheelieT > 0 ? 7 : 9));
    rig.torso.rotation.x += ((wheelieT > 0 ? -0.05 : -0.32) - rig.torso.rotation.x) * k;
  }
  if (state !== 'pause' && state !== 'over') {
    const w = (state === 'play' ? speed : state === 'menu' ? 8 : 0) / 0.32 * dt;
    wheelF.spin.rotation.z -= w; wheelR.spin.rotation.z -= w;
  }
  shadow.position.x = player.position.x;
  shadow.scale.set(0.7, 2.0, 1);
  shadow.rotation.z = body.rotation.y;

  shake = Math.max(0, shake - dt);
  const sh = shake * 0.5;
  // во время вилли камера опускается и уходит вбок, чтобы было видно поднятое колесо
  camOff += ((wheelieT > 0 ? 1 : 0) - camOff) * Math.min(1, dt * 4);
  camera.position.x += (visualX * 0.75 + camOff * 2.2 - camera.position.x) * Math.min(1, dt * 6);
  camera.position.y = 3.4 - camOff * 1.4 + (Math.random() - 0.5) * sh;
  camera.position.z = 6.4 + (Math.random() - 0.5) * sh;
  camera.lookAt(visualX * 0.85, 1.4, -9);
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  rewards.checkDelivery();
  if (state === 'play') update(dt);
  else if (state === 'dying') updateDying(dt);
  else if (state === 'menu') { runT += dt * 10; scrollWorld(8 * dt); }
  updateDust(dt);
  waterTex.offset.x += dt * 0.015;
  applyVisuals(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// стартовая сцена
lane = 1; px = 0; py = 0; vy = 0; slideT = 0; runT = 0; shake = 0; elapsed = 0; speed = START_SPEED;
camera.position.set(0, 3.4, 6.4);
rewards.init({
  start,
  arrive: () => gameOver(true),
  menu: () => { state = 'menu'; ui.pause.style.display = 'none'; clearWorld(); },
});
const startBtn = $('startBtn');
startBtn.disabled = true;
startBtn.textContent = 'Загрузка… 0%';
prepareFacades(p => { startBtn.textContent = 'Загрузка… ' + Math.round(p * 100) + '%'; })
  .then(() => { fillBuildings(); rewards.loaded(); })
  .catch(e => { console.error(e); startBtn.textContent = 'Ошибка загрузки'; });
requestAnimationFrame(frame);
})();

// 접시 깨기 · 부럼 깨기가 같이 쓰는 3D 무대: 조명, 소반(상), 그림자, 간단한 물리
import * as THREE from 'three';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';

export { THREE };
export const FONT = "'Noto Sans KR', sans-serif";
export const TABLE_R = 2.5;
const rnd = (a, b) => a + Math.random() * (b - a);
export { rnd };

function makeSoban() {
  const g = new THREE.Group();
  const lacquer = new THREE.MeshStandardMaterial({ color: '#5E0F0C', roughness: 0.36 });
  const dark = new THREE.MeshStandardMaterial({ color: '#4A0F0C', roughness: 0.5 });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_R, TABLE_R, 0.16, 72), lacquer);
  top.position.y = -0.08; top.receiveShadow = true; g.add(top);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(TABLE_R, 0.055, 8, 72), lacquer);
  rim.rotation.x = Math.PI / 2; rim.position.y = -0.01; rim.receiveShadow = true; g.add(rim);
  const apron = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_R - 0.25, TABLE_R - 0.15, 0.32, 48, 1, true), dark);
  apron.position.y = -0.32; g.add(apron);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.8, 0.18), dark);
    leg.position.set(Math.cos(a) * (TABLE_R - 0.5), -1.2, Math.sin(a) * (TABLE_R - 0.5));
    g.add(leg);
  }
  return g;
}

export function createStage(host, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: !!opts.alpha });
  // 폰 화면은 픽셀이 아주 촘촘해서 그대로 그리면 느려요. 1.5배까지만, 그래도 느리면 더 낮춤.
  let dpr = Math.min(1.5, window.devicePixelRatio || 1);
  renderer.setPixelRatio(dpr);
  renderer.shadowMap.enabled = opts.shadows !== false;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const cv = renderer.domElement;
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none';
  host.appendChild(cv);

  const scene = new THREE.Scene();
  scene.background = opts.alpha ? null : new THREE.Color('#1E4D45');
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.4;

  scene.add(new THREE.HemisphereLight('#FFF4E0', '#1E4D45', 0.7));
  const key = new THREE.DirectionalLight('#FFF6E8', 2.6);
  key.position.set(2.2, 6.5, 3.2);
  key.castShadow = opts.shadows !== false;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -3.5, right: 3.5, top: 3.5, bottom: -3.5, near: 1, far: 20 });
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 3;
  scene.add(key);
  const back = new THREE.DirectionalLight('#BDE6D8', 0.7);
  back.position.set(-3, 3, -4);
  scene.add(back);
  const set = opts.set || 'table';
  if (set === 'table') scene.add(makeSoban());
  const world = { rim: set === 'table', wallZ: opts.wallZ ?? null };

  const camera = new THREE.PerspectiveCamera(opts.fov || 30, 1, 0.1, 100);
  const look = opts.look || new THREE.Vector3(0, 0.2, 0);
  const dir = (opts.dir || new THREE.Vector3(0, 0.9, 1)).clone().normalize();
  const base = new THREE.Vector3();

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const v = THREE.MathUtils.degToRad(camera.fov) / 2;
    const hf = Math.atan(Math.tan(v) * camera.aspect);
    const dist = Math.max((opts.fitWidth || 3.6) / 2 / Math.tan(hf), (opts.fitHeight || 3) / 2 / Math.tan(v));
    if (opts.eye) base.copy(opts.eye); else base.copy(look).addScaledVector(dir, dist);
    camera.position.copy(base);
    camera.lookAt(look);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(host);
  resize();

  // 화면 흔들림
  let shakeAmt = 0;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  function shake(a) { if (!reduce.matches) shakeAmt = Math.max(shakeAmt, a); }

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function ray(ev) {
    const r = cv.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return raycaster;
  }
  const tmp = new THREE.Vector3();
  function toScreen(p) {
    tmp.copy(p).project(camera);
    return { x: (tmp.x + 1) / 2 * host.clientWidth, y: (1 - tmp.y) / 2 * host.clientHeight };
  }

  const frames = [];
  const bodies = [];
  let last = performance.now(), slow = 0, fast = 0;
  function loop(now) {
    const raw = (now - last) / 1000;
    const dt = Math.min(0.033, raw); last = now;
    // 계속 느리면(30fps 아래) 해상도를 한 단계 낮춤
    if (raw < 0.25) {
      if (raw > 0.034) slow++; else slow = Math.max(0, slow - 0.5);
      if (slow > 45 && dpr > 0.75) { dpr = Math.max(0.75, dpr - 0.35); renderer.setPixelRatio(dpr); resize(); slow = 0; }
    }
    for (const f of frames) f(dt);
    stepBodies(bodies, dt, scene, world);
    if (shakeAmt > 0.001) {
      camera.position.copy(base).add(tmp.set(rnd(-1, 1), rnd(-1, 1), 0).multiplyScalar(shakeAmt));
      shakeAmt *= Math.pow(0.002, dt);
    } else camera.position.copy(base);
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  return { renderer, scene, camera, key, canvas: cv, ray, toScreen, shake, bodies, onFrame: (f) => frames.push(f) };
}

// ── 단순한 물리: 중력, 상판에 튕김, 테두리에 막힘, 시간이 지나면 사라짐 ──
// 물건의 실제 꼭짓점을 골고루 뽑아 두고, 매 순간 가장 낮은 점이 상판(높이 0)을 뚫지 않게 들어 올린다.
const q = new THREE.Quaternion(), axis = new THREE.Vector3(), sv = new THREE.Vector3(), inv = new THREE.Matrix4(), rel = new THREE.Matrix4();
const WALL = TABLE_R - 0.1; // 소반 테두리 안쪽
function sampleVerts(obj, max = 360) {
  obj.updateMatrixWorld(true);
  inv.copy(obj.matrixWorld).invert();
  const pts = [];
  obj.traverse((m) => {
    if (!m.geometry) return;
    const p = m.geometry.attributes.position;
    const step = Math.max(1, Math.floor(p.count / max));
    rel.multiplyMatrices(inv, m.matrixWorld);
    for (let i = 0; i < p.count; i += step) { sv.fromBufferAttribute(p, i).applyMatrix4(rel); pts.push(sv.x, sv.y, sv.z); }
  });
  return new Float32Array(pts);
}
export function body(obj, v, w, o = {}) {
  return { obj, v, w, bounce: o.bounce ?? 0.3, life: o.life ?? 1.6, age: 0, fadeMats: o.fadeMats || [], dispose: o.dispose !== false, flat: !!o.flat, pts: sampleVerts(obj) };
}
function stepBodies(list, dt, scene, world) {
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    b.age += dt;
    b.v.y -= 9.8 * dt;
    b.obj.position.addScaledVector(b.v, dt);
    const wl = b.w.length();
    if (wl > 1e-4) { axis.copy(b.w).divideScalar(wl); q.setFromAxisAngle(axis, wl * dt); b.obj.quaternion.premultiply(q); }
    const p = b.obj.position;
    b.obj.updateMatrixWorld(true);
    const e = b.obj.matrixWorld.elements, P = b.pts;
    let minY = Infinity, minZ = Infinity, maxR = 0, rx = 0, rz = 0;
    for (let k = 0; k < P.length; k += 3) {
      const x = P[k], y = P[k + 1], z = P[k + 2];
      const wy = e[1] * x + e[5] * y + e[9] * z + e[13];
      if (wy < minY) minY = wy;
      const wx = e[0] * x + e[4] * y + e[8] * z + e[12], wz = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (wz < minZ) minZ = wz;
      const r = Math.hypot(wx, wz);
      if (r > maxR) { maxR = r; rx = wx; rz = wz; }
    }
    // 상판
    if (minY < 0) {
      p.y -= minY;
      if (b.v.y < 0) { if (b.v.y < -1) b.w.multiplyScalar(0.75); b.v.y *= -b.bounce; }
      const f = Math.exp(-6 * dt);
      b.v.x *= f; b.v.z *= f; b.w.multiplyScalar(Math.exp(-3.5 * dt));
      // 납작한 조각(접시 파편)은 바닥에 닿으면 넘어져서 눕는다
      if (b.flat) {
        const nx = e[4], ny = e[5], nz = e[6], nl = Math.hypot(nx, ny, nz) || 1;
        const s = ny >= 0 ? 1 : -1;
        b.w.x += (-nz / nl) * s * 30 * dt;
        b.w.z += (nx / nl) * s * 30 * dt;
      }
    }
    // 테두리: 밖으로 나가려 하면 안쪽으로 튕김
    // 벽(방 모드): 뚫고 들어가지 않고 튕겨 나옴
    if (world.wallZ != null && minZ < world.wallZ) {
      p.z += world.wallZ - minZ;
      if (b.v.z < 0) { b.v.z *= -b.bounce; b.w.multiplyScalar(0.8); }
    }
    if (world.rim && maxR > WALL) {
      const nx = rx / maxR, nz = rz / maxR, over = maxR - WALL;
      p.x -= nx * over; p.z -= nz * over;
      const vr = b.v.x * nx + b.v.z * nz;
      if (vr > 0) { b.v.x -= 1.4 * vr * nx; b.v.z -= 1.4 * vr * nz; }
    }
    if (b.age > b.life) {
      const o = 1 - (b.age - b.life) / 0.45;
      for (const m of b.fadeMats) { m.transparent = true; m.opacity = Math.max(0, o); }
      if (o <= 0) {
        scene.remove(b.obj);
        if (b.dispose) b.obj.traverse((m) => { if (m.geometry) m.geometry.dispose(); });
        for (const m of b.fadeMats) m.dispose();
        list.splice(i, 1);
      }
    }
  }
}

// 떨어져서 통통 튀며 자리 잡기 (주소에 ?still 이 있으면 바로 제자리: 화면 확인용)
export const STILL = new URLSearchParams(location.search).has('still');
export function dropper(obj, restY, from = 3.2) {
  if (STILL) from = restY;
  const s = { y: from, vy: 0, done: false };
  obj.position.y = from;
  return (dt) => {
    if (s.done) return;
    s.vy -= 9.8 * dt; s.y += s.vy * dt;
    if (s.y < restY) {
      s.y = restY;
      s.vy = -s.vy * 0.32;
      if (Math.abs(s.vy) < 0.45) { s.vy = 0; s.done = true; }
    }
    obj.position.y = s.y;
  };
}


// ── 캔버스로 그린 무늬 ──
export function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

// ── 1인칭 팔: 색동 소매 + 손. 물건 가장자리를 엄지(위)와 네 손가락(아래)으로 쥠 ──
// 손 기준: X = 가장자리에서 바깥쪽, Y = 엄지 쪽(물건 앞면), Z = 가장자리 방향. 가장자리 두께 thick
const UPV = new THREE.Vector3(0, 1, 0);
const SAEKDONG = ['#C8102E', '#F2C230', '#2E8B57', '#1D4E89', '#E8738F', '#F5EEDC', '#7A3C9A'];
let sleeveTex = null;
export function makeArm({ dir = new THREE.Vector3(0.6, -0.4, 0.7), thick = 0.02, size = 1 } = {}) {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: '#EDBB94', roughness: 0.6 });
  if (!sleeveTex) sleeveTex = canvasTexture(64, 256, (x, w, h) => {
    const n = 14;
    for (let i = 0; i < n; i++) { x.fillStyle = SAEKDONG[i % SAEKDONG.length]; x.fillRect(0, i * h / n, w, h / n + 1); }
  });
  const cloth = new THREE.MeshStandardMaterial({ map: sleeveTex, roughness: 0.75 });
  const white = new THREE.MeshStandardMaterial({ color: '#F5EEDC', roughness: 0.8 });
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const tube = (a, b, r0, r1, mat, seg = 14) => {
    const d = b.clone().sub(a), len = d.length();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, seg), mat);
    m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(UPV, d.normalize());
    g.add(m); return m;
  };
  const bone = (a, b, r) => {
    const d = b.clone().sub(a), len = d.length();
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), skin);
    m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(UPV, d.normalize());
    g.add(m); return m;
  };
  const t = thick / size / 2;
  // 손바닥
  const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), skin);
  palm.scale.set(0.03, 0.062, 0.072); palm.position.set(0.034, -0.006, 0.004); g.add(palm);
  // 네 손가락: 가장자리 뒤로 감싸 쥠
  for (let i = 0; i < 4; i++) {
    const z = -0.048 + i * 0.032, ln = i === 3 ? 0.8 : i === 0 ? 0.9 : 1;
    const a = V(0.034, -0.05, z), b = V(-0.004, -(t + 0.019), z * 1.02), c = V(-0.055 * ln, -(t + 0.018), z * 0.95);
    bone(a, b, 0.0175); bone(b, c, 0.0165);
  }
  // 엄지: 앞면을 누름
  { const a = V(0.04, 0.03, -0.05), b = V(0.0, t + 0.022, -0.04), c = V(-0.065, t + 0.02, -0.02); bone(a, b, 0.021); bone(b, c, 0.0195); }
  // 팔목 → 팔뚝 → 색동 소매
  const d = dir.clone().normalize(), w0 = V(0.05, -0.008, 0.004);
  tube(w0, w0.clone().addScaledVector(d, 0.34), 0.038, 0.05, skin);
  const s0 = w0.clone().addScaledVector(d, 0.22);
  tube(s0, s0.clone().addScaledVector(d, 0.06), 0.072, 0.074, white);
  tube(s0.clone().addScaledVector(d, 0.055), s0.clone().addScaledVector(d, 0.9), 0.08, 0.1, cloth, 20);
  g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  g.scale.setScalar(size);
  return g;
}
// 가장자리 한 점에 손을 붙일 때 쓰는 기준틀: out = 바깥 방향, front = 엄지 쪽
export function gripFrame(pos, out, front) {
  const u = out.clone().normalize(), n = front.clone().normalize();
  const z = new THREE.Vector3().crossVectors(u, n).normalize();
  n.crossVectors(z, u).normalize();
  const f = new THREE.Group();
  f.position.copy(pos);
  f.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, n, z));
  return f;
}
// 부모 좌표의 방향을 기준틀 좌표로
export function toFrame(frame, v) { return v.clone().applyQuaternion(frame.quaternion.clone().invert()); }

// ── 대문: 붉은 두 짝 문 + 단청 인방 + 기와 지붕. 바닥 가운데가 원점, 문 앞면은 z≈0.05 ──
export function makeGate() {
  const g = new THREE.Group();
  const DW = 1.15, DH = 2.5;
  const doorTex = (flip) => canvasTexture(256, 512, (x, w, h) => {
    x.fillStyle = '#B5121B'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(60,0,0,${rnd(0.03, 0.08)})`; x.fillRect(rnd(0, w), 0, rnd(1, 3), h); }
    x.strokeStyle = '#7E0C12'; x.lineWidth = 8;
    x.strokeRect(18, 18, w - 36, h * 0.42); x.strokeRect(18, h * 0.47, w - 36, h * 0.5);
    x.fillStyle = '#E0B040';
    for (const yy of [10, h - 10]) for (let k = 0; k < 6; k++) { x.beginPath(); x.arc(24 + k * (w - 48) / 5, yy, 5, 0, 7); x.fill(); }
    // 태극
    const cx = w / 2, cy = h * 0.23, r = 46;
    x.save(); x.translate(cx, cy); if (flip) x.scale(-1, 1);
    x.fillStyle = '#1D4E89'; x.beginPath(); x.arc(0, 0, r, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#C8102E'; x.beginPath(); x.arc(0, 0, r, Math.PI, 0); x.arc(r / 2, 0, r / 2, Math.PI, 0, true); x.arc(-r / 2, 0, r / 2, 0, Math.PI, false); x.fill();
    x.restore();
    x.strokeStyle = '#1A1A1A'; x.lineWidth = 3; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke();
  });
  const red = new THREE.MeshStandardMaterial({ color: '#8E1A1A', roughness: 0.6 });
  for (const s of [-1, 1]) {
    const mats = [red, red, red, red, new THREE.MeshStandardMaterial({ map: doorTex(s > 0), roughness: 0.55 }), red];
    const d = new THREE.Mesh(new THREE.BoxGeometry(DW, DH, 0.08), mats);
    d.position.set(s * (DW / 2 + 0.005), DH / 2, 0); d.castShadow = d.receiveShadow = true; g.add(d);
    // 문고리
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.014, 10, 28), new THREE.MeshStandardMaterial({ color: '#D9A82E', metalness: 0.85, roughness: 0.3 }));
    ring.position.set(s * 0.17, DH * 0.5, 0.06); ring.castShadow = true; g.add(ring);
    const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.03, 20), ring.material);
    boss.rotation.x = Math.PI / 2; boss.position.set(s * 0.17, DH * 0.5 + 0.075, 0.055); g.add(boss);
  }
  const wood = new THREE.MeshStandardMaterial({ color: '#5E2A1A', roughness: 0.65 });
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.26, DH + 0.75, 0.3), wood);
    p.position.set(s * (DW + 0.13), (DH + 0.75) / 2, 0); p.castShadow = p.receiveShadow = true; g.add(p);
  }
  const bandTex = canvasTexture(512, 64, (x, w, h) => {
    x.fillStyle = '#1E4D45'; x.fillRect(0, 0, w, h);
    const cols = ['#C8102E', '#F2C230', '#1D4E89', '#F5EEDC', '#2E8B57', '#F5EEDC', '#1D4E89', '#F2C230'];
    for (let u = 0; u < w / 48; u++) cols.forEach((c, i) => { x.fillStyle = c; x.fillRect(u * 48 + i * 6, 8, 6, h - 16); });
    x.fillStyle = '#C8102E'; x.fillRect(0, 0, w, 5); x.fillRect(0, h - 5, w, 5);
  });
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(DW * 2 + 0.7, 0.36, 0.32), [wood, wood, wood, wood, new THREE.MeshStandardMaterial({ map: bandTex, roughness: 0.6 }), wood]);
  lintel.position.set(0, DH + 0.18, 0); lintel.castShadow = lintel.receiveShadow = true; g.add(lintel);
  const upper = new THREE.Mesh(new THREE.BoxGeometry(DW * 2 + 0.5, 0.5, 0.2), new THREE.MeshStandardMaterial({ color: '#E9DFC8', roughness: 0.95 }));
  upper.position.set(0, DH + 0.6, -0.02); g.add(upper);
  // 기와 지붕
  const tile = new THREE.MeshStandardMaterial({ color: '#2B2B2E', roughness: 0.5 });
  const roof = new THREE.Mesh(new THREE.BoxGeometry(DW * 2 + 1.3, 0.16, 1.0), tile);
  roof.position.set(0, DH + 0.92, 0.15); roof.rotation.x = 0.18; roof.castShadow = true; g.add(roof);
  const tg = new THREE.CylinderGeometry(0.07, 0.07, 1.0, 10, 1, false, Math.PI / 2, Math.PI);
  for (let i = 0; i < 17; i++) {
    const c = new THREE.Mesh(tg, tile);
    c.rotation.x = Math.PI / 2 + 0.18;
    c.position.set(-(DW + 0.6) + i * (DW * 2 + 1.2) / 16, DH + 1.02, 0.15);
    c.castShadow = true; g.add(c);
  }
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(DW * 2 + 1.4, 0.16, 0.2), tile);
  ridge.position.set(0, DH + 1.12, -0.32); g.add(ridge);
  g.userData.doorTop = DH;
  return g;
}

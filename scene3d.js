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
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  // 폰 화면은 픽셀이 아주 촘촘해서 그대로 그리면 느려요. 1.5배까지만, 그래도 느리면 더 낮춤.
  let dpr = Math.min(1.5, window.devicePixelRatio || 1);
  renderer.setPixelRatio(dpr);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const cv = renderer.domElement;
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none';
  host.appendChild(cv);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1E4D45');
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.4;

  scene.add(new THREE.HemisphereLight('#FFF4E0', '#1E4D45', 0.7));
  const key = new THREE.DirectionalLight('#FFF6E8', 2.6);
  key.position.set(2.2, 6.5, 3.2);
  key.castShadow = true;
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

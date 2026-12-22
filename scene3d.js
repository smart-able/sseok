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
  const world = { rim: set === 'table', wallZ: opts.wallZ ?? null, floor: opts.floor === undefined ? 0 : opts.floor };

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

  return { renderer, scene, camera, key, world, canvas: cv, ray, toScreen, shake, bodies, onFrame: (f) => frames.push(f) };
}

// ── 강체 물리: 중력 + 충돌 충격량(튕김·마찰·회전) ──
// 물건의 실제 꼭짓점을 골고루 뽑아 두고, 상판·벽을 뚫은 점들의 자리에서 충격량을 줘서
// 모서리로 떨어지면 기울어 넘어지고, 굴러가다 마찰로 멈춘다.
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
  const pts = sampleVerts(obj), sc = obj.getWorldScale(sv).x;
  let R = 0;
  for (let k = 0; k < pts.length; k += 3) R = Math.max(R, Math.hypot(pts[k], pts[k + 1], pts[k + 2]));
  R = Math.max(R * sc, 1e-3);
  return {
    obj, v, w, bounce: o.bounce ?? 0.3, friction: o.friction ?? 0.5, life: o.life ?? 1.6, age: 0,
    fadeMats: o.fadeMats || [], dispose: o.dispose !== false, pts, R,
    I: (o.inertia ?? 0.35) * R * R,          // 질량 1, 회전 관성 ≈ k·R²
    collide: !!o.collide, still: 0, sleep: false,
  };
}
const cp = new THREE.Vector3(), rv = new THREE.Vector3(), vp = new THREE.Vector3(), tv = new THREE.Vector3(), nrm = new THREE.Vector3(), tmp = new THREE.Vector3();
// 한 점(r: 무게중심→접촉점)에서 법선 n 쪽으로 충격량
function contact(b, r, n, e) {
  vp.crossVectors(b.w, r).add(b.v);
  const vn = vp.dot(n);
  if (vn >= 0) return;
  const rn = tmp.crossVectors(r, n);
  const jn = -(1 + (vn < -0.6 ? e : 0)) * vn / (1 + rn.lengthSq() / b.I);
  b.v.addScaledVector(n, jn);
  b.w.addScaledVector(rn, jn / b.I);
  // 마찰: 미끄러지는 방향 반대로, 최대 μ·jn
  vp.crossVectors(b.w, r).add(b.v);
  tv.copy(vp).addScaledVector(n, -vp.dot(n));
  const vt = tv.length();
  if (vt < 1e-5) return;
  tv.divideScalar(vt);
  const rt = tmp.crossVectors(r, tv);
  const jt = Math.min(vt / (1 + rt.lengthSq() / b.I), b.friction * jn);
  b.v.addScaledVector(tv, -jt);
  b.w.addScaledVector(rt, -jt / b.I);
}
// 평면(법선 축 ax, 높이 h) 아래로 들어간 점들을 깊이로 가중 평균 → 접촉점 하나로 충격량
function planeHit(b, W, ax, h, n) {
  const P = b.pts, p = b.obj.position;
  let depth = 0, sw = 0, cx = 0, cy = 0, cz = 0;
  for (let k = 0; k < P.length; k += 3) {
    const x = P[k], y = P[k + 1], z = P[k + 2];
    const wx = W[0] * x + W[4] * y + W[8] * z + W[12], wy = W[1] * x + W[5] * y + W[9] * z + W[13], wz = W[2] * x + W[6] * y + W[10] * z + W[14];
    const d = h - (ax === 1 ? wy : wz);
    if (d <= 0) continue;
    const wgt = d + 1e-4;
    cx += wx * wgt; cy += wy * wgt; cz += wz * wgt; sw += wgt;
    if (d > depth) depth = d;
  }
  if (!sw) return false;
  cp.set(cx / sw, cy / sw, cz / sw);
  rv.subVectors(cp, p);
  contact(b, rv, n, b.bounce);
  p.addScaledVector(n, depth * 0.85);    // 뚫은 만큼 밀어냄
  return true;
}
const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1);
function stepBodies(list, dt, scene, world) {
  const sub = dt > 1 / 45 ? 2 : 1, h = dt / sub;
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    b.age += dt;
    for (let s = 0; s < sub && !b.sleep; s++) {
      b.v.y -= 9.8 * h;
      b.v.multiplyScalar(Math.exp(-0.15 * h)); b.w.multiplyScalar(Math.exp(-0.4 * h));
      b.obj.position.addScaledVector(b.v, h);
      const wl = b.w.length();
      if (wl > 1e-4) { axis.copy(b.w).divideScalar(wl); q.setFromAxisAngle(axis, wl * h); b.obj.quaternion.premultiply(q).normalize(); }
      b.obj.updateMatrixWorld(true);
      const W = b.obj.matrixWorld.elements;
      let touch = false;
      if (world.floor != null && b.obj.position.y - b.R < world.floor) touch = planeHit(b, W, 1, world.floor, UP) || touch;
      if (world.wallZ != null && b.obj.position.z - b.R < world.wallZ) { if (planeHit(b, W, 2, world.wallZ, FWD)) { touch = true; b.obj.updateMatrixWorld(true); } }
      // 소반 테두리: 밖으로 나가려 하면 안쪽으로
      if (world.rim) {
        const p = b.obj.position, r = Math.hypot(p.x, p.z) + b.R * 0.5;
        if (r > WALL) {
          nrm.set(-p.x, 0, -p.z).normalize();
          p.addScaledVector(nrm, r - WALL);
          const vr = b.v.dot(nrm);
          if (vr < 0) b.v.addScaledVector(nrm, -1.4 * vr);
        }
      }
      // 바닥에서 거의 멈추면 잠재움 (떨림 방지)
      if (touch && b.v.lengthSq() < 0.004 && b.w.lengthSq() < 0.06) { if ((b.still += h) > 0.25) { b.sleep = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); } }
      else b.still = 0;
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
  // 조각끼리: 둥근 테두리로 겹치지 않게 밀어냄 (collide 켠 것만)
  for (let i = 0; i < list.length; i++) {
    const a = list[i]; if (!a.collide) continue;
    for (let j = i + 1; j < list.length; j++) {
      const c = list[j]; if (!c.collide) continue;
      const ra = a.R * 0.5, rc = c.R * 0.5;
      nrm.subVectors(c.obj.position, a.obj.position);
      const d = nrm.length(), over = ra + rc - d;
      if (over <= 0 || d < 1e-6) continue;
      nrm.divideScalar(d);
      a.obj.position.addScaledVector(nrm, -over / 2); c.obj.position.addScaledVector(nrm, over / 2);
      const vr = tmp.subVectors(c.v, a.v).dot(nrm);
      if (vr < 0) { const j2 = -(1 + 0.2) * vr / 2; a.v.addScaledVector(nrm, -j2); c.v.addScaledVector(nrm, j2); a.sleep = c.sleep = false; }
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

// ── 1인칭 손: 실제 손 비율의 3D 모델 (오른손, 손바닥 펼침) ──
// 손바닥·손가락 마디·엄지·손목을 거리 함수로 만들고 부드럽게 이어 붙인 뒤(Surface Nets) 한 덩어리 메시로.
// 손 좌표: 손바닥이 +Y, 손가락이 +Z, 엄지가 -X 쪽, 원점 = 손바닥 가운데 표면. 단위는 미터.
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
function seg(px, py, pz, A, B, r0, r1) {
  const bx = B[0] - A[0], by = B[1] - A[1], bz = B[2] - A[2], ax = px - A[0], ay = py - A[1], az = pz - A[2];
  const t = Math.max(0, Math.min(1, (ax * bx + ay * by + az * bz) / (bx * bx + by * by + bz * bz)));
  return Math.hypot(ax - bx * t, ay - by * t, az - bz * t) - (r0 + (r1 - r0) * t);
}
function handRig() {
  // 손가락: [밑동 x, 밑동 z, 길이, 굵기(밑동), 벌어진 각도]  (검지 → 새끼, 검지가 엄지 쪽)
  const F = [[-0.028, 0.042, 0.09, 0.0092, -0.2], [-0.009, 0.047, 0.098, 0.0095, -0.05], [0.0105, 0.044, 0.092, 0.009, 0.1], [0.028, 0.034, 0.074, 0.0079, 0.28]];
  const fingers = F.map(([x, z, L, r, yaw], fi) => {
    const lens = [L * 0.46, L * 0.3, L * 0.24], curl = [0.1, 0.16, 0.1];
    const pts = [[x, -0.002, z]];
    let pitch = 0.04, cx = x, cy = -0.002, cz = z;
    for (let j = 0; j < 3; j++) {
      pitch += curl[j];
      cx += Math.sin(yaw) * Math.cos(pitch) * lens[j]; cz += Math.cos(yaw) * Math.cos(pitch) * lens[j]; cy += Math.sin(pitch) * lens[j];
      pts.push([cx, cy, cz]);
    }
    const rs = [r, r * 0.93, r * 0.86, r * 0.8];
    return { pts, rs };
  });
  // 엄지: 손목 쪽에서 비스듬히 벌어져 나옴
  const thumb = { pts: [[-0.026, -0.008, -0.028], [-0.05, -0.004, 0.0], [-0.068, 0.002, 0.026], [-0.079, 0.006, 0.047]], rs: [0.016, 0.0118, 0.0106, 0.0094] };
  return { fingers, thumb };
}
function handSDF(rig) {
  const { fingers, thumb } = rig;
  const arm = (x, y, z) => seg(x / 1.45, y + 0.014, z, [0, 0, -0.03], [0, -0.012, -0.32], 0.02, 0.026);
  return (x, y, z) => {
    if (z < -0.11) return arm(x, y, z);   // 팔뚝 구간은 팔뚝만 계산 (빠르게)
    // 손바닥: 둥근 상자, 가운데가 살짝 오목
    const qx = Math.abs(x) - 0.031, qy = Math.abs(y + 0.011) - 0.003 + 0.002 * Math.exp(-(x * x + z * z) / 0.0006), qz = Math.abs(z - 0.004) - 0.034;
    let d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - 0.013;
    // 손등은 둥글게 볼록
    d = smin(d, (Math.hypot(x / 0.042, (y + 0.013) / 0.013, (z - 0.006) / 0.046) - 1) * 0.012, 0.01);
    // 엄지 두덩, 새끼 두덩
    d = smin(d, Math.hypot((x + 0.022) / 1.3, (y + 0.008) / 0.8, (z + 0.012) / 1.5) - 0.018, 0.012);
    d = smin(d, Math.hypot((x - 0.028) / 1.1, (y + 0.01) / 0.75, (z + 0.008) / 1.9) - 0.013, 0.01);
    // 손목 → 팔뚝 (납작한 원기둥)
    d = smin(d, arm(x, y, z), 0.022);
    for (const f of fingers) {
      let fd = Infinity;
      for (let j = 0; j < 3; j++) fd = smin(fd, seg(x, y, z, f.pts[j], f.pts[j + 1], f.rs[j], f.rs[j + 1]), 0.004);
      // 손등 쪽 마디 뼈 (살짝 볼록)
      const k = f.pts[0]; fd = smin(fd, Math.hypot(x - k[0], y - k[1] + 0.009, z - k[2] + 0.004) - 0.0075, 0.006);
      d = smin(d, fd, 0.009);
    }
    let td = Infinity;
    for (let j = 0; j < 3; j++) td = smin(td, seg(x, y, z, thumb.pts[j], thumb.pts[j + 1], thumb.rs[j], thumb.rs[j + 1]), 0.006);
    return smin(d, td, 0.014);
  };
}
// 피부색: 손바닥은 붉은 기, 손등은 살짝 진하게. 손금·마디 주름·손톱은 색으로
function handColor(rig, x, y, z, ny, out) {
  const base = [0.9, 0.66, 0.54], palm = [0.92, 0.63, 0.55], back = [0.89, 0.64, 0.51];
  const t = Math.max(-1, Math.min(1, ny * 1.4));
  const c = t > 0 ? base.map((v, i) => v + (palm[i] - v) * t) : base.map((v, i) => v + (back[i] - v) * -t);
  let dark = 0, red = 0, nail = 0;
  const line = (P, w) => {
    let best = Infinity;
    for (let i = 0; i + 1 < P.length; i++) {
      const [ax, az] = P[i], [bx, bz] = P[i + 1], ex = bx - ax, ez = bz - az;
      const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
      best = Math.min(best, Math.hypot(x - ax - ex * u, z - az - ez * u));
    }
    return Math.exp(-((best / w) ** 2));
  };
  if (ny > 0.35 && y > -0.006) {
    // 감정선, 두뇌선, 생명선
    dark = Math.max(dark, 0.3 * line([[0.04, 0.02], [0.02, 0.028], [0.0, 0.032], [-0.016, 0.038]], 0.0022));
    dark = Math.max(dark, 0.27 * line([[-0.036, 0.022], [-0.02, 0.012], [0.005, 0.004], [0.028, -0.006]], 0.0022));
    dark = Math.max(dark, 0.3 * line([[-0.035, 0.02], [-0.02, 0.006], [-0.014, -0.014], [-0.018, -0.034]], 0.0022));
    red = 0.25 * Math.exp(-(((x + 0.025) / 0.02) ** 2 + ((z + 0.012) / 0.03) ** 2));
  }
  // 손가락 마디 주름 (손바닥 쪽은 진한 줄, 손등 쪽은 붉은 주름)
  for (const f of rig.fingers.concat([rig.thumb])) {
    for (let j = 1; j < 3; j++) {
      const p = f.pts[j], dd = Math.hypot(x - p[0], y - p[1], z - p[2]);
      if (dd < f.rs[j] * 1.6) {
        const a = f.pts[j - 1], dz = Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
        const along = ((x - p[0]) * (p[0] - a[0]) + (y - p[1]) * (p[1] - a[1]) + (z - p[2]) * (p[2] - a[2])) / dz;
        const g = Math.exp(-((along / 0.0018) ** 2));
        if (ny > 0) dark = Math.max(dark, 0.22 * g); else red = Math.max(red, 0.3 * Math.exp(-((along / 0.004) ** 2)));
      }
    }
    // 손톱: 손끝 손등 쪽
    const tip = f.pts[3], pre = f.pts[2];
    const lx = x - tip[0], ly = y - tip[1], lz = z - tip[2];
    const dx = tip[0] - pre[0], dy = tip[1] - pre[1], dz = tip[2] - pre[2], dl = Math.hypot(dx, dy, dz);
    const along = (lx * dx + ly * dy + lz * dz) / dl;
    if (ny < -0.2 && along > -f.rs[3] * 1.5 && Math.hypot(lx, ly, lz) < f.rs[3] * 2.2) nail = Math.max(nail, Math.min(1, (-ny - 0.2) * 2.5));
  }
  // 손끝은 붉게
  for (const f of rig.fingers) { const tp = f.pts[3]; red = Math.max(red, 0.2 * Math.exp(-((Math.hypot(x - tp[0], y - tp[1], z - tp[2]) / 0.01) ** 2))); }
  out[0] = c[0] * (1 - dark * 0.45) + red * 0.06; out[1] = c[1] * (1 - dark * 0.55) - red * 0.08; out[2] = c[2] * (1 - dark * 0.5) - red * 0.06;
  if (nail) { const nc = [0.95, 0.76, 0.7]; for (let i = 0; i < 3; i++) out[i] += (nc[i] - out[i]) * nail; }
}
let handGeo = null;
function buildHandGeometry() {
  const rig = handRig(), f = handSDF(rig);
  const H = 0.0024, x0 = -0.105, y0 = -0.05, z0 = -0.3, nx = Math.ceil(0.165 / H), ny = Math.ceil(0.085 / H), nz = Math.ceil(0.46 / H);
  const NX = nx + 1, NY = ny + 1, V = new Float32Array(NX * NY * (nz + 1));
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) V[i + NX * (j + NY * k)] = f(x0 + i * H, y0 + j * H, z0 + k * H);
  const at = (i, j, k) => V[i + NX * (j + NY * k)];
  // 꼭짓점: 경계를 지나는 칸마다 하나 (모서리 교차점의 평균)
  const cellId = new Int32Array(nx * ny * nz).fill(-1), pos = [];
  const E = [[0, 0, 0, 1, 0, 0], [0, 1, 0, 1, 1, 0], [0, 0, 1, 1, 0, 1], [0, 1, 1, 1, 1, 1], [0, 0, 0, 0, 1, 0], [1, 0, 0, 1, 1, 0], [0, 0, 1, 0, 1, 1], [1, 0, 1, 1, 1, 1], [0, 0, 0, 0, 0, 1], [1, 0, 0, 1, 0, 1], [0, 1, 0, 0, 1, 1], [1, 1, 0, 1, 1, 1]];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const e of E) {
      const a = at(i + e[0], j + e[1], k + e[2]), b = at(i + e[3], j + e[4], k + e[5]);
      if ((a < 0) === (b < 0)) continue;
      const t = a / (a - b);
      sx += e[0] + (e[3] - e[0]) * t; sy += e[1] + (e[4] - e[1]) * t; sz += e[2] + (e[5] - e[2]) * t; n++;
    }
    if (!n) continue;
    cellId[i + nx * (j + ny * k)] = pos.length / 3;
    pos.push(x0 + (i + sx / n) * H, y0 + (j + sy / n) * H, z0 + (k + sz / n) * H);
  }
  // 면: 경계를 지나는 격자 모서리마다 둘러싼 네 칸을 사각형으로
  const idx = [], cid = (i, j, k) => cellId[i + nx * (j + ny * k)];
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) { const a = at(i, j, k), b = at(i + 1, j, k); if ((a < 0) !== (b < 0)) quad(cid(i, j - 1, k - 1), cid(i, j, k - 1), cid(i, j, k), cid(i, j - 1, k), a < 0); }
  for (let k = 1; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) { const a = at(i, j, k), b = at(i, j + 1, k); if ((a < 0) !== (b < 0)) quad(cid(i - 1, j, k - 1), cid(i - 1, j, k), cid(i, j, k), cid(i, j, k - 1), a < 0); }
  for (let k = 0; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) { const a = at(i, j, k), b = at(i, j, k + 1); if ((a < 0) !== (b < 0)) quad(cid(i - 1, j - 1, k), cid(i, j - 1, k), cid(i, j, k), cid(i - 1, j, k), a < 0); }
  // 표면에 정확히 붙이고, 법선은 거리 함수의 기울기로 (매끈하게)
  const N = new Float32Array(pos.length), C = new Float32Array(pos.length), e = 1e-4, col = [0, 0, 0];
  for (let v = 0; v < pos.length; v += 3) {
    let x = pos[v], y = pos[v + 1], z = pos[v + 2], gx = 0, gy = 0, gz = 0;
    for (let it = 0; it < 3; it++) {
      const d = f(x, y, z);
      gx = f(x + e, y, z) - f(x - e, y, z); gy = f(x, y + e, z) - f(x, y - e, z); gz = f(x, y, z + e) - f(x, y, z - e);
      const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
      x -= gx * d; y -= gy * d; z -= gz * d;
    }
    pos[v] = x; pos[v + 1] = y; pos[v + 2] = z; N[v] = gx; N[v + 1] = gy; N[v + 2] = gz;
    handColor(rig, x, y, z, gy, col); C[v] = Math.max(0, col[0]) ** 2.2; C[v + 1] = Math.max(0, col[1]) ** 2.2; C[v + 2] = Math.max(0, col[2]) ** 2.2;
  }
  // 면 방향을 법선과 맞춤
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * (N[a] + N[b] + N[c]) + cy * (N[a + 1] + N[b + 1] + N[c + 1]) + cz * (N[a + 2] + N[b + 2] + N[c + 2]) < 0) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
const SKIN_MAT = () => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.52, sheen: 0.6, sheenRoughness: 0.45, sheenColor: new THREE.Color('#FFB59A'), clearcoat: 0.08, clearcoatRoughness: 0.5 });
// scale: 1이면 실제 크기(미터). 반환한 그룹을 placeHand로 놓는다
export function makeHand({ scale = 1 } = {}) {
  if (!handGeo) handGeo = buildHandGeometry();
  const g = new THREE.Group();
  const m = new THREE.Mesh(handGeo, SKIN_MAT());
  m.castShadow = true; m.receiveShadow = true;
  g.add(m); g.scale.setScalar(scale);
  return g;
}
// 손바닥 가운데를 pos에, 손바닥이 palm 방향, 손가락이 fingers 방향을 보게
export function placeHand(hand, pos, palm, fingers) {
  const Y = palm.clone().normalize(), Z = fingers.clone().addScaledVector(Y, -fingers.dot(Y)).normalize(), X = new THREE.Vector3().crossVectors(Y, Z);
  hand.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  hand.position.copy(pos);
}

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

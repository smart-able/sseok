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

// ── 1인칭 손 (그림): 말랑한 점토 느낌 손을 3D 판 두 장으로 ──
// 엄지 판은 물건 앞에, 손가락·손등·색동 소매 판은 물건 뒤에 둬서 가장자리를 쥔 것처럼 보임
// 손 기준(그림 단위): 원점 = 쥐는 가장자리, +x = 물건 바깥쪽(팔이 뻗는 쪽). 손 길이 약 100
// 손을 붙일 때: 손 묶음의 X = 바깥 방향, Z = 물건 앞면(나를 보는 쪽)
const HX0 = -80, HX1 = 445, HY0 = -82, HY1 = 82, HPX = 3;
// 말랑한 점토 느낌: 선 없이 부드러운 그라데이션 + 살짝 그림자
const SK = { hi: '#FFE6D4', lite: '#FAD2B8', mid: '#F3BE9E', dark: '#E2A080', deep: '#D08B6C' };
const BL = { hi: '#CFE0FB', lite: '#A9C5F6', mid: '#8EB0EE', dark: '#6F91DA' };
function handTexture(front) {
  return canvasTexture((HX1 - HX0) * HPX, (HY1 - HY0) * HPX, (x) => {
    x.setTransform(HPX, 0, 0, HPX, -HX0 * HPX, -HY0 * HPX);
    const shade = (on, blur = 9, oy = 4, a = 0.28) => { x.shadowColor = on ? `rgba(140,70,45,${a})` : 'transparent'; x.shadowBlur = on ? blur * HPX : 0; x.shadowOffsetX = on ? 2 * HPX : 0; x.shadowOffsetY = on ? oy * HPX : 0; };
    const across = (r, c) => { const g = x.createLinearGradient(0, -r, 0, r); g.addColorStop(0, c.mid); g.addColorStop(0.22, c.hi); g.addColorStop(0.5, c.lite); g.addColorStop(0.85, c.dark); g.addColorStop(1, c.deep || c.dark); return g; };
    // 끝이 둥근 원통 (굵기가 a에서 b로 변함)
    const tube = (ax, ay, bx, by, r0, r1, c = SK) => {
      const ang = Math.atan2(by - ay, bx - ax), len = Math.hypot(bx - ax, by - ay);
      x.save(); x.translate(ax, ay); x.rotate(ang);
      const p = new Path2D();
      p.moveTo(0, -r0); p.lineTo(len, -r1); p.arc(len, 0, r1, -Math.PI / 2, Math.PI / 2); p.lineTo(0, r0); p.arc(0, 0, r0, Math.PI / 2, Math.PI * 1.5);
      x.fillStyle = across(Math.max(r0, r1), c); x.fill(p);
      x.restore();
    };
    const blob = (cx, cy, rx, ry, rot = 0) => {
      x.save(); x.translate(cx, cy); x.rotate(rot);
      const g = x.createRadialGradient(-rx * 0.3, -ry * 0.35, 2, 0, 0, Math.max(rx, ry));
      g.addColorStop(0, SK.hi); g.addColorStop(0.45, SK.lite); g.addColorStop(0.8, SK.mid); g.addColorStop(1, SK.dark);
      x.fillStyle = g; x.beginPath(); x.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); x.fill();
      x.restore();
    };
    if (!front) {
      // 소매 (하늘색 셔츠 소맷부리 + 단추)
      shade(true, 10, 3, 0.22);
      x.save();
      const sg = x.createLinearGradient(0, -64, 0, 64);
      sg.addColorStop(0, BL.mid); sg.addColorStop(0.2, BL.hi); sg.addColorStop(0.55, BL.lite); sg.addColorStop(1, BL.dark);
      x.fillStyle = sg; x.beginPath(); x.roundRect(168, -64, 290, 128, 30); x.fill();
      x.restore();
      shade(false);
      const cg = x.createLinearGradient(0, -60, 0, 60);
      cg.addColorStop(0, '#B9CFF6'); cg.addColorStop(0.25, '#E4EEFD'); cg.addColorStop(0.6, '#C7D8F8'); cg.addColorStop(1, '#93AEE6');
      x.fillStyle = cg; x.beginPath(); x.roundRect(146, -60, 34, 120, 14); x.fill();
      x.fillStyle = BL.mid; x.beginPath(); x.arc(198, -30, 7.5, 0, 7); x.fill();
      x.strokeStyle = BL.dark; x.lineWidth = 2; x.stroke();
      x.fillStyle = 'rgba(255,255,255,.7)'; x.beginPath(); x.arc(196, -32, 2.5, 0, 7); x.fill();
      x.strokeStyle = '#E58C9E'; x.lineWidth = 3.5; x.lineCap = 'round'; x.beginPath(); x.moveTo(214, 12); x.lineTo(262, 12); x.stroke();
      // 손목·손등
      shade(true, 8, 3, 0.2);
      tube(60, 2, 160, 2, 44, 42);
      blob(42, 2, 50, 54, 0.1);
      // 네 손가락: 접시 뒤로 감아 쥠
      [[-44, 13.5], [-19, 14.5], [6, 14], [30, 12.5]].forEach(([y, r], i) => { shade(true, 7, 4, 0.3); tube(56, y * 0.9, -40 + i * 4, y, r + 1.5, r); });
      shade(false);
    } else {
      // 엄지: 접시 앞면을 꾹 누름 (밑에 부드러운 그림자)
      shade(true, 12, 7, 0.32);
      blob(56, -30, 30, 22, -0.3);
      tube(58, -34, -50, -44, 17, 14);
      shade(false);
      const hl = x.createLinearGradient(-50, -56, -50, -40);
      hl.addColorStop(0, 'rgba(255,255,255,0.0)'); hl.addColorStop(0.5, 'rgba(255,255,255,0.35)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = hl; x.beginPath(); x.ellipse(-20, -50, 34, 4, -0.09, 0, 7); x.fill();
    }
  });
}
let handTex = null;
// unit = 그림 1단위의 3D 길이, back/front = 판이 가장자리에서 뒤/앞으로 떨어진 거리
export function makeHand({ unit = 0.0019, back = 0.06, front = 0.015 } = {}) {
  if (!handTex) handTex = [handTexture(false), handTexture(true)];
  const g = new THREE.Group();
  const geo = new THREE.PlaneGeometry((HX1 - HX0) * unit, (HY1 - HY0) * unit);
  geo.translate((HX0 + HX1) / 2 * unit, -(HY0 + HY1) / 2 * unit, 0);
  [[0, -back], [1, front]].forEach(([i, z]) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: handTex[i], transparent: true, alphaTest: 0.02, side: THREE.DoubleSide, toneMapped: false, depthWrite: i === 0 }));
    m.position.z = z; m.renderOrder = 2; g.add(m);
  });
  return g;
}
// 손 묶음 방향 맞추기: out = 바깥 방향, face = 물건 앞면 방향 (부모 좌표)
export function aimHand(hand, pos, out, face) {
  const X = out.clone().normalize(), Z = face.clone().normalize();
  const Yv = new THREE.Vector3().crossVectors(Z, X).normalize();
  X.crossVectors(Yv, Z).normalize();
  hand.position.copy(pos);
  hand.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Yv, Z));
}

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

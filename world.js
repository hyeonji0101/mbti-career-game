// 3D 광장: 학생 캐릭터가 돌아다니고, 결과 화면에서는 선택지 아래로 걸어가 줄을 섭니다.
import * as THREE from 'three';

export const TEMPER_COLOR = { NT: '#88619a', NF: '#33a474', SJ: '#4298b4', SP: '#e4ae3a' };
export const TEMPER_NAME = { NT: '분석가형', NF: '외교관형', SJ: '관리자형', SP: '탐험가형' };
export const temper = m => (!m ? 'SJ' : m[1] === 'N' ? (m[2] === 'T' ? 'NT' : 'NF') : (m[3] === 'J' ? 'SJ' : 'SP'));

const PLAZA_R = 11;
const GRAV = -22;
const loader = new THREE.TextureLoader();

const rand = (a, b) => a + Math.random() * (b - a);
const lerpAngle = (a, b, t) => { let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; };

function placeholderTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#ffe3c8'; x.beginPath(); x.arc(128, 128, 128, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#3a3a3a';
  x.beginPath(); x.arc(88, 112, 12, 0, Math.PI * 2); x.arc(168, 112, 12, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#3a3a3a'; x.lineWidth = 8; x.lineCap = 'round';
  x.beginPath(); x.arc(128, 150, 34, 0.2 * Math.PI, 0.8 * Math.PI); x.stroke();
  x.fillStyle = 'rgba(0,0,0,.35)'; x.font = 'bold 34px sans-serif'; x.textAlign = 'center'; x.fillText('그리는 중…', 128, 232);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

class Character {
  constructor(world, data) {
    this.world = world;
    this.num = data.num;
    this.root = new THREE.Group();
    this.state = 'drop';
    this.vy = 0;
    this.timer = rand(0.5, 2);
    this.walkPhase = Math.random() * 10;
    this.speed = rand(1.6, 2.4);
    this.target = new THREE.Vector3();
    this.waveT = 0;
    this.delay = 0;
    this.yaw = rand(0, Math.PI * 2);
    this.benched = false;

    const bodyMat = this.bodyMat = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.55 });
    const limbMat = this.limbMat = new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.6 });
    const cast = m => { m.castShadow = true; return m; };

    this.body = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.48, 0.5, 6, 16), bodyMat));
    this.body.position.y = 1.22;
    // 배 부분 하얀 패치
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }));
    belly.scale.set(1, 1.15, 0.45); belly.position.set(0, -0.05, 0.36);
    this.body.add(belly);

    this.legs = [-0.2, 0.2].map(x => {
      const p = new THREE.Group(); p.position.set(x, 0.75, 0);
      const m = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.42, 4, 10), limbMat)); m.position.y = -0.37; p.add(m);
      return p;
    });
    this.arms = [-1, 1].map(s => {
      const p = new THREE.Group(); p.position.set(0.55 * s, 1.55, 0); p.rotation.z = 0.25 * s;
      const m = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.42, 4, 10), bodyMat)); m.position.y = -0.3; p.add(m);
      p.userData.side = s;
      return p;
    });

    this.head = new THREE.Group(); this.head.position.y = 2.32;
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xffe3c8, roughness: 0.65 });
    this.head.add(cast(new THREE.Mesh(new THREE.SphereGeometry(0.72, 32, 24), this.headMat)));
    const L = Math.PI * 0.92, T0 = Math.PI * 0.1, TL = Math.PI * 0.8;
    this.faceMat = new THREE.MeshStandardMaterial({ map: placeholderTexture(), transparent: true, roughness: 0.7, alphaTest: 0.02 });
    this.face = new THREE.Mesh(new THREE.SphereGeometry(0.73, 40, 32, Math.PI / 2 - L / 2, L, T0, TL), this.faceMat);
    this.head.add(this.face);

    this.root.add(this.body, ...this.legs, ...this.arms, this.head);
    this.root.position.set(rand(-PLAZA_R, PLAZA_R) * 0.7, 16 + rand(0, 4), rand(-PLAZA_R, PLAZA_R) * 0.6);
    this.root.rotation.y = this.yaw;

    this.label = document.createElement('div');
    this.label.className = 'clabel';
    world.labelLayer.appendChild(this.label);
    this.setData(data);
  }

  setData(d) {
    this.data = d;
    const col = new THREE.Color(TEMPER_COLOR[temper(d.mbti)]);
    this.bodyMat.color.copy(col);
    this.limbMat.color.copy(col.clone().multiplyScalar(0.7));
    this.label.innerHTML = `<b>${d.num}. ${escapeHtml(d.name)}</b><span style="background:${TEMPER_COLOR[temper(d.mbti)]}">${d.mbti}</span>`;
    this.label.classList.toggle('off', !d.online);
  }

  setFace(png, bg) {
    if (bg) this.headMat.color.set(bg);
    loader.load(png, tex => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      if (this.faceMat.map) this.faceMat.map.dispose();
      this.faceMat.map = tex; this.faceMat.needsUpdate = true;
      this.jump(6); this.wave();
      this.world.sparkle(this.root.position, 0xffffff);
    });
  }

  jump(v = 5) { if (this.root.position.y <= 0.001) this.vy = v; }
  wave() { this.waveT = 1.8; }

  dispose() {
    this.label.remove();
    this.root.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.world.scene.remove(this.root);
  }

  pickRoamTarget() {
    const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * PLAZA_R;
    this.target.set(Math.cos(a) * r, 0, Math.sin(a) * r * 0.8);
    this.state = 'walk';
  }

  update(dt, t, camPos) {
    const p = this.root.position;
    // 중력 / 점프
    if (p.y > 0 || this.vy > 0) {
      this.vy += GRAV * dt; p.y += this.vy * dt;
      if (p.y <= 0) {
        p.y = 0;
        if (this.state === 'drop') { this.state = this.world.mode === 'arrange' ? 'goto' : 'idle'; this.timer = rand(0.6, 1.5); this.world.sparkle(p, 0xffe066); this.vy = 4.5; }
        else this.vy = 0;
      }
    }
    if (this.delay > 0) { this.delay -= dt; }

    let moving = false;
    const mode = this.world.mode;
    if (this.state !== 'drop' && this.delay <= 0) {
      if (mode === 'roam') {
        if (this.state === 'idle' || this.state === 'stand') {
          this.timer -= dt;
          if (this.timer < 0) {
            const r = Math.random();
            if (r < 0.12) { this.jump(rand(5, 7)); this.timer = rand(0.8, 1.5); }
            else if (r < 0.22) { this.wave(); this.timer = rand(1.5, 2.2); }
            else this.pickRoamTarget();
          }
        }
        if (this.state === 'walk' || this.state === 'goto') {
          moving = this.moveTowards(dt, this.state === 'goto' ? 5 : this.speed);
          if (!moving) { this.state = 'idle'; this.timer = rand(1, 4); }
        }
      } else {
        // arrange 모드: 목표로 이동 후 정면 보기
        if (this.state === 'goto') {
          moving = this.moveTowards(dt, 6.5);
          if (!moving) { this.state = 'stand'; this.timer = rand(0.2, 0.8); this.jump(5.5); }
        } else if (this.state === 'stand') {
          this.timer -= dt;
          if (this.timer < 0) { this.timer = rand(3, 7); if (Math.random() < 0.35) this.jump(4); else if (Math.random() < 0.3) this.wave(); }
        }
      }
    }

    // 회전 (이동 방향 / 정면)
    let faceYaw = Math.atan2(camPos.x - p.x, camPos.z - p.z);
    if (!moving && (this.state === 'stand' || mode === 'arrange')) this.yaw = lerpAngle(this.yaw, faceYaw, Math.min(1, dt * 5));
    this.root.rotation.y = this.yaw;
    // 머리는 카메라 쪽으로 살짝 돌림
    let rel = Math.atan2(Math.sin(faceYaw - this.yaw), Math.cos(faceYaw - this.yaw));
    rel = Math.max(-1.1, Math.min(1.1, rel));
    this.head.rotation.y += (rel - this.head.rotation.y) * Math.min(1, dt * 6);

    // 걷기 애니메이션
    const ws = moving ? (this.state === 'goto' ? 14 : 9) : 0;
    this.walkPhase += dt * ws;
    const swing = moving ? Math.sin(this.walkPhase) * 0.7 : 0;
    this.legs[0].rotation.x += (swing - this.legs[0].rotation.x) * 0.3;
    this.legs[1].rotation.x += (-swing - this.legs[1].rotation.x) * 0.3;
    const bob = moving ? Math.abs(Math.sin(this.walkPhase)) * 0.12 : Math.sin(t * 2 + this.num) * 0.03;
    this.body.position.y = 1.22 + bob;
    this.head.position.y = 2.32 + bob * 1.2;
    this.head.rotation.z = moving ? Math.sin(this.walkPhase) * 0.06 : Math.sin(t * 1.3 + this.num) * 0.05;
    this.arms.forEach((a, i) => {
      const s = a.userData.side;
      let rx = moving ? (i ? swing : -swing) * 0.8 : 0;
      let rz = 0.25 * s;
      if (this.waveT > 0 && s === 1) { rz = 2.6 + Math.sin(t * 14) * 0.35; rx = 0; }
      a.rotation.x += (rx - a.rotation.x) * 0.3;
      a.rotation.z += (rz - a.rotation.z) * 0.25;
    });
    if (this.waveT > 0) this.waveT -= dt;
  }

  moveTowards(dt, speed) {
    const p = this.root.position;
    const dx = this.target.x - p.x, dz = this.target.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.08) { p.x = this.target.x; p.z = this.target.z; return false; }
    const step = Math.min(d, speed * dt);
    p.x += (dx / d) * step; p.z += (dz / d) * step;
    this.yaw = lerpAngle(this.yaw, Math.atan2(dx, dz), Math.min(1, dt * 10));
    return true;
  }
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

export class World {
  constructor(canvas, labelLayer) {
    this.canvas = canvas;
    this.labelLayer = labelLayer;
    this.mode = 'roam';
    this.chars = new Map();
    this.sparks = [];

    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;

    const s = this.scene = new THREE.Scene();
    s.background = new THREE.Color('#bfe3ff');
    s.fog = new THREE.Fog('#bfe3ff', 45, 110);

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);
    this.poses = {
      roam: { pos: new THREE.Vector3(0, 15, 25), look: new THREE.Vector3(0, 0.5, -1) },
      arrange: { pos: new THREE.Vector3(0, 25, 28), look: new THREE.Vector3(0, 0, -2.5) }
    };
    this.camPos = this.poses.roam.pos.clone();
    this.camLook = this.poses.roam.look.clone();

    s.add(new THREE.HemisphereLight('#ffffff', '#7fae5a', 1.25));
    const sun = new THREE.DirectionalLight('#fff6e0', 1.9);
    sun.position.set(10, 24, 14);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 80 });
    sun.shadow.bias = -0.0005;
    s.add(sun);

    this.buildEnvironment();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  buildEnvironment() {
    const s = this.scene;
    const ground = new THREE.Mesh(new THREE.CircleGeometry(160, 64), new THREE.MeshStandardMaterial({ color: '#9fd46b', roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; s.add(ground);
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(PLAZA_R + 2.5, 72), new THREE.MeshStandardMaterial({ color: '#f4e7c8', roughness: 1 }));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.01; plaza.receiveShadow = true; s.add(plaza);
    const ring = new THREE.Mesh(new THREE.RingGeometry(PLAZA_R + 2.5, PLAZA_R + 3.1, 72), new THREE.MeshStandardMaterial({ color: '#e2cfa3' }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; ring.receiveShadow = true; s.add(ring);
    // 광장 가운데 나침반 무늬
    const star = new THREE.Mesh(new THREE.CircleGeometry(2.2, 4), new THREE.MeshStandardMaterial({ color: '#ffd36b' }));
    star.rotation.x = -Math.PI / 2; star.position.y = 0.03; star.receiveShadow = true; s.add(star);

    const trunkMat = new THREE.MeshStandardMaterial({ color: '#8b5a2b', roughness: 0.9 });
    const leafMats = ['#4caf50', '#3e9b47', '#66bb6a', '#2e8b57'].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, flatShading: true }));
    const addTree = (x, z, sc = 1) => {
      const g = new THREE.Group();
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 1.6, 8), trunkMat); tr.position.y = 0.8; tr.castShadow = true;
      const lf = new THREE.Mesh(Math.random() < 0.5 ? new THREE.ConeGeometry(1.4, 3, 7) : new THREE.IcosahedronGeometry(1.4, 0), leafMats[(Math.random() * 4) | 0]);
      lf.position.y = 2.9; lf.castShadow = true;
      g.add(tr, lf); g.position.set(x, 0, z); g.scale.setScalar(sc); s.add(g);
    };
    for (let i = 0; i < 46; i++) {
      const a = rand(0, Math.PI * 2), rr = rand(17, 40);
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      if (z > -14 && Math.abs(x) < 21) continue; // 화면 앞쪽은 비워 둠
      addTree(x, z, rand(0.9, 1.6));
    }
    const flowerCols = ['#ff6b8b', '#ffd23f', '#ffffff', '#b28dff', '#ff9f43'];
    const fgeo = new THREE.SphereGeometry(0.13, 6, 6);
    for (let i = 0; i < 160; i++) {
      const a = rand(0, Math.PI * 2), rr = rand(PLAZA_R + 3.5, 34);
      const f = new THREE.Mesh(fgeo, new THREE.MeshStandardMaterial({ color: flowerCols[i % 5] }));
      f.position.set(Math.cos(a) * rr, 0.12, Math.sin(a) * rr); s.add(f);
    }
    // 구름
    this.clouds = [];
    const cm = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.95 });
    for (let i = 0; i < 7; i++) {
      const g = new THREE.Group();
      for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.SphereGeometry(rand(1.2, 2), 12, 10), cm); b.position.set(k * 1.6 - 2.4, rand(-0.3, 0.4), rand(-0.6, 0.6)); g.add(b); }
      g.position.set(rand(-45, 45), rand(16, 24), rand(-45, -20)); g.userData.v = rand(0.4, 1); s.add(g); this.clouds.push(g);
    }
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // 좁은 화면이면 조금 뒤로
    const k = Math.max(1, 1.6 / this.camera.aspect);
    this.zoomK = k;
    this.camera.updateProjectionMatrix();
    if (this.onResize) this.onResize();
  }

  poseFor(mode) {
    const p = this.poses[mode];
    const k = this.zoomK || 1;
    return { pos: p.look.clone().add(p.pos.clone().sub(p.look).multiplyScalar(k)), look: p.look.clone() };
  }

  upsert(d) {
    let c = this.chars.get(d.num);
    if (!c) {
      c = new Character(this, d);
      this.chars.set(d.num, c);
      this.scene.add(c.root);
      if (this.mode === 'arrange') { c.benched = true; this.bench(c); }
    } else c.setData(d);
    return c;
  }
  setFace(num, png, bg) { const c = this.chars.get(num); if (c) c.setFace(png, bg); }
  remove(num) { const c = this.chars.get(num); if (c) { c.dispose(); this.chars.delete(num); } }
  clear() { [...this.chars.keys()].forEach(n => this.remove(n)); }
  celebrate(num) { const c = this.chars.get(num); if (c) { c.jump(7); c.wave(); } }

  setRoam() {
    this.mode = 'roam';
    this.chars.forEach(c => {
      c.benched = false; c.label.classList.remove('hide');
      if (c.state !== 'drop') { c.state = 'idle'; c.timer = rand(0.1, 1.2); }
    });
  }

  bench(c) {
    // 결과 화면에서 무응답 캐릭터는 화면 뒤쪽으로
    const i = [...this.chars.keys()].indexOf(c.num);
    c.target.set(-20 + (i % 20) * 2.1, 0, -22 - Math.floor(i / 20) * 2);
    c.label.classList.add('hide');
    if (c.state !== 'drop') c.state = 'goto';
  }

  // groups: [{nums:[], rect:{left,top,right,bottom}}]  (rect = 화면 픽셀 좌표)
  arrange(groups) {
    this.mode = 'arrange';
    const pose = this.poseFor('arrange');
    const cam = this.camera.clone();
    cam.position.copy(pose.pos); cam.lookAt(pose.look); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const rect = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const toGround = (sx, sy) => {
      const ndc = new THREE.Vector2(((sx - rect.left) / rect.width) * 2 - 1, -((sy - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(ndc, cam);
      const out = new THREE.Vector3();
      return ray.ray.intersectPlane(plane, out) ? out : null;
    };
    const placed = new Set();
    groups.forEach(g => {
      const n = g.nums.length; if (!n) return;
      const w = g.rect.right - g.rect.left, h = g.rect.bottom - g.rect.top;
      let k = Math.max(1, Math.min(n, Math.floor(w / 92)));
      while (k < n && Math.ceil(n / k) * 78 > h && k < Math.floor(w / 52)) k++;
      const rows = Math.ceil(n / k);
      const dx = Math.min(w / k, 120);
      const dy = Math.min(120, h / Math.max(rows, 1));
      // 앞줄부터 채우기 (앞줄 = 화면 아래)
      g.nums.forEach((num, i) => {
        const row = Math.floor(i / k), col = i % k;
        const inRow = Math.min(k, n - row * k);
        const sx = (g.rect.left + g.rect.right) / 2 + (col - (inRow - 1) / 2) * dx + (row % 2 ? dx * 0.18 : 0);
        const sy = g.rect.bottom - row * dy;
        const pt = toGround(sx, sy);
        const c = this.chars.get(num);
        if (!c || !pt) return;
        c.target.copy(pt); c.target.y = 0;
        c.state = c.state === 'drop' ? 'drop' : 'goto';
        c.delay = rand(0, 0.5);
        c.benched = false; c.label.classList.remove('hide');
        placed.add(num);
      });
    });
    this.chars.forEach(c => { if (!placed.has(c.num)) { c.benched = true; this.bench(c); } });
  }

  sparkle(pos, color) {
    const N = 26;
    const geo = new THREE.BufferGeometry();
    const arr = new Float32Array(N * 3), vel = [];
    for (let i = 0; i < N; i++) {
      arr[i * 3] = pos.x; arr[i * 3 + 1] = Math.max(pos.y, 0) + 0.5; arr[i * 3 + 2] = pos.z;
      vel.push(new THREE.Vector3(rand(-1, 1), rand(1, 3), rand(-1, 1)).multiplyScalar(2.2));
    }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mat = new THREE.PointsMaterial({ color, size: 0.35, transparent: true, opacity: 1, depthWrite: false });
    const pts = new THREE.Points(geo, mat);
    this.scene.add(pts);
    this.sparks.push({ pts, vel, life: 1.1 });
  }

  tick() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    // 카메라
    const pose = this.poseFor(this.mode);
    if (this.mode === 'roam') pose.pos.x += Math.sin(t * 0.08) * 3;
    this.camPos.lerp(pose.pos, Math.min(1, dt * 2.2));
    this.camLook.lerp(pose.look, Math.min(1, dt * 2.2));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    const list = [...this.chars.values()];
    list.forEach(c => c.update(dt, t, this.camera.position));
    // 서로 밀어내기(돌아다닐 때만)
    if (this.mode === 'roam') {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i].root.position, b = list[j].root.position;
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
        if (d > 0 && d < 1.7) { const push = (1.7 - d) * 0.5; a.x -= dx / d * push; a.z -= dz / d * push; b.x += dx / d * push; b.z += dz / d * push; }
      }
    }
    this.clouds.forEach(c => { c.position.x += c.userData.v * dt; if (c.position.x > 55) c.position.x = -55; });
    this.sparks = this.sparks.filter(s => {
      s.life -= dt;
      const a = s.pts.geometry.attributes.position;
      s.vel.forEach((v, i) => { v.y += GRAV * 0.25 * dt; a.array[i * 3] += v.x * dt; a.array[i * 3 + 1] += v.y * dt; a.array[i * 3 + 2] += v.z * dt; });
      a.needsUpdate = true; s.pts.material.opacity = Math.max(0, s.life);
      if (s.life <= 0) { this.scene.remove(s.pts); s.pts.geometry.dispose(); s.pts.material.dispose(); return false; }
      return true;
    });

    this.renderer.render(this.scene, this.camera);

    // 이름표 위치
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const v = new THREE.Vector3();
    list.forEach(c => {
      v.set(0, 3.35 + this.camera.position.y * 0, 0);
      c.root.localToWorld(v.set(0, c.head.position.y + 1.02, 0));
      v.project(this.camera);
      const vis = v.z < 1 && !c.benched;
      c.label.style.display = vis ? '' : 'none';
      if (vis) {
        const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
        c.label.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
        c.label.style.zIndex = String(1000 + Math.round(c.root.position.z * 10));
      }
    });
  }
}

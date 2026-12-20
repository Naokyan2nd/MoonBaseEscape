// 标题画面的月球：程序生成的陨石坑 / 月海纹理 + 凹凸，侧光打出明暗交界线，缓慢自转
import * as THREE from 'three';

const rand = (a, b) => a + Math.random() * (b - a);

// 等距圆柱投影的月面贴图，分两张：
// 颜色（反照率）——月海暗、高地亮，少量辐射纹；高度——陨石坑（小坑极多、大坑很少），只用来做凹凸
function canvas2d(W, H) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  return [c, c.getContext('2d')];
}
const latStretch = (y, H) => 1 / Math.max(0.3, Math.cos(((y / H) - 0.5) * Math.PI));
// 经度方向首尾相接：靠近左右边缘的图形在另一侧再画一次，球面上就没有接缝
function ellipseWrap(g, W, x, y, rx, ry, rot) {
  for (const dx of [-W, 0, W]) {
    if (x + dx + rx * 3 < 0 || x + dx - rx * 3 > W) continue;
    g.beginPath(); g.ellipse(x + dx, y, rx, ry, rot, 0, Math.PI * 2); g.fill();
  }
}

function albedoMap(W, H) {
  const [c, g] = canvas2d(W, H);
  g.fillStyle = '#b4b2ac';
  g.fillRect(0, 0, W, H);
  // 高地的大尺度明暗起伏
  g.filter = 'blur(40px)';
  for (let i = 0; i < 60; i++) {
    g.fillStyle = Math.random() < 0.5 ? `rgba(80,80,78,${rand(0.05, 0.12)})` : `rgba(210,208,200,${rand(0.05, 0.12)})`;
    ellipseWrap(g, W, rand(0, W), rand(0, H), rand(60, 220), rand(40, 140), rand(0, 3));
  }
  // 月海：几片由许多椭圆叠成的不规则暗区，沿经度散开，转到哪一面都看得到
  g.filter = 'blur(10px)';
  for (let m = 0; m < 9; m++) {
    const cx = (m / 9) * W + rand(0, W / 9), cy = rand(H * 0.28, H * 0.72), R = rand(70, 190);
    for (let k = 0; k < 14; k++) {
      g.fillStyle = `rgba(52,52,54,${rand(0.32, 0.5)})`;
      ellipseWrap(g, W, cx + rand(-R, R), cy + rand(-R, R) * 0.6, rand(R * 0.3, R * 0.8) * latStretch(cy, H), rand(R * 0.25, R * 0.6), rand(0, 3));
    }
  }
  g.filter = 'none';
  // 小陨石坑在反照率上也是亮点 / 暗点（满月时主要靠这个看出坑）
  for (let i = 0; i < 1500; i++) {
    const r = 1 + Math.pow(Math.random(), 5) * 14, y = rand(0, H);
    g.fillStyle = Math.random() < 0.7 ? `rgba(230,228,220,${rand(0.08, 0.25)})` : `rgba(60,60,60,${rand(0.08, 0.2)})`;
    g.beginPath(); g.ellipse(rand(0, W), y, r * latStretch(y, H), r, 0, 0, Math.PI * 2); g.fill();
  }
  // 年轻陨石坑的亮辐射纹
  for (let i = 0; i < 4; i++) {
    const x = rand(0, W), y = rand(H * 0.25, H * 0.8);
    for (let k = 0; k < 50; k++) {
      const a = rand(0, Math.PI * 2), l = rand(40, 220);
      g.strokeStyle = `rgba(240,238,230,${rand(0.04, 0.1)})`;
      g.lineWidth = rand(1, 3);
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l * latStretch(y, H), y + Math.sin(a) * l * 0.6); g.stroke();
    }
    g.fillStyle = 'rgba(245,243,236,0.5)';
    g.beginPath(); g.arc(x, y, rand(3, 6), 0, Math.PI * 2); g.fill();
  }
  // 细颗粒
  const img = g.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 10; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  return c;
}

function heightMap(W, H) {
  const [c, g] = canvas2d(W, H);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, W, H);
  // 撞击坑：碗状凹陷 + 微微隆起的坑缘
  const crater = (x, y, r) => {
    g.save();
    g.translate(x, y);
    g.scale(latStretch(y, H), 1);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
    gr.addColorStop(0, 'rgba(0,0,0,0.42)');
    gr.addColorStop(0.62, 'rgba(0,0,0,0.22)');
    gr.addColorStop(0.84, 'rgba(255,255,255,0.32)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.restore();
  };
  for (let i = 0; i < 9000; i++) crater(rand(0, W), rand(H * 0.03, H * 0.97), 1.2 + Math.pow(Math.random(), 7) * 46);
  g.filter = 'blur(0.6px)';
  g.drawImage(c, 0, 0);
  g.filter = 'none';
  return c;
}

function moonTextures(W = 2048, H = 1024) {
  const map = new THREE.CanvasTexture(albedoMap(W, H));
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const bump = new THREE.CanvasTexture(heightMap(W, H));
  bump.anisotropy = 4;
  return { map, bump };
}

function starField(n = 2600) {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(80);
    pos.set([v.x, v.y, v.z], i * 3);
    const b = Math.pow(Math.random(), 3) * 0.9 + 0.1;
    const warm = Math.random() < 0.3;
    col.set([b, b * (warm ? 0.92 : 0.97), b * (warm ? 0.8 : 1)], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true }));
}

// 静海站：几节舱段、太阳能阵列、发射台上的上升器，外加一圈灯光让它在月面上看得见。
// 作为月球的子物体，跟着自转；转到背面时被月球本身挡住
function glowTex(rgb) {
  const [c, g] = canvas2d(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${rgb},1)`);
  gr.addColorStop(0.25, `rgba(${rgb},0.5)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
function stationModel() {
  const g = new THREE.Group();
  const hull = new THREE.MeshStandardMaterial({ color: 0xdcdedf, roughness: 0.55, metalness: 0.25 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b2a55, roughness: 0.4, metalness: 0.5, emissive: 0x050a1a });
  const r = 0.011;
  const tube = (x, z, len, rotY) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), hull);
    m.rotation.set(0, rotY, Math.PI / 2, 'YXZ');
    m.position.set(x, r, z);
    g.add(m);
  };
  tube(0, 0, 0.07, 0);
  tube(-0.045, 0.018, 0.04, Math.PI / 2);
  tube(0.045, -0.018, 0.04, Math.PI / 2);
  tube(0.02, 0.04, 0.035, 0.3);
  const node = new THREE.Mesh(new THREE.SphereGeometry(r * 1.4, 10, 8), hull); node.position.set(0.045, r, 0.012); g.add(node);
  for (const [x, z] of [[-0.03, -0.05], [0.01, -0.055]]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.002, 0.016), dark);
    p.position.set(x, 0.012, z); p.rotation.x = -0.5; g.add(p);
  }
  const rocket = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.03, 8), hull); rocket.position.set(-0.06, 0.016, 0.05); g.add(rocket);
  const glow = (rgb, size, x, y, z) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(rgb), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    sp.scale.setScalar(size); sp.position.set(x, y, z); g.add(sp);
    return sp;
  };
  glow('255,220,170', 0.09, 0, 0.03, 0);
  glow('255,200,140', 0.035, -0.045, 0.025, 0.02);
  glow('200,230,255', 0.03, 0.045, 0.025, -0.015);
  const beacon = glow('255,60,40', 0.06, 0.02, 0.04, 0.042);
  const padLight = glow('120,255,160', 0.03, -0.06, 0.03, 0.05);
  return { group: g, beacon, padLight };
}

// isVisible：标题画面看不见时不渲染，省显卡
export function initTitleMoon(canvas, isVisible) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); } catch { return; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020304);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  cam.position.set(0, 0, 9);
  scene.add(starField());

  const { map, bump } = moonTextures();
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 160, 120),
    new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 1.4, roughness: 1, metalness: 0 }),
  );
  moon.rotation.z = 0.12;
  moon.rotation.y = 1.3; // 让月海那一面朝向镜头
  scene.add(moon);
  const station = stationModel();
  moon.add(station.group);
  // 太阳从右上方照过来，左下是黑夜面；一点点地球反照
  const sun = new THREE.DirectionalLight(0xfff4e6, 3.2);
  sun.position.set(3.5, 2.2, 5);
  scene.add(sun);
  scene.add(new THREE.AmbientLight(0x1a2233, 0.06));

  const resize = () => {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    // 月球放在右下方，只露出一部分
    const wide = w / h > 1.1;
    moon.position.set(wide ? 3.4 * cam.aspect / 1.7 : 1.2, wide ? -2.1 : -2.6, 0);
    cam.updateProjectionMatrix();
  };
  // 开场时把站放在月球朝向镜头、偏左上方的受光面上，之后随自转慢慢转走
  const placeStation = () => {
    moon.updateMatrixWorld();
    const toCam = cam.position.clone().sub(moon.position).normalize();
    const dirW = toCam.add(new THREE.Vector3(-0.25, 0.35, 0)).normalize();
    const dirL = dirW.applyQuaternion(moon.quaternion.clone().invert());
    station.group.position.copy(dirL.clone().multiplyScalar(2.6 * 1.003));
    station.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirL);
  };
  window.addEventListener('resize', resize);
  resize();
  placeStation();

  let last = performance.now();
  const loop = (now) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!isVisible()) return;
    moon.rotation.y += dt * 0.03;
    station.beacon.material.opacity = Math.sin(now / 450) > 0.3 ? 1 : 0.15;
    station.padLight.material.opacity = 0.6 + 0.4 * Math.sin(now / 700);
    renderer.render(scene, cam);
  };
  requestAnimationFrame(loop);
}

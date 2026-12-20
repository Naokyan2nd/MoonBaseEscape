// 显像管监控画面后处理：桶形畸变、扫描线、噪点、色散、滚动干扰条、信号撕裂
import * as THREE from 'three';

const vert = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const frag = /* glsl */`
precision highp float;
uniform sampler2D tScene;
uniform sampler2D tOSD;
uniform float uUseOSD;
uniform float uTime;
uniform vec2 uRes;
uniform vec2 uSrcRes;
uniform float uNoise;
uniform float uStatic;
uniform float uGlitch;
uniform float uDistort;
uniform float uSat;
uniform float uBright;
uniform float uSeed;
varying vec2 vUv;

float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }

vec2 curve(vec2 uv) {
  uv = uv * 2.0 - 1.0;
  vec2 off = abs(uv.yx) / vec2(5.0, 4.0);
  uv = uv + uv * off * off * uDistort;
  return uv * 0.5 + 0.5;
}

vec3 sampleScene(vec2 uv) {
  return texture2D(tScene, uv).rgb;
}

void main() {
  float t = uTime + uSeed * 17.0;
  vec2 uv = curve(vUv);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  // 行抖动
  float line = floor(uv.y * uSrcRes.y);
  float jit = (rand(vec2(line, floor(t * 24.0))) - 0.5) * (0.0022 + uGlitch * 0.012);
  // 缓慢滚动的干扰条
  float roll = fract(t * 0.045 + uSeed);
  float bd = abs(uv.y - roll);
  float band = smoothstep(0.07, 0.0, bd);
  jit += band * 0.0035 * sin(uv.y * 300.0 + t * 40.0);
  // 信号撕裂块
  float blk = floor(uv.y * 14.0);
  float tear = step(1.0 - uGlitch * 0.35, rand(vec2(blk, floor(t * 14.0))));
  jit += tear * (rand(vec2(blk, t)) - 0.5) * 0.12 * uGlitch;
  vec2 suv = vec2(uv.x + jit, uv.y);

  // 色散
  float ca = 0.0018 + uGlitch * 0.007 + band * 0.002;
  vec3 col;
  col.r = sampleScene(suv + vec2(ca, 0.0)).r;
  col.g = sampleScene(suv).g;
  col.b = sampleScene(suv - vec2(ca, 0.0)).b;
  // 拖影（显像管余辉）
  col += sampleScene(suv - vec2(0.008, 0.0)) * 0.18;
  col += sampleScene(suv - vec2(0.016, 0.0)) * 0.08;
  col /= 1.26;

  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  col *= uBright;
  // 去饱和 + 冷绿色监控调色
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l), col, uSat);
  col *= vec3(0.86, 1.0, 0.9);
  col = (col - 0.5) * 1.12 + 0.5;
  col += band * 0.06;

  // 噪点
  float n = rand(uv * uRes + fract(t * 7.13) * 91.0);
  col += (n - 0.5) * uNoise;
  // 雪花屏（切换信号 / 无信号）
  float sn = rand(floor(uv * uSrcRes * 1.0) + fract(t * 13.7) * 77.0);
  col = mix(col, vec3(sn) * 0.9, clamp(uStatic, 0.0, 1.0));
  // 画面内字幕 / OSD：像录像机一样叠在信号上面（无信号时也清楚），但随画面一起畸变
  if (uUseOSD > 0.5) {
    vec4 osd = texture2D(tOSD, vec2(uv.x + jit * 0.5, uv.y));
    col = mix(col, osd.rgb, osd.a);
  }
  // 扫描线
  float sl = 0.78 + 0.22 * sin(uv.y * uRes.y * 3.14159 * 0.5);
  col *= sl;
  // 光栅竖纹
  col *= 0.93 + 0.07 * sin(uv.x * uRes.x * 3.14159 * 0.66);
  // 暗角
  vec2 vv = uv * (1.0 - uv.yx);
  float vig = pow(clamp(vv.x * vv.y * 16.0, 0.0, 1.0), 0.28);
  col *= vig;
  // 亮度闪烁
  col *= 0.96 + 0.04 * sin(t * 113.0) + 0.02 * rand(vec2(floor(t * 30.0), 1.0));
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

export function createCRT() {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const material = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tScene: { value: null },
      tOSD: { value: null },
      uUseOSD: { value: 0 },
      uTime: { value: 0 },
      uRes: { value: new THREE.Vector2(800, 600) },
      uSrcRes: { value: new THREE.Vector2(384, 288) },
      uNoise: { value: 0.08 },
      uStatic: { value: 0 },
      uGlitch: { value: 0 },
      uDistort: { value: 1 },
      uSat: { value: 0.4 },
      uBright: { value: 1.0 },
      uSeed: { value: 0 },
    },
  });
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
  return {
    material,
    render(renderer, opts) {
      const u = material.uniforms;
      u.tScene.value = opts.scene;
      u.tOSD.value = opts.osd || null;
      u.uUseOSD.value = opts.osd ? 1 : 0;
      u.uTime.value = opts.time;
      u.uRes.value.set(opts.w, opts.h);
      u.uSrcRes.value.set(opts.srcW, opts.srcH);
      u.uNoise.value = opts.noise;
      u.uStatic.value = opts.static;
      u.uGlitch.value = opts.glitch;
      u.uDistort.value = opts.distort ?? 1;
      u.uSat.value = opts.sat ?? 0.4;
      u.uBright.value = opts.bright ?? 1;
      u.uSeed.value = opts.seed ?? 0;
      renderer.render(scene, camera);
    },
  };
}

/**
 * 모집 공고 히어로의 3D 젤리 장면(three.js / WebGL).
 *
 * 이 모듈은 **동적 import 로만** 불러온다(jelly-stage.tsx). three 가 압축해서 170KB 쯤이라,
 * 첫 화면을 그리는 번들에 섞이면 제목과 지원 버튼이 그만큼 늦게 뜬다.
 *
 * ── 젤리 모양 ───────────────────────────────────────────────────────────
 * 잔물결을 지운 2D 윤곽(jelly-outlines.json)을 두께 있게 밀어내고 테두리를 둥근 단면으로 깎는다(ExtrudeGeometry).
 * 곡선에서 바로 나온 면이라 표면·테두리에 굴곡이 없다.
 *
 * ── 젤리 재질: 사실적인 유리가 아니라 일러스트풍 ─────────────────────────────
 * 직접 짠 셰이더(JELLY_FRAGMENT): 몸통은 반투명, 가장자리는 깊고 진하게(+빛 쪽 가는 흰 윤광), 아주 작은 광택 하나.
 * 물리 기반 유리(투과·굴절·환경 반사)는 얇은 가장자리에서 뒤의 점무늬가 굴절돼 얼룩지고 하이라이트가 과하다.
 *
 * ── 캔버스가 히어로 전체를 덮는 이유 ─────────────────────────────────────
 * 히어로 배경(크림 그라디언트 + 점무늬)을 이 장면이 그리고, 포인터 근처의 점이 부푼다. 같은 배경을 CSS 로도
 * 깔아 두므로(로딩 전·WebGL 없음) 캔버스가 나타나는 순간에도 바탕이 튀지 않는다.
 *
 * ── 젤리 위치 ──────────────────────────────────────────────────────────
 * 페이지 레이아웃이 정한 "무대" 요소(stage)의 자리와 크기에 맞춰 놓는다. 무대 안에는 같은 구도의
 * 정지 그림(mark.webp)이 있어서, 3D 가 그 자리에 정확히 겹친 뒤 그림만 사라진다.
 */
import {
  Color,
  ExtrudeGeometry,
  Group,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Shape,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { JellyOutlines } from './jelly-mesh';

/** jelly-outlines.json 의 도형 순서(파이썬 ORDER)와 같다. */
const LOOKS = [
  // 토끼(뒤) · 고양이(앞) · 강아지(가운데). 앞뒤 거리는 윤곽 파일에 들어 있다.
  // color = 몸통, deep = 가장자리(원본 젤리 그림의 원색보다 한 톤 깊게). 셋 다 반투명이라 겹치는 곳에서 뒤 젤리가 비친다
  // — 반투명한 것끼리는 뒤→앞 순서로 그려진다.
  { color: '#3D69F0', deep: '#1A35B5', phase: 0.0 },
  { color: '#F23B30', deep: '#B9181E', phase: 2.1 },
  { color: '#FF972A', deep: '#E5600C', phase: 4.2 },
] as const;

/** 광택이 오는 쪽(카메라 기준 — 젤리가 기울면 광택이 표면을 따라 미끄러진다). */
const LIGHT_DIR = new Vector3(-0.45, 0.75, 0.55).normalize();

/**
 * 윤곽을 밀어내는 두께와 둥근 테두리(구도 폭 2 기준). 전체 두께 = depth + 2×bevelThickness ≈ 0.3.
 * 테두리 폭(bevelSize)은 데이터 파일이 정한다 — 파일의 윤곽이 실루엣을 그만큼 침식한 심이라, 둘이 같아야
 * 부풀린 크기가 원래 실루엣(정지 그림)과 겹친다(build-jelly-mesh.py BEVEL).
 */
const EXTRUDE = { depth: 0.06, bevelThickness: 0.12, bevelSegments: 14 } as const;

/** 세 젤리 사이를 띄우는 배율 — 각 젤리의 중심을 구도 한가운데에서 이만큼 바깥으로 민다(크기는 그대로). */
const SPREAD = 1.15;

const CAMERA_Z = 7;
const FOV = 26;

/** 히어로 CSS 배경과 같은 값(tailwind cream-100 → cream-25, ink-200). */
const BG_TOP = '#F0ECE3';
const BG_BOTTOM = '#FCFBF8';
const DOT = '#D9D5CC';

export interface JellySceneOptions {
  canvas: HTMLCanvasElement;
  /** 캔버스가 덮는 히어로. 크기·포인터 좌표의 기준이다. */
  host: HTMLElement;
  /** 젤리를 놓을 자리. */
  stage: HTMLElement;
  outlines: JellyOutlines;
  /** false 면 한 장만 그린다(움직임 줄이기). 크기가 바뀔 때만 다시 그린다. */
  animate: boolean;
  /** 첫 장이 그려지면 부른다 — 이때 정지 그림을 걷는다. */
  onReady: () => void;
  /** WebGL 이 죽으면 부른다 — 정지 그림으로 되돌린다. */
  onFail: () => void;
}

export interface JellyScene {
  dispose: () => void;
}

const BACKDROP_VERTEX = /* glsl */ `
  void main() {
    // 카메라와 무관하게 화면 전체를 덮는 사각형. 가장 먼 깊이에 둔다.
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`;

const BACKDROP_FRAGMENT = /* glsl */ `
  uniform vec2 uSize;      // 캔버스 CSS px
  uniform float uDpr;
  uniform vec3 uTop;       // sRGB
  uniform vec3 uBottom;
  uniform vec3 uDot;
  uniform vec2 uFocus;     // 젤리 무대 중심(CSS px, 위가 0)
  uniform float uFocusR;
  uniform vec2 uPointer;   // 포인터(CSS px). 없으면 아주 먼 곳.

  vec3 toLinear(vec3 c) {
    return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  }

  void main() {
    vec2 p = gl_FragCoord.xy / uDpr;
    p.y = uSize.y - p.y;

    vec3 bg = mix(uTop, uBottom, clamp(p.y / uSize.y, 0.0, 1.0));

    // 하프톤 점무늬: 젤리 둘레에서 굵고, 멀어질수록 가늘고 옅어진다. 포인터 근처는 살짝 부푼다.
    // 젤리 바로 뒤(df 가 작은 곳)는 비워 둔다 — 반투명한 젤리 너머로 비치면 얼룩처럼 보인다.
    const float S = 15.0;
    vec2 c = (floor(p / S) + 0.5) * S;
    float df = length(c - uFocus) / uFocusR;
    float r = mix(2.6, 0.8, smoothstep(0.45, 1.3, df));
    r += 1.3 * (1.0 - smoothstep(0.0, 160.0, length(c - uPointer)));
    float a = 1.0 - smoothstep(r - 0.7, r + 0.7, length(p - c));
    a *= mix(1.0, 0.45, smoothstep(0.6, 1.6, df)) * smoothstep(0.3, 0.6, df);
    // 히어로 아래 가장자리 160px 에서 점이 사라진다 — 아래 섹션과의 경계에서 점이 뚝 끊기지 않게.
    a *= 1.0 - smoothstep(uSize.y - 160.0, uSize.y - 10.0, p.y);

    vec3 col = mix(bg, uDot, a);
    gl_FragColor = vec4(toLinear(col), 1.0);
    #include <colorspace_fragment>
  }
`;

const JELLY_VERTEX = /* glsl */ `
  uniform vec2 uYRange;  // 이 도형의 아래·위 y(자기 좌표)
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying float vHeight; // 0(바닥) ~ 1(꼭대기)
  void main() {
    vHeight = clamp((position.y - uYRange.x) / (uYRange.y - uYRange.x), 0.0, 1.0);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mv;
  }
`;

/**
 * 일러스트풍 젤리. 몸통은 한 색으로 칠하고 실루엣 가장자리만 깊게, 광택은 아주 작게 — 메시 표면이
 * 드러나지 않고 원본 그림처럼 맑은 덩어리로 보인다.
 */
const JELLY_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;   // 선형 색
  uniform vec3 uDeep;
  uniform vec3 uLight;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying float vHeight;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(-vViewPos);
    float facing = clamp(dot(n, v), 0.0, 1.0);

    // 몸통은 거의 한 색, 실루엣 바로 안쪽의 좁은 띠만 깊은 색. 면 방향으로 넓게 명암을 주면 그림이 아니라
    // 입체 모형처럼 보인다.
    vec3 col = mix(uDeep, uColor, smoothstep(0.0, 0.42, facing));
    // 입체감은 높이로 아주 약하게 — 위는 조금 밝게, 아래는 조금 깊게.
    col *= mix(0.9, 1.06, vHeight);
    // 광택은 아주 작고 옅게.
    float spec = pow(max(dot(n, normalize(uLight + v)), 0.0), 90.0);
    col = mix(col, vec3(1.0), smoothstep(0.55, 0.95, spec) * 0.18);

    // 유리 느낌: 가운데는 은은히 비치고 가장자리로 갈수록 진하고 불투명하다(유리는 비스듬히 볼수록 더 두껍게
    // 보인다). 투명도 변화는 테두리 띠에만 둔다.
    float edge = 1.0 - smoothstep(0.0, 0.5, facing);
    // 빛이 오는 쪽 테두리에 가는 흰 윤광 — 유리 가장자리가 반짝이는 느낌.
    float sheen = smoothstep(0.55, 0.95, edge) * smoothstep(-0.1, 0.6, dot(n, uLight));
    col = mix(col, vec3(1.0), sheen * 0.45);
    float alpha = mix(0.88, 0.98, edge); // 가운데가 너무 비치면 색이 물 빠져 보인다.

    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

export function createJellyScene(opts: JellySceneOptions): JellyScene {
  const { canvas, host, stage, outlines, animate, onReady, onFail } = opts;

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'default' });
  let dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(dpr);

  const scene = new Scene();

  const camera = new PerspectiveCamera(FOV, 1, 0.1, 50);
  camera.position.set(0, 0, CAMERA_Z);

  // ── 배경 ──
  const backdropUniforms = {
    uSize: { value: new Vector2(1, 1) },
    uDpr: { value: dpr },
    uTop: { value: new Color(BG_TOP).convertLinearToSRGB() },
    uBottom: { value: new Color(BG_BOTTOM).convertLinearToSRGB() },
    uDot: { value: new Color(DOT).convertLinearToSRGB() },
    uFocus: { value: new Vector2(0, 0) },
    uFocusR: { value: 300 },
    uPointer: { value: new Vector2(-1e5, -1e5) },
  };
  const backdrop = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: backdropUniforms,
      vertexShader: BACKDROP_VERTEX,
      fragmentShader: BACKDROP_FRAGMENT,
      depthWrite: false,
    })
  );
  backdrop.frustumCulled = false;
  backdrop.renderOrder = -1;
  scene.add(backdrop);

  // ── 젤리 ──
  const group = new Group();
  const jellies = outlines.shapes.map((outline, i) => {
    const look = LOOKS[i] ?? LOOKS[0];
    const pts: Vector2[] = [];
    for (let k = 0; k < outline.points.length; k += 2) {
      pts.push(new Vector2(outline.points[k] ?? 0, outline.points[k + 1] ?? 0));
    }
    const extruded = new ExtrudeGeometry(new Shape(pts), {
      ...EXTRUDE,
      bevelEnabled: true,
      bevelSize: outlines.bevel,
      steps: 1,
    });
    // ExtrudeGeometry 는 면마다 정점을 따로 둬서 그대로 그리면 각진다. 같은 자리 정점을 붙여(uv·법선은 버림)
    // 법선을 다시 구하면 앞면 → 둥근 테두리 → 옆면이 이음매 없이 이어진다.
    extruded.deleteAttribute('uv');
    extruded.deleteAttribute('normal');
    const geometry = mergeVertices(extruded, 1e-5);
    extruded.dispose();
    geometry.computeBoundingBox();
    // 자기 중심을 원점에 — 흔들리고 눌릴 때 제자리를 축으로 돈다.
    const bb = geometry.boundingBox;
    const cx = bb ? (bb.min.x + bb.max.x) / 2 : 0;
    const cy = bb ? (bb.min.y + bb.max.y) / 2 : 0;
    geometry.translate(-cx, -cy, -EXTRUDE.depth / 2);
    geometry.computeVertexNormals();
    // 앞·뒷면 높이의 정점은 법선을 정확히 정면(±z)으로. 평평한 앞면은 길쭉한 삼각형으로 채워지는데, 가장자리
    // 정점의 법선이 테두리 쪽으로 기울어 있으면 그 기울기가 삼각형을 가로질러 번져 가는 줄이 보인다.
    // 둥근 테두리는 그 자리에서 앞면과 수평으로 만나므로 정면 법선이 맞는 값이다.
    const capZ = EXTRUDE.depth / 2 + EXTRUDE.bevelThickness;
    const pos = geometry.getAttribute('position');
    const nor = geometry.getAttribute('normal');
    for (let v = 0; v < pos.count; v++) {
      const z = pos.getZ(v);
      if (Math.abs(z - capZ) < 1e-4) nor.setXYZ(v, 0, 0, 1);
      else if (Math.abs(z + capZ) < 1e-4) nor.setXYZ(v, 0, 0, -1);
    }
    nor.needsUpdate = true;
    geometry.computeBoundingBox();
    const center: [number, number, number] = [cx * SPREAD, cy * SPREAD, outline.z];
    const box = geometry.boundingBox;
    const material = new ShaderMaterial({
      uniforms: {
        uYRange: { value: new Vector2(box?.min.y ?? -1, box?.max.y ?? 1) },
        uColor: { value: new Color(look.color) }, // Color 는 sRGB 문자열을 선형으로 바꿔 담는다
        uDeep: { value: new Color(look.deep) },
        uLight: { value: LIGHT_DIR },
      },
      vertexShader: JELLY_VERTEX,
      fragmentShader: JELLY_FRAGMENT,
      transparent: true,
    });
    const mesh = new Mesh(geometry, material);
    mesh.position.set(...center);
    group.add(mesh);
    // base/scale 은 resize 가 원근 보정을 넣어 다시 정한다.
    return { mesh, phase: look.phase, center, base: new Vector3(...center), scale: 1 };
  });
  scene.add(group);

  // ── 배치 ──
  const focus = new Vector2();
  const resize = () => {
    const rect = host.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    const s = stage.getBoundingClientRect();
    const cx = s.left - rect.left + s.width / 2;
    const cy = s.top - rect.top + s.height / 2;
    focus.set(cx, cy);
    backdropUniforms.uSize.value.set(w, h);
    backdropUniforms.uFocus.value.set(cx, cy);
    backdropUniforms.uFocusR.value = Math.max(s.width, s.height) * 0.85;

    // z=0 평면에서 CSS 1px 이 몇 월드 단위인가.
    const unitsPerPx = (2 * CAMERA_Z * Math.tan((FOV * Math.PI) / 360)) / h;
    group.position.set((cx - w / 2) * unitsPerPx, -(cy - h / 2) * unitsPerPx, 0);
    // 구도 폭이 2 이므로 반으로 나눈다.
    const gs = ((s.width * unitsPerPx) / 2) * 0.88; // 떠다닐 자리를 남기려고 무대보다 조금 작게
    group.scale.setScalar(gs);

    // 원근 보정: 앞뒤로 벌려 놓은 젤리는 카메라에 가까울수록 크게 보여 정지 그림(같은 구도)과 어긋난다.
    // z 만큼 작게 하고 화면 중심 쪽으로 당겨, 멈춘 자세에서 정면 실루엣이 그림과 겹치게 한다.
    for (const j of jellies) {
      const z = j.center[2] * gs;
      const k = (CAMERA_Z - z) / CAMERA_Z;
      const wx = group.position.x + j.center[0] * gs;
      const wy = group.position.y + j.center[1] * gs;
      j.base.set((wx * k - group.position.x) / gs, (wy * k - group.position.y) / gs, j.center[2]);
      j.scale = k;
      j.mesh.position.copy(j.base);
      j.mesh.scale.setScalar(k);
    }
  };

  // ── 포인터: 젤리가 포인터 쪽으로 살짝 기운다(위치까지 따라가면 제목·버튼 쪽으로 넘어온다) ──
  const pointer = { x: 0, y: 0, active: false, px: -1e5, py: -1e5 };
  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const rect = host.getBoundingClientRect();
    pointer.px = e.clientX - rect.left;
    pointer.py = e.clientY - rect.top;
    pointer.x = Math.max(-1, Math.min(1, (pointer.px - focus.x) / (rect.width / 2)));
    pointer.y = Math.max(-1, Math.min(1, (pointer.py - focus.y) / (rect.height / 2)));
    pointer.active = pointer.py >= 0 && pointer.py <= rect.height;
  };
  const onPointerLeave = () => {
    pointer.active = false;
  };

  // ── 루프 ──
  let raf = 0;
  let looping = animate;
  let visible = true;
  let disposed = false;
  let ready = false;
  const tilt = new Vector3();
  const smoothPointer = new Vector2(-1e5, -1e5);
  const pointerTarget = new Vector2();
  const start = performance.now();
  let last = start;
  // 느린 기기 감지: 처음 몇 초의 프레임 간격이 길면 해상도를 낮추고, 그래도 느리면 멈춘다.
  const slow = { frames: 0, sum: 0, stage: 0 };

  const frame = (now: number) => {
    const t = (now - start) / 1000;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (animate) {
      // 포인터를 따라 기우는 정도(라디안). 화면 끝에서 좌우 약 46°, 위아래 약 30°.
      const tx = pointer.active ? pointer.x * 0.8 : Math.sin(t * 0.45) * 0.28;
      const ty = pointer.active ? pointer.y * 0.52 : Math.sin(t * 0.33) * 0.15;
      const k = 1 - Math.exp(-dt * 4);
      tilt.x += (ty - tilt.x) * k;
      tilt.y += (tx - tilt.y) * k;
      group.rotation.set(tilt.x, tilt.y, 0);

      // 젤리마다 따로 떠다닌다. 주기를 젤리마다 어긋나게(phase) 두어 셋이 같이 움직이지 않는다.
      // 단위는 구도 폭 2 기준.
      for (const { mesh, phase, base, scale } of jellies) {
        mesh.position.x = base.x + Math.sin(t * 0.55 + phase * 1.3) * 0.044;
        mesh.position.y = base.y + Math.sin(t * 0.9 + phase) * 0.0875;
        mesh.rotation.z = Math.sin(t * 0.6 + phase) * 0.1125;
        mesh.rotation.y = Math.sin(t * 0.4 + phase * 0.7) * 0.175;
        // 말랑한 느낌: 눌렸다 펴진다(부피는 대충 유지).
        const squash = Math.sin(t * 1.7 + phase) * 0.0375;
        mesh.scale.set(scale * (1 - squash * 0.5), scale * (1 + squash), scale * (1 - squash * 0.5));
      }

      // 점무늬가 부푸는 자리는 포인터를 조금 늦게 따라간다. 포인터가 들어오는 순간에는 바로 그 자리로.
      if (!pointer.active) smoothPointer.set(-1e5, -1e5);
      else if (smoothPointer.x < -1e4) smoothPointer.set(pointer.px, pointer.py);
      else smoothPointer.lerp(pointerTarget.set(pointer.px, pointer.py), Math.min(1, k * 1.5));
      backdropUniforms.uPointer.value.copy(smoothPointer);
    }

    renderer.render(scene, camera);
    if (!ready) {
      ready = true;
      onReady();
    }

    if (animate && t > 1.5 && slow.stage < 2) {
      slow.frames += 1;
      slow.sum += dt;
      if (slow.frames === 90) {
        const avg = slow.sum / slow.frames;
        slow.frames = 0;
        slow.sum = 0;
        if (avg > 0.04) {
          slow.stage += 1;
          if (slow.stage === 1 && dpr > 1) {
            dpr = 1;
            renderer.setPixelRatio(dpr);
            backdropUniforms.uDpr.value = dpr;
            resize();
          } else {
            // 해상도를 낮춰도 느리면 움직임을 접고 지금 장면을 그대로 둔다.
            stopLoop();
            return;
          }
        } else {
          slow.stage = 2; // 충분히 빠르다 — 더 재지 않는다.
        }
      }
    }

    if (looping && visible && !disposed) raf = requestAnimationFrame(frame);
  };
  const stopLoop = () => {
    looping = false;
    cancelAnimationFrame(raf);
  };
  const kick = () => {
    if (disposed) return;
    cancelAnimationFrame(raf);
    if (looping && visible) raf = requestAnimationFrame(frame);
    else raf = requestAnimationFrame(() => renderer.render(scene, camera));
  };

  const resizeObserver = new ResizeObserver(() => {
    resize();
    if (!looping) kick();
  });
  resizeObserver.observe(host);
  resizeObserver.observe(stage);

  // 화면 밖이거나 탭이 숨으면 멈춘다 — 배터리.
  const io = new IntersectionObserver(([entry]) => {
    visible = (entry?.isIntersecting ?? true) && !document.hidden;
    if (visible) kick();
    else cancelAnimationFrame(raf);
  });
  io.observe(host);
  const onVisibility = () => {
    visible = !document.hidden;
    if (visible) kick();
    else cancelAnimationFrame(raf);
  };
  document.addEventListener('visibilitychange', onVisibility);

  const onContextLost = (e: Event) => {
    e.preventDefault();
    stopLoop();
    onFail();
  };
  canvas.addEventListener('webglcontextlost', onContextLost);

  if (animate) {
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onPointerLeave);
  }

  resize();
  raf = requestAnimationFrame(frame);

  return {
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      for (const { mesh } of jellies) {
        mesh.geometry.dispose();
        (mesh.material as ShaderMaterial).dispose();
      }
      backdrop.geometry.dispose();
      (backdrop.material as ShaderMaterial).dispose();
      renderer.dispose();
    },
  };
}

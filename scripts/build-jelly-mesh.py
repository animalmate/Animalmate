"""
모집 공고 히어로의 3D 젤리 윤곽(public/landing/jelly-outlines.json)을 만든다.

  python -I scripts/build-jelly-mesh.py            # → public/landing/jelly-outlines.json
  python -I scripts/build-jelly-mesh.py <debug-dir> # 원본 그림 위에 윤곽을 그린 미리보기 PNG 도

필요한 것: Python 3.10+, Pillow, numpy, scipy, matplotlib(contourpy). 산출물은 커밋돼 있어 **평소에는 돌릴 일이
없다** — 젤리 마크 그림이 바뀌었을 때만 돌린다.

── 왜 "윤곽"만 내보내나 ─────────────────────────────────────────────
입체는 브라우저가 이 윤곽을 **두께 있게 밀어내고 테두리를 둥글게 깎아** 만든다(three ExtrudeGeometry, jelly-scene.ts).
매끈한 곡선을 밀어낸 것이라 표면·테두리에 굴곡이 생길 여지가 없다. 젤리 마크는 렌더링된 그림뿐이고
원본 3D 파일이 없다.

── 처리 ─────────────────────────────────────────────────────────────
1. 원본 젤리 마크에서 세 동물의 실루엣을 가른다. 앞 젤리에 가려진 윤곽은 **상상해서** 잇는다(build_masks).
2. 윤곽을 호 길이로 고르게 나눈 뒤 **푸리에 저역 통과**로 잔물결을 지운다 — 귀·홈 같은 큰 형태는 남는다.
3. 구도 좌표(폭 2, 위가 +)로 바꿔 반시계 방향 점열로 내보낸다. 앞뒤(z)도 여기서 정한다.

── 출력(JSON) ──────────────────────────────────────────────────────
  { "version": 3, "bevel": 0.06, "shapes": [ { "name": "rabbit", "z": -0.2, "points": [x0, y0, x1, y1, …] }, … ] }
points 는 실루엣을 bevel 만큼 침식한 심의 윤곽이다(BEVEL 주석).
순서는 ORDER(토끼·고양이·강아지) — 런타임 색 순서와 같다.
"""

import json
import sys
from pathlib import Path

import contourpy
import numpy as np
from matplotlib.path import Path as MplPath
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'design' / 'assets' / 'logo-shapes.png'
OUT = ROOT / 'public' / 'landing' / 'jelly-outlines.json'

# (마스크 키, 이름, z). 앞뒤: 고양이가 맨 앞, 강아지가 그 뒤, 토끼가 맨 뒤(원본 그림).
# 두께(런타임 EXTRUDE 합계 ~0.3)보다 넉넉히 벌려 겹치는 자리에서 서로 파고들지 않게 한다.
ORDER = (('blue', 'rabbit', -0.2), ('red', 'cat', 0.2), ('orange', 'dog', -0.16))
HARMONICS = 40  # 푸리에 저역 통과의 폭. 줄이면 더 둥글어지고(귀 끝·홈이 무뎌진다), 늘리면 잔물결이 남는다.
# 둥근 테두리 폭(구도 단위). 런타임 ExtrudeGeometry 의 bevelSize 로 그대로 넘긴다.
# 내보내는 윤곽은 원래 실루엣을 이만큼 **침식한 심(芯)** 이고, 런타임이 이만큼 밖으로 둥글게 부풀려 원래 크기가 된다.
# 브라우저에서 안쪽으로 줄이면(bevelOffset 음수) 오목하게 꺾인 곳에서 곡선이 꼬여 앞면에 줄이 생기지만,
# 이미지 침식은 꼬이지 않는다. 너무 키우면 가는 귀의 심이 바늘처럼 뾰족해져 귀 끝이 모서리 지게 부푼다.
BEVEL = 0.06
POINTS = 240  # 내보낼 점 수(도형마다)


def hue_masks(rgba: np.ndarray) -> dict[str, np.ndarray]:
    rgb = rgba[..., :3]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = np.maximum(mx - mn, 1e-6)
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    on = rgba[..., 3] > 0.5
    # 빨강과 주황은 색상각만으로 못 가른다. 빨강 귀가 주황 앞에 겹친 자리는 주황이 비쳐 색상각이
    # 14~18° 로 올라가 주황으로 분류된다. 초록/빨강 비율(G/R)이 둘을 깨끗이 가른다:
    # 주황 0.43~0.53, 빨강(주황 위에 겹친 귀 포함) 0.15~0.33 — 실측.
    # 비율은 **14~60° 구간에서만** 쓴다. 14° 아래와 300° 이상(빨강 너머로 파랑이 비친 보랏빛·검붉은
    # 자리, 분홍빛 반사광)은 비율과 무관하게 빨강이다 — 전부 비율로 거르면 빨강 왼쪽이 통째로 빠진다.
    ratio = g / np.maximum(r, 1e-6)
    band = (h >= 14) & (h < 60)
    return {
        'blue': on & (h >= 180) & (h < 300),
        'red': on & ((h >= 300) | (h < 14) | (band & (ratio <= 0.38))),
        'orange': on & band & (ratio > 0.38),
    }


def largest(mask: np.ndarray) -> np.ndarray:
    lab, n = ndimage.label(mask)
    if n == 0:
        raise SystemExit('빈 마스크')
    sizes = ndimage.sum(mask, lab, range(1, n + 1))
    return lab == (int(np.argmax(sizes)) + 1)


def smooth(mask: np.ndarray, sigma: float = 3.0) -> np.ndarray:
    """가장자리 계단을 없앤 0~1 실수 마스크. 0.5 등고선이 윤곽이다."""
    return ndimage.gaussian_filter(mask.astype(float), sigma)


def hsv(rgba: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(색상각 0~360, 채도 0~1, 명도 0~1)."""
    rgb = rgba[..., :3]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = np.maximum(mx - mn, 1e-6)
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return h, (mx - mn) / np.maximum(mx, 1e-6), mx


def polygon_mask(poly: np.ndarray, shape: tuple[int, ...]) -> np.ndarray:
    """닫힌 다각형((x, y) 점들) 안쪽을 마스크로."""
    x0, y0 = np.floor(poly.min(0)).astype(int)
    x1, y1 = np.ceil(poly.max(0)).astype(int) + 1
    x0, y0 = max(x0, 0), max(y0, 0)
    x1, y1 = min(x1, shape[1]), min(y1, shape[0])
    yy, xx = np.mgrid[y0:y1, x0:x1]
    out = np.zeros(shape[:2], bool)
    out[y0:y1, x0:x1] = MplPath(poly).contains_points(np.column_stack([xx.ravel(), yy.ravel()])).reshape(yy.shape)
    return out


def bezier(A: np.ndarray, tA: np.ndarray, B: np.ndarray, tB: np.ndarray, handle: float) -> np.ndarray:
    """A 에서 tA 방향으로 출발해 B 에 tB 방향으로 도착하는 3차 베지어(끝점 제외)."""
    tA, tB = tA / np.linalg.norm(tA), tB / np.linalg.norm(tB)
    L = handle * np.linalg.norm(B - A)
    P1, P2 = A + tA * L, B - tB * L
    t = np.linspace(0.0, 1.0, 48)[1:-1, None]
    return (1 - t) ** 3 * A + 3 * (1 - t) ** 2 * t * P1 + 3 * (1 - t) * t**2 * P2 + t**3 * B


def complete_occluded(core: np.ndarray, occluder: np.ndarray, tol: float = 10.0, pad: int = 5,
                      handle: float = 0.42, span: int = 7,
                      via: tuple[float, float, tuple[float, float], tuple[float, float]] | None = None) -> np.ndarray:
    """앞 젤리에 가려져 끊긴 윤곽을 **상상해서** 잇는다.

    보이는 픽셀을 늘이거나(볼록 껍질·좌우 대칭) 가려진 자리를 보이는 색으로 메우면, 앞 젤리의 테두리와
    굴절로 휜 모양을 그대로 베끼게 된다. 그래서 윤곽선 자체를 잇는다: 보이는 윤곽이 앞 젤리에 닿는 두 끝점에서,
    **각자 가던 방향 그대로**
    출발하고 도착하는 3차 베지어 곡선을 긋는다. 끝점에서 접선이 이어지므로 꺾임 없이 매끈하게 돌아간다.

    - tol: 앞 젤리에서 이 거리(px) 안의 윤곽점은 "가려진 자리"로 본다.
    - pad: 가려진 구간을 양쪽으로 이만큼 더 넓힌다 — 맞닿은 바로 그 자리의 윤곽은 앞 젤리 때문에 휘어 있다.
    - handle: 베지어 손잡이 길이(두 끝점 거리 대비). 0.42 면 사분원에 가깝게 둥글다. 키우면 불룩해진다.
    - span: 끝점의 진행 방향을 이만큼 앞선 점들로 잰다.
    - via: (x, y, 도착 방향, 출발 방향) — 가려진 구간 안에 **꺾이는 점**(홈)이 있을 때. 곡선 하나로 이으면
      홈이 메워져 귀와 머리가 한 덩어리가 된다(강아지 왼쪽 귀). 그 점에서 두 곡선으로 나눠 잇고,
      도착·출발 방향을 다르게 줘서 오목하게 꺾는다.
    """
    loop = resample(max(contourpy.contour_generator(z=smooth(core, 1.5), line_type='Separate').lines(0.5), key=len), 3.0)
    n = len(loop)
    dist = ndimage.distance_transform_edt(~occluder)
    flag = ndimage.map_coordinates(dist, [loop[:, 1], loop[:, 0]], order=1) < tol
    if not flag.any():
        return core
    # 원형 배열에서 넓히기·작은 틈 메우기(짧은 보이는 조각은 방향을 믿을 수 없다).
    wrap = lambda a: np.concatenate([a[-40:], a, a[:40]])  # noqa: E731
    f = ndimage.binary_dilation(wrap(flag), iterations=pad)
    f = ndimage.binary_closing(f, structure=np.ones(15))[40:-40]
    if f.all():
        raise SystemExit('윤곽 전체가 가려져 있다 — 이을 끝점이 없다')

    start = next(i for i in range(n) if not f[i] and f[i - 1])
    pts: list[np.ndarray] = []
    i, walked = start, 0
    while walked < n:
        if not f[i]:
            pts.append(loop[i])
            i, walked = (i + 1) % n, walked + 1
            continue
        a = (i - 1) % n
        while f[i] and walked < n:
            i, walked = (i + 1) % n, walked + 1
        b = i
        A, B = loop[a], loop[b]
        tA = A - loop[(a - span) % n]
        tB = loop[(b + span) % n] - B
        if via is None:
            pts.extend(bezier(A, tA, B, tB, handle))
        else:
            N = np.array(via[:2], float)
            pts.extend(bezier(A, tA, N, np.array(via[2], float), handle))
            pts.append(N)
            pts.extend(bezier(N, np.array(via[3], float), B, tB, handle))
    return polygon_mask(np.array(pts), core.shape)


def build_masks(rgba: np.ndarray) -> dict[str, np.ndarray]:
    raw = hue_masks(rgba)
    h, sat, _ = hsv(rgba)
    orange = ndimage.binary_fill_holes(largest(raw['orange']))
    # 빨강 가장자리의 주황빛 반사광은 빨강 몫이다(주황 본체와 이어지지 않은 조각들).
    red = ndimage.binary_fill_holes(largest(raw['red'] | (raw['orange'] & ~orange)))
    # 토끼 중 **믿을 수 있는 부분**은 섞이지 않은 파랑뿐이다. 고양이 너머로 토끼가 비친 자리는 채도가 낮고
    # 보라 쪽으로 기운다(색상각 265° 이상) — 그건 토끼의 윤곽이 아니라 **고양이의 몸**이다(반투명한 앞 젤리).
    # 섞인 색으로 거르는 건 **고양이 근처에서만** 한다. 토끼 바닥의 반투명한 테두리도 채도가 낮아서,
    # 어디서나 거르면 바닥선에 턱이 생긴다.
    pure_blue = raw['blue'] & (sat > 0.45) & (h >= 200) & (h < 265)
    near_red = ndimage.binary_dilation(red, iterations=30)
    blue_core = ndimage.binary_fill_holes(largest(pure_blue | (raw['blue'] & ~near_red)))
    tinted = raw['blue'] & ~blue_core & near_red
    red = ndimage.binary_fill_holes(ndimage.binary_closing(largest(red | tinted), iterations=4))

    # 고양이(맨 앞)가 토끼 몸통 오른쪽과 강아지 왼쪽 아래를 가린다. 끊긴 윤곽을 잇는다.
    blue = complete_occluded(blue_core, red)
    # 강아지 왼쪽 귀: 귀와 머리를 가르는 주름(원본 x≈740~760 세로 선)의 아래 끝에 오른쪽 귀처럼 홈이 있다.
    # 귀 아랫선이 오른쪽 위로 올라와 홈에 닿고, 머리 옆선이 홈에서 아래로 내려간다. 좌표는 원본(1280px) 기준,
    # 고양이 귀 바로 뒤라 정면에서는 안 보이는 자리다.
    orange = complete_occluded(orange, red, via=(768.0, 618.0, (1.0, -0.55), (0.3, 1.0)))
    # 반사광 자국으로 생긴 작은 패임을 닫는다.
    out = {}
    for k, m in (('blue', blue), ('red', red), ('orange', orange)):
        m = ndimage.binary_closing(m, iterations=6)
        out[k] = ndimage.binary_fill_holes(smooth(m, 4.0) > 0.5)
    return out


def resample(loop: np.ndarray, spacing: float) -> np.ndarray:
    seg = np.diff(loop, axis=0)
    dist = np.concatenate([[0.0], np.cumsum(np.hypot(seg[:, 0], seg[:, 1]))])
    total = dist[-1]
    count = max(int(total / spacing), 24)
    t = np.linspace(0.0, total, count, endpoint=False)
    return np.column_stack([np.interp(t, dist, loop[:, 0]), np.interp(t, dist, loop[:, 1])])


class ToWorld:
    """원본 그림 px ↔ 구도 좌표(폭 2, 위가 +)."""

    def __init__(self, union: np.ndarray) -> None:
        ys, xs = np.nonzero(union)
        self.cx, self.cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
        self.s = 2.0 / (xs.max() - xs.min())

    def __call__(self, px, py):
        return (px - self.cx) * self.s, -(py - self.cy) * self.s

    def inverse(self, x, y):
        return x / self.s + self.cx, -y / self.s + self.cy


def smooth_outline(mask: np.ndarray) -> np.ndarray:
    """마스크의 바깥 윤곽을 잔물결 없는 매끈한 닫힌 곡선으로((x, y) 점열, 원본 px)."""
    loop = max(contourpy.contour_generator(z=smooth(mask, 2.0), line_type='Separate').lines(0.5), key=len)
    perim = np.sum(np.hypot(*np.diff(loop, axis=0).T))
    dense = resample(loop, perim / 2048)
    z = dense[:, 0] + 1j * dense[:, 1]
    k = np.fft.fftfreq(len(z)) * len(z)
    # 가우시안으로 부드럽게 깎는다 — 칼같이 자르면 홈 근처에 물결(깁스 현상)이 생긴다.
    zs = np.fft.ifft(np.fft.fft(z) * np.exp(-((k / HARMONICS) ** 2)))
    # 닫힌 곡선을 **정확히 POINTS 등분**한다. 간격으로 나누면 끝에서 남는 자투리 때문에 마지막 점이 첫 점 바로 옆에
    # 하나 더 찍혀, 그 자리에 가짜 꺾임이 생겼다.
    closed = np.vstack([zs.real, zs.imag]).T
    closed = np.vstack([closed, closed[:1]])
    dist = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(closed, axis=0).T))])
    t = np.linspace(0.0, dist[-1], POINTS, endpoint=False)
    return np.column_stack([np.interp(t, dist, closed[:, 0]), np.interp(t, dist, closed[:, 1])])


def main() -> None:
    debug = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    rgba = np.asarray(Image.open(SRC).convert('RGBA')).astype(float) / 255.0
    masks = build_masks(rgba)
    to_world = ToWorld(masks['blue'] | masks['red'] | masks['orange'])

    shapes = []
    outlines = {}
    r_px = BEVEL / to_world.s
    for key, name, z in ORDER:
        core = ndimage.distance_transform_edt(masks[key]) > r_px
        px = smooth_outline(core)
        # 런타임이 만들 실루엣(심을 bevel 만큼 부풀린 것)이 원래 실루엣과 얼마나 겹치나.
        grown = ndimage.distance_transform_edt(~polygon_mask(px, core.shape)) <= r_px
        outlines[key] = px
        iou = (grown & masks[key]).sum() / (grown | masks[key]).sum()
        wx, wy = to_world(px[:, 0], px[:, 1])
        if np.sum(wx * np.roll(wy, -1) - np.roll(wx, -1) * wy) < 0:  # 시계 방향이면 뒤집어 반시계로
            wx, wy = wx[::-1], wy[::-1]
        flat = np.column_stack([wx, wy]).ravel()
        shapes.append({'name': name, 'z': z, 'points': [round(float(v), 4) for v in flat]})
        print(f'{name}: 점 {len(px)} · 실루엣 일치 IoU {iou:.3f}')

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({'version': 3, 'bevel': BEVEL, 'shapes': shapes}, separators=(',', ':')), encoding='utf-8')
    print(f'→ {OUT.relative_to(ROOT)} ({OUT.stat().st_size / 1024:.1f} KB)')

    if debug:
        img = Image.open(SRC).convert('RGBA')
        bg = Image.new('RGBA', img.size, (255, 255, 255, 255))
        bg.alpha_composite(img)
        bg = Image.blend(bg.convert('RGB'), Image.new('RGB', img.size, (255, 255, 255)), 0.45)
        draw = ImageDraw.Draw(bg)
        cols = {'blue': (0, 40, 200), 'red': (200, 0, 0), 'orange': (230, 120, 0)}
        for key, px in outlines.items():
            draw.line([tuple(p) for p in np.vstack([px, px[:1]])], fill=cols[key], width=4)
        debug.mkdir(parents=True, exist_ok=True)
        bg.crop((100, 260, 1240, 980)).save(debug / 'outlines.png')
        print(f'미리보기 → {debug / "outlines.png"}')


if __name__ == '__main__':
    main()

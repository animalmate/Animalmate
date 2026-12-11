"""archify 가 내보낸 구성도 SVG 의 글꼴(JetBrains Mono)을 Pretendard 부분집합으로 바꾼다.

README 구성도(architecture-light.svg / architecture-dark.svg)를 다시 만드는 순서:
  1. archify(https://github.com/tt-a1i/archify)로 architecture.archify.json 을 렌더한다.
       node <archify>/bin/archify.mjs finalize architecture architecture.archify.json <out.html> --quality showcase
  2. 라이트·다크 SVG 로 내보낸다.
       node <archify>/bin/export-svg.mjs <out.html> light.svg light   (dark 도 같은 방법)
  3. 이 스크립트로 글꼴을 바꾼다(fontTools 필요: pip install fonttools).
       python -I swap-diagram-font.py PretendardVariable.ttf LICENSE light.svg architecture-light.svg
     글꼴: npm 패키지 pretendard@1.3.9 의 dist/public/variable/PretendardVariable.ttf
     LICENSE: https://github.com/orioncactus/pretendard 의 LICENSE (SVG metadata 에 함께 들어간다)

GitHub README 의 <img> 는 외부 글꼴을 불러오지 못하므로, 그림에 쓰인 글자만 잘라 SVG 안에 넣는다.
"""
import base64
import html
import io
import re
import sys

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

FAMILY = "AM Diagram Sans"  # Pretendard 는 예약 글꼴명(RFN)이라 잘라낸 사본에는 다른 이름을 쓴다
STACK = (
    f"'{FAMILY}', 'Pretendard Variable', Pretendard, -apple-system, 'Apple SD Gothic Neo', "
    "'Malgun Gothic', 'Noto Sans KR', sans-serif"
)


def text_chars(svg: str) -> set[str]:
    chars: set[str] = set()
    for m in re.finditer(r"<text\b[^>]*>(.*?)</text>", svg, re.S):
        inner = re.sub(r"<[^>]+>", "", m.group(1))
        chars |= set(html.unescape(inner))
    chars |= {chr(c) for c in range(0x20, 0x7F)}
    chars |= set("·…→←↑↓")
    return chars


def subset_font(path: str, chars: set[str]) -> bytes:
    font = TTFont(path)
    font = instancer.instantiateVariableFont(font, {"wght": (400, 700)})
    opts = Options()
    opts.flavor = "woff"
    opts.layout_features = ["kern", "liga", "calt", "ccmp", "locl", "mark", "mkmk"]
    opts.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14, 16, 17]
    opts.notdef_outline = True
    sub = Subsetter(opts)
    sub.populate(unicodes=[ord(c) for c in chars])
    sub.subset(font)
    for rec in font["name"].names:
        if rec.nameID in (1, 3, 4, 6, 16, 17, 25):
            s = rec.toUnicode()
            s = s.replace("Pretendard Variable", FAMILY).replace("PretendardVariable", FAMILY.replace(" ", ""))
            s = s.replace("Pretendard", FAMILY)
            rec.string = s
    font.flavor = "woff"
    buf = io.BytesIO()
    font.save(buf)
    data = buf.getvalue()

    buf.seek(0)
    medium = instancer.instantiateVariableFont(TTFont(buf), {"wght": 500})
    cmap, hmtx, upm = medium.getBestCmap(), medium["hmtx"], medium["head"].unitsPerEm

    def measure(text: str, size: float) -> float:
        return sum(hmtx[cmap[ord(ch)]][0] for ch in text if ord(ch) in cmap) * size / upm

    return data, measure


def main() -> None:
    font_path, license_path, src, dst = sys.argv[1:5]
    svg = open(src, encoding="utf-8").read()

    # 노드 밑 설명(sublabel)·태그: 고정폭에 맞춰 줄여 둔 크기를 비례폭 기준으로 되돌린다
    svg = re.sub(r'(<text [^>]*class="t-muted" font-size=")(9|9\.\d+)(")', r"\g<1>10.5\3", svg)
    svg = re.sub(r'(<text [^>]*class="t-(?:frontend|backend|database|cloud|external|security|messagebus)" font-size=")7(")', r"\g<1>7.5\2", svg)
    # 고정폭 기준으로 늘려 맞춘 글자 폭 지정은 지운다(비례폭에서는 글자가 찌그러진다)
    svg = re.sub(r'\s(?:textLength|lengthAdjust)="[^"]*"', "", svg)

    woff, measure = subset_font(font_path, text_chars(svg))

    # 선 위 라벨: 크기를 10px 로 맞추고, 바탕 상자를 실제 글자 폭 + 좌우 6px 로 다시 잰다
    edge_re = re.compile(
        r'(<rect x=")([\d.]+)(" y="[\d.]+" width=")([\d.]+)(" height="[\d.]+" rx="3" class="c-mask"/>\s*'
        r'<text x=")([\d.]+)(" y="[\d.]+" class="t-edge-[a-z]+" font-size=")([\d.]+)(" font-weight="500" text-anchor="middle">)([^<]*)(</text>)'
    )

    def fit(m: re.Match) -> str:
        cx, label = float(m.group(6)), html.unescape(m.group(10))
        w = round(measure(label, 10) + 12, 1)
        return (m.group(1) + f"{cx - w / 2:.1f}" + m.group(3) + f"{w}" + m.group(5) + m.group(6) + m.group(7)
                + "10" + m.group(9) + m.group(10) + m.group(11))

    svg, fitted = edge_re.subn(fit, svg)
    print(f"edge labels fitted: {fitted}")
    face = (
        f"@font-face {{ font-family: '{FAMILY}'; font-style: normal; font-weight: 400 700; "
        f"src: url(data:font/woff;base64,{base64.b64encode(woff).decode()}) format('woff'); }}\n"
    )

    before = svg.count("@font-face")
    svg = re.sub(r"/\*\s*JetBrains Mono variable WOFF2 subsets.*?\*/\s*", "", svg, count=1, flags=re.S)
    svg = re.sub(r"@font-face\s*\{[^}]*JetBrains Mono[^}]*\}\s*", "", svg)
    svg = re.sub(r"(svg \{ font-family: )[^;]*(;)", lambda m: m.group(1) + STACK + m.group(2), svg)
    svg = svg.replace("<style>", "<style>\n" + face, 1)
    if "JetBrains Mono" in re.sub(r"/\*.*?\*/", "", svg.split("<metadata", 1)[0], flags=re.S):
        raise SystemExit("JetBrains Mono 참조가 남아 있다")

    notice = open(license_path, encoding="utf-8").read()
    svg = svg.replace(
        "</metadata>",
        html.escape(
            "\n\nEmbedded font subset derived from Pretendard (renamed: " + FAMILY + ").\n" + notice
        )
        + "</metadata>",
        1,
    )
    open(dst, "w", encoding="utf-8", newline="\n").write(svg)
    print(f"{dst}: removed {before} faces, font {len(woff)} bytes, svg {len(svg.encode())} bytes")


if __name__ == "__main__":
    main()

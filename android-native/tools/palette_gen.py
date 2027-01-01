#!/usr/bin/env python3
"""古四音乐皮肤配色派生: Chroma.js 同族方法 (OKLab/OKLCh 色阶 + WCAG contrast/luminance)。
由每款基色在 OKLCh 中派生 accent/accent2/soft/row/hero/fx/on-accent/liquid 三色/色阶,
浅色(notnight)/深色(values) 双套; 不达标自动调明度 L 步进 0.01 直至达标并记录调整量。
用法: python3 palette_gen.py [--json out.json] [--report out.md]
"""
import json, math, sys

# id, 名称, 基色, accent2 色相偏移(度), liquid 色相偏移(a,b,c), 气质
SKINS = [
    # id, 名称, 基色, accent2偏移, liquid偏移(a,b,c), 风格定位, 辉光强度(0-1), 波形渐变角
    ("neon",     "霓虹电光", "#0090B8", 118, (24, 118, 62),  "默认: 现代科技霓虹, 电光青->紫品红双色辉光, 深底发光/浅色收敛深青紫", 1.0, 90),
    ("green",    "霓虹绿",   "#00994D", -38, (-30, 28, -64), "终端矩阵绿: 荧光绿+青柠辅色, 冷底高辉光, 波形左亮右深", 0.9, 90),
    ("red",      "霓虹红",   "#D90429", 34,  (28, -24, 52),  "警戒霓虹红: 红->橙品红, 暖黑底, 辉光最强", 1.0, 90),
    ("blue",     "电光蓝",   "#0057E7", -42, (-52, 30, -18), "深空电光蓝: 蓝->青, 冷静科技, 中辉光", 0.75, 90),
    ("pink",     "霓虹粉",   "#E6007E", -46, (-38, 24, -72), "赛博粉: 粉->紫, 甜酷夜店, 高辉光", 0.95, 90),
    ("obsidian", "暗黑曜石", "#454B57", -18, (-12, 10, -26), "黑暗专用: 近黑+银白微光, 低彩度零喧哗, 浅色系统强制深舞台", 0.25, 90),
    ("violet",   "紫外线",   "#7B2FF7", -72, (-80, 36, -120),"紫外光谱: 紫->蓝绿异色辅, 神秘实验室, 中高辉光", 0.85, 90),
    ("ice",      "极光冰银", "#4E7FA6", -30, (-36, 18, -58), "冰银极光: 银蓝低饱和+冰青, 清冷克制弱辉光", 0.45, 90),
]
BG = {"light": "#EEF3F8", "dark": "#070B14"}
CARD = {"light": "#FFFFFF", "dark": "#0D1420"}
TEXT = {"light": "#0B1220", "dark": "#EDF4FF"}

def srgb_lin(c):
    x = c / 255.0
    return x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4
def lin_srgb(x):
    c = 12.92 * x if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055
    return c * 255.0
def hex_rgb(h):
    h = h.lstrip("#"); return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))
def rgb_hex(r, g, b):
    return "#FF%02X%02X%02X" % tuple(max(0, min(255, round(v))) for v in (r, g, b))
def rgb_oklab(r, g, b):
    R, G, B = srgb_lin(r), srgb_lin(g), srgb_lin(b)
    l = (0.4122214708*R + 0.5363325363*G + 0.0514459929*B) ** (1/3)
    m = (0.2119034982*R + 0.6806995451*G + 0.1073969566*B) ** (1/3)
    s = (0.0883024619*R + 0.2817188376*G + 0.6299787005*B) ** (1/3)
    return (0.2104542553*l + 0.7936177850*m - 0.0040720468*s,
            1.9779984951*l - 2.4285922050*m + 0.4505937099*s,
            0.0259040371*l + 0.7827717662*m - 0.8086757660*s)
def oklab_rgb(L, a, b):
    l_ = L + 0.3963377774*a + 0.2158037573*b
    m_ = L - 0.1055613458*a - 0.0638541728*b
    s_ = L - 0.0894841775*a - 1.2914855480*b
    l, m, s = l_**3, m_**3, s_**3
    return (lin_srgb(+4.0767416621*l - 3.3077115913*m + 0.2309699292*s),
            lin_srgb(-1.2684380046*l + 2.6097574011*m - 0.3413193965*s),
            lin_srgb(-0.0041960863*l - 0.7034186147*m + 1.7076147010*s))
def oklch_hex(L, C, Hdeg):
    """色域外自动降彩度 (Chroma scale 的 gamut 处理同思路)。"""
    H = math.radians(Hdeg)
    c = C
    for _ in range(60):
        r, g, b = oklab_rgb(L, c*math.cos(H), c*math.sin(H))
        if all(-0.5 <= v <= 255.5 for v in (r, g, b)):
            return rgb_hex(r, g, b)
        c *= 0.94
    r, g, b = oklab_rgb(L, 0, 0)
    return rgb_hex(r, g, b)
def luminance(h):
    r, g, b = hex_rgb(h[-6:])
    return 0.2126*srgb_lin(r) + 0.7152*srgb_lin(g) + 0.0722*srgb_lin(b)
def contrast(h1, h2):
    l1, l2 = luminance(h1), luminance(h2)
    return (max(l1, l2) + 0.05) / (min(l1, l2) + 0.05)

def adjust(L, C, H, mode, targets, floor=5.1):
    """调明度到达标: 浅色压暗, 深色提亮。返回 (hex, 最终L, 调整量)。"""
    start = L
    for _ in range(80):
        hx = oklch_hex(L, C, H)
        if all(contrast(hx, t) >= floor for t in targets):
            return hx, L, round(L - start, 3)
        L += -0.01 if mode == "light" else 0.01
        if L < 0.08 or L > 0.97:
            break
    return oklch_hex(L, C, H), L, round(L - start, 3)

def derive(skin, mode):
    sid, name, base, shift2, liq_shifts = skin[0], skin[1], skin[2], skin[3], skin[4]
    L0, a0, b0 = rgb_oklab(*hex_rgb(base))
    C0 = math.hypot(a0, b0); H0 = math.degrees(math.atan2(b0, a0))
    adj = {}
    # accent: 对 bg 与 card 均 >=4.8 (正文级), 起点浅色压至 <=0.52 / 深色提至 >=0.72
    start = min(L0, 0.52) if mode == "light" else max(L0, 0.68)
    accent, La, adj["accent"] = adjust(start, C0, H0, mode, [BG[mode], CARD[mode]])
    accent2, _, adj["accent2"] = adjust(start, min(C0*1.3, 0.24), H0+shift2, mode, [BG[mode], CARD[mode]])
    # on_accent: 白/深墨取高对比者; 若 <4.5 再调 accent 明度
    for _ in range(40):
        ink = "#FFFFFFFF" if contrast(accent, "#FFFFFF") >= contrast(accent, "#14100A") else "#FF14100A"
        if contrast(accent, ink) >= 4.5:
            break
        La += -0.01 if mode == "light" else 0.01
        accent = oklch_hex(La, C0, H0); adj["accent"] = round(adj["accent"] + (-0.01 if mode == "light" else 0.01), 3)
    if mode == "light":
        soft = oklch_hex(0.945, C0*0.32, H0)
        row = oklch_hex(0.928, C0*0.38, H0)
        hero = oklch_hex(0.915, C0*0.55, H0)
        line = oklch_hex(0.80, C0*0.38, H0)
        ring = oklch_hex(0.24, C0*0.4, H0)
    else:
        soft = oklch_hex(0.27, C0*0.55, H0)
        row = oklch_hex(0.29, C0*0.58, H0)
        hero = oklch_hex(0.23, C0*0.72, H0)
        line = oklch_hex(0.44, C0*0.45, H0)
        ring = oklch_hex(0.96, C0*0.18, H0)
    liquid = [oklch_hex(L, C0*s, H0+sh) for L, s, sh in
              zip((0.78, 0.70, 0.86), (0.85, 0.92, 0.60), liq_shifts)]
    tones = {t: oklch_hex(L, C0*(0.42 if t in (50, 950) else 0.72 if t in (100, 900) else 1.0), H0)
             for t, L in [(50, .975), (100, .94), (200, .875), (300, .79), (400, .69),
                          (500, .59), (600, .50), (700, .42), (800, .33), (900, .25), (950, .18)]}
    colors = {"accent": accent, "accent2": accent2, "on_accent": ink, "soft": soft,
              "row": row, "hero": hero, "line": line, "ring": ring,
              "liquid_a": liquid[0], "liquid_b": liquid[1], "liquid_c": liquid[2]}
    checks = {
        "accent/bg": contrast(accent, BG[mode]), "accent/card": contrast(accent, CARD[mode]),
        "accent2/bg": contrast(accent2, BG[mode]), "on_accent/accent": contrast(ink, accent),
        "text/soft": contrast(TEXT[mode], soft), "text/row": contrast(TEXT[mode], row),
        "accent/soft": contrast(accent, soft), "accent/row": contrast(accent, row),
        "text/hero": contrast(TEXT[mode], hero),
    }
    return {"colors": colors, "tones": tones, "checks": {k: round(v, 2) for k, v in checks.items()},
            "adjust": adj, "base_oklch": [round(L0, 3), round(C0, 3), round(H0, 1)]}

def main():
    out = {}
    for skin in SKINS:
        out[skin[0]] = {"name": skin[1], "base": skin[2], "desc": skin[5], "glow": skin[6], "wave_angle": skin[7],
                        "light": derive(skin, "light"), "dark": derive(skin, "dark")}
    fails = []
    for sid, s in out.items():
        for mode in ("light", "dark"):
            for k, v in s[mode]["checks"].items():
                if v < 4.5:
                    fails.append(f"{sid}/{mode} {k}={v}")
    lines = ["# 皮肤配色派生报告 (palette_gen.py, OKLCh + WCAG)", ""]
    for sid, s in out.items():
        lines.append(f"## {s['name']} ({sid}) 基色 {s['base']} — {s['desc']}")
        for mode, label in (("light", "浅色 notnight"), ("dark", "深色 values")):
            d = s[mode]
            lines.append(f"### {label}  明度调整 {d['adjust']}")
            lines.append("| 色 | 值 | | 色 | 值 |")
            lines.append("|---|---|---|---|---|")
            items = list(d["colors"].items())
            for i in range(0, len(items), 2):
                a = items[i]; b = items[i+1] if i+1 < len(items) else ("", "")
                lines.append(f"| {a[0]} | {a[1]} | | {b[0]} | {b[1]} |")
            lines.append("对比度: " + ", ".join(f"{k}={v}" for k, v in d["checks"].items()))
            lines.append("")
    lines.append("## 校验结论")
    lines.append("全部 >=4.5 ✓" if not fails else "未达标: " + "; ".join(fails))
    report = "\n".join(lines)
    if "--json" in sys.argv:
        json.dump(out, open(sys.argv[sys.argv.index("--json")+1], "w"), ensure_ascii=False, indent=1)
    if "--report" in sys.argv:
        open(sys.argv[sys.argv.index("--report")+1], "w").write(report)
    print(report)
    print("FAILS:", fails if fails else "none")
    return 1 if fails else 0

if __name__ == "__main__":
    sys.exit(main())

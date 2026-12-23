"""Ritar appikonen: S i BLONDA:s punktmatris, gult på svart. python3 tools/ikon.py"""
import json, os
from PIL import Image, ImageDraw
S = "01111100001000001110000010000111110"; ut = "Assets.xcassets/AppIcon.appiconset"
def rita(n, mac):
    k = 4; N = 1024 * k; im = Image.new("RGBA", (N, N), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    m = 100 * k if mac else 0   # Mac-ikoner har egen rundad platta med luft runt; iOS rundar själv
    if mac: d.rounded_rectangle((m, m, N - m, N - m), 185 * k, fill=(18, 18, 18, 255))
    else: d.rectangle((0, 0, N, N), fill=(18, 18, 18, 255))
    s = (N - 2 * m) * .092; x0, y0 = N / 2 - 2 * s, N / 2 - 3 * s
    for i, c in enumerate(S):
        x, y, r = x0 + i % 5 * s, y0 + i // 5 * s, s * .40
        d.ellipse((x - r, y - r, x + r, y + r), fill=(255, 212, 0, 255) if c == "1" else (46, 45, 38, 255))
    return im.resize((n, n), Image.LANCZOS)
b = [{"idiom": "universal", "platform": "ios", "size": "1024x1024", "filename": "ios.png"}]; rita(1024, False).convert("RGB").save(f"{ut}/ios.png")
stor = rita(1024, True)
for p in (16, 32, 128, 256, 512):
    for q in (1, 2):
        f = f"mac{p}@{q}x.png"; stor.resize((p * q, p * q), Image.LANCZOS).save(f"{ut}/{f}"); b.append({"idiom": "mac", "scale": f"{q}x", "size": f"{p}x{p}", "filename": f})
i = {"author": "xcode", "version": 1}
json.dump({"images": b, "info": i}, open(f"{ut}/Contents.json", "w"), indent=1); json.dump({"info": i}, open("Assets.xcassets/Contents.json", "w"))
os.makedirs("Assets.xcassets/Launch.colorset", exist_ok=True)
f = lambda h: {"color-space": "srgb", "components": {"red": "0x%02X" % h[0], "green": "0x%02X" % h[1], "blue": "0x%02X" % h[2], "alpha": "1"}}
json.dump({"colors": [{"idiom": "universal", "color": f((213, 213, 208))}, {"idiom": "universal", "appearances": [{"appearance": "luminosity", "value": "dark"}], "color": f((18, 18, 18))}], "info": i}, open("Assets.xcassets/Launch.colorset/Contents.json", "w"))

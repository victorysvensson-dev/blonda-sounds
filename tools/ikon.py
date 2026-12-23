"""Ritar appikonerna i BLONDA-familjen (N1): vita staplar på svart, en gul.
python3 tools/ikon.py                -> SOUNDS, rakt in i Assets.xcassets
python3 tools/ikon.py MASTER mapp    -> samma filer för SEQ3, SOUNDS, MASTER eller AMALGAMATE i en egen mapp"""
import json, os, sys
from PIL import Image, ImageDraw
V, G, K, W = (247, 247, 245), (255, 212, 0), (15, 15, 17), 78
def lod(x, h, f, y=512): return (x, y - h / 2, x, y + h / 2, f)
sou = [lod(191 + i * 128.4, h, G if i == 1 else V) for i, h in enumerate((300, 720, 520, 350, 210, W))]
seq = [(x, y - W / 2, x2, y + W / 2, f) for y, x, x2, f in ((292, 152, 560, V), (292, 684, 872, V), (512, 152, 340, V), (512, 464, 872, G), (732, 152, 560, V), (732, 684, 872, V))]
mas = [(152, 229, 872, 307, G)] + [lod(191 + i * 128.4, h, V, 358 + h / 2) for i, h in enumerate((250, 430, 330, 480, 380, 280))]
ama = [lod(x, h, f) for x, h, f in ((191, 720, V), (352, 440, V), (512, 200, G), (672, 440, V), (833, 720, V))]
APP = {"SOUNDS": sou, "SEQ3": seq, "MASTER": mas, "AMALGAMATE": ama}
def rita(app, mac):
    k = 4; N = 1024 * k; im = Image.new("RGBA", (N, N), (0, 0, 0, 0)); d = ImageDraw.Draw(im); m = 100 if mac else 0   # Mac har egen rundad platta med luft runt; iOS rundar själv
    if mac: d.rounded_rectangle([v * k for v in (m, m, 1024 - m, 1024 - m)], 185 * k, fill=K)
    else: d.rectangle((0, 0, N, N), fill=K)
    s = (1024 - 2 * m) / 1024
    for a, b, c, e, f in APP[app]:
        if a == c: a, c = a - W / 2, c + W / 2
        d.rounded_rectangle([(m + v * s) * k for v in (a, b, c, e)], W / 2 * s * k, fill=f)
    return im.resize((1024, 1024), Image.LANCZOS)
app = sys.argv[1] if len(sys.argv) > 1 else "SOUNDS"; ut = sys.argv[2] if len(sys.argv) > 2 else "Assets.xcassets/AppIcon.appiconset"; os.makedirs(ut, exist_ok=True)
b = [{"idiom": "universal", "platform": "ios", "size": "1024x1024", "filename": "ios.png"}]; rita(app, False).convert("RGB").save(f"{ut}/ios.png"); stor = rita(app, True)
for p in (16, 32, 128, 256, 512):
    for q in (1, 2):
        f = f"mac{p}@{q}x.png"; stor.resize((p * q, p * q), Image.LANCZOS).save(f"{ut}/{f}"); b.append({"idiom": "mac", "scale": f"{q}x", "size": f"{p}x{p}", "filename": f})
json.dump({"images": b, "info": {"author": "xcode", "version": 1}}, open(f"{ut}/Contents.json", "w"), indent=1)

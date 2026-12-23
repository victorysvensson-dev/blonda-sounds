#!/bin/sh
# Bygger ljudkärnan till WebAssembly: Web/fx-core.js. Kräver `pip install ziglang` samt blonda-master och blonda-motor bredvid.
#   MASTER=../blonda-master MOTOR=../blonda-motor sh tools/bygg-karna.sh
set -e; cd "$(dirname "$0")/.."; : "${MASTER:=../blonda-master}" "${MOTOR:=../blonda-motor}"
python3 -m ziglang c++ -target wasm32-wasi -mexec-model=reactor -O3 -std=c++17 -fno-exceptions -fno-rtti -I"$MASTER/core" -I"$MOTOR/include" -I"$MOTOR/motorer" \
  -Wl,--strip-all -Wl,-z,stack-size=1048576 -o /tmp/fx.wasm Core/sounds_fx.cpp
python3 - "$(cat "$MASTER/VERSION")" "$(sed -n 's/.*VERSION \([0-9]*\.[0-9]*\.[0-9]*\) LANG.*/\1/p' "$MOTOR/CMakeLists.txt")" <<'PY'
import base64, sys
open("Web/fx-core.js", "w").write("// BLONDA SOUNDS: ljudkärnan (byggd av Core/sounds_fx.cpp med BLONDA MASTER %s och BLONDA motor %s)\nconst FX_CORE = \"%s\";\n" % (sys.argv[1], sys.argv[2], base64.b64encode(open("/tmp/fx.wasm", "rb").read()).decode()))
PY

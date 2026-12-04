#!/usr/bin/env bash
# Build the upload-ready site into dist/politigig-site/ and dist/politigig-site.zip.
# Run this after any change to the app, then commit dist/.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=dist/politigig-site
rm -rf dist && mkdir -p "$OUT"
cp -r index.html styles.css sw.js manifest.webmanifest js data icons vendor "$OUT"/
# every file the app uses must be in the service worker's offline list (and every listed file must exist)
python3 - "$OUT" <<'PY'
import os, re, sys
out = sys.argv[1]
sw = open(os.path.join(out, "sw.js")).read()
listed = set(re.findall(r'"([^"]+)"', sw[sw.index("const ASSETS"):sw.index("];", sw.index("const ASSETS"))])) - {"./"}
skip = {"sw.js", ".htaccess", "INSTALL.txt"}
files = set()
for root, _, names in os.walk(out):
    for n in names:
        rel = os.path.relpath(os.path.join(root, n), out).replace(os.sep, "/")
        if rel in skip or rel.endswith("LICENSE") or rel.startswith("vendor/leaflet/images/"): continue
        files.add(rel)
missing, extra = sorted(files - listed), sorted(listed - files)
if missing or extra:
    print("Offline file list in sw.js is out of date.")
    if missing: print("  not saved for offline:", missing)
    if extra: print("  listed but missing:", extra)
    sys.exit(1)
print(f"Offline check: all {len(files)} app files are saved for offline use.")
PY
cp scripts/dist-files/.htaccess scripts/dist-files/INSTALL.txt "$OUT"/
(cd dist && zip -qr -X politigig-site.zip politigig-site)
echo "Built $OUT ($(du -sh "$OUT" | cut -f1)) and dist/politigig-site.zip ($(du -h dist/politigig-site.zip | cut -f1))"

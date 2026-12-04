#!/usr/bin/env bash
# Refresh governor and Oklahoma election data from Wikipedia, then rebuild the app's data files.
#   scripts/update_data.sh          reuse pages already downloaded to .cache/
#   FRESH=1 scripts/update_data.sh  re-download every page
#   REFRESH_YEARS=2026 scripts/update_data.sh  re-download only 2026 pages (fast; results still changing)
# Wikipedia rate-limits requests; the fetcher waits and retries, so a fresh run can take an hour.
set -euo pipefail
cd "$(dirname "$0")/.."
D=scripts; W=.cache; C=$W/wiki
[ "${FRESH:-0}" = "1" ] && rm -rf "$C"
# REFRESH_YEARS="2026 2027": re-download only pages for those election years (results still changing)
if [ -n "${REFRESH_YEARS:-}" ] && [ -d "$C" ]; then
  python3 - "$C" $REFRESH_YEARS <<'PY'
import json, glob, os, sys
cache, years = sys.argv[1], tuple(y + " " for y in sys.argv[2:])
n = 0
for f in glob.glob(os.path.join(cache, "*.json")):
    try: t = json.load(open(f)).get("title", "")
    except Exception: continue
    if t.startswith(years): os.remove(f); n += 1
print(f"Cleared {n} cached pages for {' '.join(sys.argv[2:])}")
PY
fi
mkdir -p "$C"
python3 $D/fetch_ok2026.py $D $C
python3 $D/fetch_gov.py $D $C
python3 $D/fetch_okyears.py $D $C
python3 $D/fetch_okraces.py $D $C
python3 $D/fetch_okhist.py $D $C
python3 $D/find_oklocal.py $W/oklocal_pages.json
python3 $D/fetch_oklocal.py $W/oklocal_pages.json $C
python3 $D/build_extra.py $C data          # data/governors.json, data/oklahoma-2026.json
python3 $D/build_okextra.py $C .           # governor/Senate county tables -> .cache/okhist_extra.json
python3 $D/build_okhist.py . $W            # data/oklahoma-history.json
python3 $D/build_okyears.py $C .           # data/oklahoma-years.json
python3 $D/build_oklocal.py $C .           # data/oklahoma-local.json
echo "Data rebuilt. Review with: git diff --stat data/"

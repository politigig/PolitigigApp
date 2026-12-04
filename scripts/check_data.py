"""Sanity-check rebuilt data against the last committed version. Exits 1 if anything shrank or broke."""
import json, subprocess, sys

def load(path, ref=None):
    if ref:
        out = subprocess.run(["git", "show", f"{ref}:{path}"], capture_output=True, text=True)
        return json.loads(out.stdout) if out.returncode == 0 else None
    return json.load(open(path))

def metrics(gov, ok26, hist, years, local):
    m = {}
    if gov: m["governor races with results"] = sum(1 for r in gov.values() if r["status"] != "pending")
    if ok26:
        m["Oklahoma 2026 races with results"] = sum(1 for g in ok26["groups"] for r in g["races"] if r["status"] in ("reported", "outcome"))
        m["Oklahoma legislative seats"] = sum(len(l["districts"]) for l in ok26.get("legislature", []))
    if hist:
        m["Oklahoma county maps"] = len(hist["races"])
        m["county maps missing counties"] = -sum(1 for r in hist["races"] if len(r["counties"]) != 77)  # must stay 0
    if years: m["Oklahoma past races"] = sum(len(g["races"]) for y in years["years"] for g in y["groups"])
    if local: m["local elections"] = sum(len(c["elections"]) for c in local["cities"])
    return m

files = ["data/governors.json", "data/oklahoma-2026.json", "data/oklahoma-history.json", "data/oklahoma-years.json", "data/oklahoma-local.json"]
ref = sys.argv[1] if len(sys.argv) > 1 else "HEAD"
old = metrics(*[load(f, ref) for f in files])
new = metrics(*[load(f) for f in files])
bad = []
for k, v in new.items():
    before = old.get(k)
    flag = before is not None and v < before
    if flag: bad.append(k)
    print(f"{'FAIL' if flag else 'ok  '}  {k}: {before} -> {v}")
if bad:
    print("\nData check failed: these went down, which usually means a source page changed format. Not publishing.")
    sys.exit(1)
print("\nData check passed.")

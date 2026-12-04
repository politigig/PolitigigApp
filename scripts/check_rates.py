"""Compare the texting rates in js/tools.js with politigig.com/p2p-texting. Exits 1 if they differ."""
import re, sys, html, urllib.request
URL = "https://politigig.com/p2p-texting/"
req = urllib.request.Request(URL, headers={"User-Agent": "PolitigigApp-rate-check/1.0"})
page = urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "ignore")
text = re.sub(r"(?s)<(script|style|noscript|svg).*?</\1>", " ", page)
text = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text)))

def find(pattern, label):
    m = re.search(pattern, text, re.I)
    if not m: sys.exit(f"Couldn't find the {label} on {URL}. The page layout may have changed; check the rates by hand.")
    return float(m.group(1).replace(",", ""))

site = {
    "standard": find(r"STANDARD RATE \$([\d.]+)", "standard rate"),
    "bulk": find(r"BULK & PREFERRED RATE \$([\d.]+)", "bulk rate"),
    "bulkMin": find(r"Orders of ([\d,]+)\+ messages", "bulk minimum"),
    "perContact": find(r"Estimated \$([\d.]+)/contact", "contact list rate"),
    "tenDlc": find(r"10DLC registration \(one-time\) \$([\d.]+)", "10DLC fee"),
    "campaignVerify": find(r"Campaign Verify token \(one-time\) \$([\d.]+)", "Campaign Verify fee"),
    "localNumber": find(r"Local sending number \$([\d.]+)", "local number fee"),
}
site["registration"] = site["tenDlc"] + site["campaignVerify"]

js = open("js/tools.js").read()
block = re.search(r"const TEXT_RATES = \{(.*?)\};", js, re.S).group(1)
app = {k: float(v) for k, v in re.findall(r"(\w+):\s*([\d.]+)", block)}

diffs = [f"  {k}: app {app.get(k)} vs website {v}" for k, v in site.items() if abs(app.get(k, -1) - v) > 1e-9]
if diffs:
    print("Texting rates in the app don't match politigig.com/p2p-texting:\n" + "\n".join(diffs))
    print("Update TEXT_RATES in js/tools.js (and the rate cards in index.html).")
    sys.exit(1)
print("Texting rates match the website:", site)

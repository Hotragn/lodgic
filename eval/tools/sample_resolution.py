"""Freeze eval/tasks/resolution.json: 40 real NYC tax lots with 3+ homes, 8 from each of five
community districts, picked with a fixed seed from MapPLUTO (NYC Open Data 64uk-42ks).
Every 4th task is written as listing text; the rest are typed addresses in the styles people use.
Run once: python3 eval/tools/sample_resolution.py  (the output is committed and never regenerated)."""
import json, random, re, urllib.parse, urllib.request, time, pathlib

SEED = 20261219
DISTRICTS = {"108": ("Manhattan", "Upper East Side"), "209": ("Bronx", "Parkchester"), "309": ("Brooklyn", "Crown Heights"),
             "409": ("Queens", "Woodhaven"), "501": ("Staten Island", "St. George")}
URL = "https://data.cityofnewyork.us/resource/64uk-42ks.json"

def get(params):
    q = URL + "?" + urllib.parse.urlencode(params)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(q, timeout=60) as r:
                return json.load(r)
        except Exception as e:
            print("retry", attempt, e); time.sleep(5 * (attempt + 1))
    raise SystemExit("NYC Open Data unavailable")

ABBR = [(r"\bWEST\b", "W"), (r"\bEAST\b", "E"), (r"\bSTREET\b", "St"), (r"\bAVENUE\b", "Ave"), (r"\bPLACE\b", "Pl"), (r"\bROAD\b", "Rd"), (r"\bBOULEVARD\b", "Blvd")]

def ordinal(n):
    n = int(n); s = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th"); return f"{n}{s}"

def title(a):
    return " ".join(w.lower() if w[0].isdigit() else w.capitalize() for w in a.split())

def styled(address, style):
    a = re.sub(r"\s+", " ", address.strip().upper())
    if style == 1:  # "439 W 48th St"
        for pat, rep in ABBR: a = re.sub(pat, rep.upper(), a)
        a = re.sub(r"(?<= )(\d+)(?= (ST|AVE|PL|RD|BLVD|STREET|AVENUE)\b)", lambda m: ordinal(m.group(1)), a)
    return title(a)

rng = random.Random(SEED)
tasks = []
for cd, (borough, area) in DISTRICTS.items():
    rows = get({"$select": "bbl,address,zipcode,unitsres", "$where": f"cd='{cd}' AND unitsres>=3 AND address IS NOT NULL", "$order": "bbl", "$limit": 5000})
    rows = [r for r in rows if re.match(r"^\d", r.get("address", ""))]
    for r in rng.sample(rows, 8):
        tasks.append({"bbl": str(int(float(r["bbl"]))), "address": r["address"], "zip": r.get("zipcode"), "borough": borough, "area": area})

LISTING = ["Sunny {beds} in {area}! Bright unit at {addr}, {borough}. Heat and hot water included, laundry in the basement. No pets. Contact the broker to see it.",
           "{beds} for rent - {addr}. Renovated kitchen, close to the train, available now. Guarantors welcome. {area}, {borough}."]
for i, t in enumerate(tasks):
    if i % 4 == 3:
        t["kind"] = "listing"
        t["text"] = LISTING[(i // 4) % 2].format(beds=rng.choice(["1BR", "2BR", "studio", "3BR"]), area=t["area"], addr=styled(t["address"], 1), borough=t["borough"])
    else:
        t["kind"] = "address"
        style = i % 2
        t["text"] = f"{styled(t['address'], style)}, {t['borough']}" + (f" {t['zip']}" if i % 3 == 0 and t.get("zip") else "")
out = {"note": f"40 tax lots with 3+ homes from MapPLUTO, 8 per community district ({', '.join(DISTRICTS)}), seed {SEED}. Frozen; do not regenerate.",
       "tasks": [{k: t[k] for k in ("bbl", "text", "kind", "borough")} for t in tasks]}
path = pathlib.Path(__file__).resolve().parents[1] / "tasks" / "resolution.json"
path.write_text(json.dumps(out, indent=2) + "\n")
print("wrote", path, len(tasks))

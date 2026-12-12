"""Fetch one photo per plant from Wikipedia/Wikimedia Commons, with author and licence.
Usage: python3 -I scripts/fetch-plant-photos.py plants.json"""
import json, os, re, subprocess, sys, time, urllib.error, urllib.parse, urllib.request

UA = {"User-Agent": "rootwire-build/0.1 (garden planner; contact via repo)"}
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "plants")


def fetch(url):
    for attempt in range(8):
        time.sleep(6)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (429, 503):
                time.sleep(30 * (attempt + 1)); continue
            raise
    raise RuntimeError("rate limited: " + url)


def get_json(url):
    return json.loads(fetch(url))


def summary(title):
    try:
        return get_json("https://en.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(title.replace(" ", "_")))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def commons_info(filename, host="commons.wikimedia.org"):
    q = urllib.parse.urlencode({"action": "query", "titles": "File:" + filename, "prop": "imageinfo",
                                "iiprop": "url|extmetadata", "iiurlwidth": 480, "format": "json"})
    pages = get_json(f"https://{host}/w/api.php?" + q)["query"]["pages"]
    page = next(iter(pages.values()))
    info = page.get("imageinfo", [{}])[0]
    meta = info.get("extmetadata", {})
    strip = lambda s: re.sub(r"<[^>]+>", "", s or "").strip()
    return {"thumb": info.get("thumburl"), "page": info.get("descriptionurl"),
            "license": strip(meta.get("LicenseShortName", {}).get("value")),
            "artist": strip(meta.get("Artist", {}).get("value"))[:120]}


def main(path):
    os.makedirs(OUT, exist_ok=True)
    credits = {}
    old = os.path.join(OUT, "credits.json")
    if os.path.exists(old):
        credits.update(json.load(open(old)))
    for p in json.load(open(path)):
        if p["id"] in credits:
            continue
        # species name without variety first, then the common name
        base = " ".join(p["sci"].split()[:2])
        s = None
        for t in (p["common"], p["sci"], base):
            s = summary(t)
            if s and s.get("originalimage") and s.get("type") != "disambiguation":
                break
            s = None
        if not s:
            print("no image", p["id"]); continue
        fn = urllib.parse.unquote(s["originalimage"]["source"].split("/")[-1])
        try:
            info = commons_info(fn)
            if not info["thumb"]:
                info = commons_info(fn, "en.wikipedia.org")
        except Exception as e:
            print("no info", p["id"], e); continue
        if not info["thumb"] or not re.search(r"CC|Public domain|PD", info["license"] or "", re.I):
            print("skip licence", p["id"], info["license"]); continue
        dest = os.path.join(OUT, p["id"] + ".jpg")
        raw = fetch(info["thumb"])
        tmp = dest + ".src"
        open(tmp, "wb").write(raw)
        subprocess.run(["convert", tmp, "-resize", "400x400^", "-gravity", "center", "-extent", "400x400", "-quality", "80", dest], check=True)
        os.remove(tmp)
        credits[p["id"]] = {"source": info["page"], "license": info["license"], "author": info["artist"], "article": s.get("content_urls", {}).get("desktop", {}).get("page"), "extract": s.get("extract", "")[:600]}
        print("ok", p["id"], info["license"])
        json.dump(credits, open(old, "w"), indent=1)
    json.dump(credits, open(os.path.join(OUT, "credits.json"), "w"), indent=1)


main(sys.argv[1])

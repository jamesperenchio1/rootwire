"""Download CC0 textures (ambientCG) and an HDRI sky (Poly Haven) into public/.
Run once; outputs are committed. Each texture keeps Color, NormalGL and Roughness at 512 px."""
import io, json, os, subprocess, sys, urllib.request, zipfile

UA = {"User-Agent": "rootwire-build/0.1"}
OUT = os.path.join(os.path.dirname(__file__), "..", "public")
TEX = {
    "grass": "Grass004",
    "soil": "Ground048",
    "wood": "Planks037A",
    "concrete": "Concrete034",
    "gravel": "Gravel043",
    "paving": "PavingStones138",
    "bark": "Bark012",
    "plastic": "Plastic010",
}
MAPS = {"Color": "color", "NormalGL": "normal", "Roughness": "rough"}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
        return r.read()


def texture(name, asset):
    dest = os.path.join(OUT, "textures", name)
    os.makedirs(dest, exist_ok=True)
    data = get(f"https://ambientcg.com/get?file={asset}_1K-JPG.zip")
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for member in z.namelist():
            for key, short in MAPS.items():
                if member.endswith(f"_{key}.jpg"):
                    tmp = os.path.join(dest, "tmp.jpg")
                    open(tmp, "wb").write(z.read(member))
                    subprocess.run(["convert", tmp, "-resize", "512x512", "-quality", "82", os.path.join(dest, f"{short}.jpg")], check=True)
                    os.remove(tmp)
    print(name, asset, sorted(os.listdir(dest)))


def hdri(asset="kloofendal_48d_partly_cloudy_puresky"):
    files = json.loads(get(f"https://api.polyhaven.com/files/{asset}"))
    url = files["hdri"]["1k"]["hdr"]["url"]
    os.makedirs(os.path.join(OUT, "hdri"), exist_ok=True)
    open(os.path.join(OUT, "hdri", "sky.hdr"), "wb").write(get(url))
    print("hdri", asset)


if __name__ == "__main__":
    for n, a in TEX.items():
        try:
            texture(n, a)
        except Exception as e:  # keep going; report at the end
            print("FAILED", n, a, e, file=sys.stderr)
    hdri()
    credits = {"textures": {n: f"https://ambientcg.com/a/{a} (CC0)" for n, a in TEX.items()},
               "sky": "https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky (CC0)"}
    json.dump(credits, open(os.path.join(OUT, "credits.json"), "w"), indent=2)

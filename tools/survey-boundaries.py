"""Limit fine floor support to the published minimap and authored pawn volumes."""
import json, os
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
folder = root / os.getenv("STRATLAB_SURVEY_DIR", "work/point-fix")
for slug, anchors in json.loads((folder/"anchors.json").read_bytes()).items():
    path = root/"work/map-extraction/map-verification"/slug/"reference.json"
    ref = json.loads(path.read_bytes())["en"]
    volumes = json.loads((folder/f"{slug}-volumes.json").read_bytes())
    masks = []
    with Image.open(root/"public/maps"/slug/"minimap.png") as image:
        alpha = image.convert("RGBA").getchannel("A")
        for a, exclusions in zip(anchors, volumes, strict=True):
            p = a["best"]
            banned = set(exclusions)
            for index in range(61*61):
                x = p["x"]*100 + (index%61-30)*5
                z = p["z"]*100 + (index//61-30)*5
                u = int((z*ref["xMultiplier"]+ref["xScalarToAdd"])*image.width)
                v = int((x*ref["yMultiplier"]+ref["yScalarToAdd"])*image.height)
                if not (0<=u<image.width and 0<=v<image.height and alpha.getpixel((u,v))>=128):
                    banned.add(index)
            masks.append(sorted(banned))
    (folder/f"{slug}-excluded.json").write_text(json.dumps(masks))

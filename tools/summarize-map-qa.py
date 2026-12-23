"""Summarize saved StratLab camera frames and movement runs. Requires Pillow and NumPy."""
import csv
import json
import sys
import re
from pathlib import Path

import numpy as np
from PIL import Image

root, motion, output = map(Path, sys.argv[1:4])
output.mkdir(parents=True, exist_ok=True)
read = lambda p: json.loads(p.read_bytes())
maps = sorted(p.name for p in Path("public/maps").iterdir() if p.is_dir())
anchors = read(root.parent / "anchors.json")
if not maps or set(maps) != set(anchors):
    sys.exit("Map list does not match anchors")
rows = []
issues = []
for map_id in maps:
    d = root / map_id
    if not (d / "done.json").exists():
        issues.append(map_id + " incomplete render")
        continue
    data = read(d / "materials.json")
    errors = read(d / "done.json")["errors"]
    uv = sum(m["uvMissing"] for m in data["materials"])
    metrics = []
    for file in sorted(d.glob("*.png")):
        pose = read(file.with_suffix(".json"))
        with Image.open(file) as image:
            rgb = np.asarray(image.convert("RGB"), dtype=np.float32)
        y = rgb @ np.array([.2126, .7152, .0722], dtype=np.float32)
        metrics.append(dict(file=file.stem, mean=round(float(y.mean()), 2),
                            black=round(float(100*(y<12).mean()), 2),
                            white=round(float(100*(y>250).mean()), 2), **pose))
    (d / "screen-check.json").write_text(json.dumps(metrics, indent=2),encoding="utf8")
    total = len(metrics)
    points = [p for p in anchors[map_id] if p["best"] and
              re.search(r" Site$|^Mid |Bath|Garage|Tunnel|Hall|Kitchen|Tower", p["name"])]
    points.sort(key=lambda p: not p["name"].endswith(" Site"))
    expected = {f"{i}-{j}": p for i, p in enumerate(points[:6]) for j in range(6)}
    if not total or {m["file"] for m in metrics} != set(expected):
        issues.append(map_id + " missing or unexpected views")
        continue
    for m in metrics:
        point = expected[m["file"]]
        if m["name"] != point["name"] or any(m[k] != point["best"][k] for k in ("x", "y", "z")):
            issues.append(map_id + " wrong camera " + m["file"])
    if len({(m["name"], m["heading"], m["pitch"]) for m in metrics}) != total:
        issues.append(map_id + " duplicate poses")
    if re.search(r"Shader Error|VALIDATE_STATUS|GL_INVALID_OPERATION|CONTEXT_LOST|Uncaught",
                 (d / "chrome.log").read_text(encoding="utf8", errors="replace")):
        issues.append(map_id + " browser error")
    worst = max(metrics, key=lambda v:v["black"])
    print(map_id, total, worst["file"], worst["black"], min(p["mean"] for p in metrics),
          "white",max(p["white"] for p in metrics), "uv",uv,"errors",len(errors))
    if errors or uv or any(p["triangles"]==0 or p["black"]>=99 or p["white"]>=99 for p in metrics):
        issues.append(map_id + " inspect rendering")
    runs = []
    for mode in ("all","stress","midpoints"):
        path = motion / f"{map_id}-{mode}.json"
        if not path.exists():
            continue
        stats = read(path)["stats"]
        if stats["mode"] != mode or stats["map"] != map_id or stats["runs"] <= 0:
            raise ValueError(path)
        runs.append(stats)
    if len(runs) != 3:
        issues.append(map_id+" incomplete movement")
        continue
    counts = [sum(r[k] for r in runs) for k in ("runs","jumps","resets","noCatch","failed")]
    if any(counts[2:]):
        issues.append(map_id+" inspect landing")
    rows.append([map_id,*counts,total,len(errors),uv,worst["file"],worst["black"]])
if len(rows)==len(maps):
    with (output/"map-qa-1218.csv").open("w",encoding="utf-8-sig",newline="") as f:
        writer = csv.writer(f,lineterminator="\n")
        writer.writerow("地圖 移動測次 起跳輸入 復位 無支撐 失敗 畫面數 載入錯誤 缺少UV 最暗畫面編號 最高近黑占比(%)".split())
        writer.writerows(rows)
    print("Totals", [sum(r[i] for r in rows) for i in range(1,9)])
if issues:
    sys.exit(", ".join(issues))

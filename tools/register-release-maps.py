"""Generate the map catalog from explicitly selected web release packages."""
from pathlib import Path
import argparse
import hashlib
import json
import shutil

ROOT = Path(__file__).resolve().parents[1]
EXTRACT = ROOT / "work/map-extraction"
STAGING = EXTRACT / "web-release-staging"
CHECKS = EXTRACT / "map-verification"
FILES = ("minimap.png", "scene.glb", "placement.json", "vision.json")


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def coord(callout):
    loc = callout["location"]
    return tuple(loc[key] for key in "xyz")


def label(row):
    return " ".join(part for part in (row["superRegionName"], row["regionName"]) if part and part != "None")


def record(slug, alignment):
    folder = STAGING / slug
    missing = [name for name in FILES if not (folder / name).is_file()]
    if missing:
        raise RuntimeError(f"{slug}: missing {', '.join(missing)}")
    reference = load(CHECKS / slug / "reference.json")
    en, zh = reference["en"], reference["zhTW"]
    translated = {(*coord(c), c["superRegion"]): label(c) for c in zh["callouts"]}
    markers = []
    for row in en["callouts"]:
        x, y, z = coord(row)
        markers.append({"en": label(row), "zh-TW": translated[(x, y, z, row["superRegion"])],
                        "x": x, "y": y, "z": z})
    digest = hashlib.sha256()
    for name in FILES:
        with (folder / name).open("rb") as handle:
            while chunk := handle.read(1024 * 1024):
                digest.update(chunk)
    return {
        "id": slug, "label": zh["displayName"], "english": en["displayName"],
        "revision": slug + "-" + digest.hexdigest()[:16],
        "clockwiseTurns": alignment["clockwiseTurnsAttackBelowDefense"],
        **alignment["worldProjection"], "callouts": markers,
    }


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("--qa", action="store_true")
    cli.add_argument("maps", nargs="+")
    options = cli.parse_args()
    aligned = {row["map"].lower(): row for row in load(CHECKS / "alignment.json")}
    requested = sorted(set(options.maps))
    catalog = [record(slug, aligned[slug]) for slug in requested]
    dest = (EXTRACT / "web-release-qa/src" if options.qa else ROOT / "src") / "released-maps.json"
    current = {entry["id"]: entry for entry in load(dest)}
    if options.qa:
        current.clear()
    else:
        receipts = {
            entry["map"]: entry
            for entry in load(EXTRACT / "web-release-qa/browser-results.json")
        }
        for entry in catalog:
            slug = entry["id"]
            browser = receipts.get(slug, {})
            folder = STAGING / slug
            floor_path = folder / "roundtrip.json"
            floor = load(floor_path)
            geometry = folder / "scene.glb"
            if not (
                browser.get("revision") == entry["revision"]
                and browser.get("rejectedVoidDrag")
                and browser.get("povTurned")
                and floor_path.stat().st_mtime_ns >= geometry.stat().st_mtime_ns
                and floor_path.stat().st_mtime_ns >= (folder / "placement.json").stat().st_mtime_ns
                and floor["floorProbes"] > 0
                and floor["visualHeightMismatches"] / floor["floorProbes"]
                <= floor["ascentReferenceMismatchRate"]
            ):
                raise RuntimeError(f"{slug}: browser and floor comparison must pass for release")
        for entry in catalog:
            slug = entry["id"]
            previous = current.get(slug)
            rollback = EXTRACT / "web-release-qa/pre-helper-repair" / slug
            placement_rollback = EXTRACT / "web-release-qa/pre-placement-repair" / slug
            repaired = (STAGING / slug / "visual-helper-repair.json").is_file()
            placement_repaired = (STAGING / slug / "placement-repair.json").is_file()
            if previous and previous["revision"] != entry["revision"] and not (repaired or placement_repaired):
                raise RuntimeError(f"Existing release revision differs for {slug}")
            target = ROOT / "public/maps" / slug
            target.mkdir(parents=True, exist_ok=True)
            for name in FILES:
                origin = STAGING / slug / name
                published = target / name
                if published.is_file():
                    with origin.open("rb") as source, published.open("rb") as out:
                        previous_digest = hashlib.file_digest(out, "sha256").digest()
                        if hashlib.file_digest(source, "sha256").digest() == previous_digest:
                            continue
                    candidates = []
                    if repaired:
                        candidates.append(rollback / name)
                    if placement_repaired:
                        candidates.append(placement_rollback / name)
                    saved_digests = []
                    for saved in candidates:
                        if saved.is_file():
                            with saved.open("rb") as original:
                                saved_digests.append(hashlib.file_digest(original, "sha256").digest())
                    if previous_digest not in saved_digests:
                        raise RuntimeError(f"Existing asset differs: {published}")
                partial = published.with_suffix(published.suffix + ".tmp")
                try:
                    shutil.copyfile(origin, partial)
                    partial.replace(published)
                finally:
                    partial.unlink(missing_ok=True)
    current.update((entry["id"], entry) for entry in catalog)
    pending = dest.with_suffix(".json.tmp")
    pending.write_text(json.dumps(list(current.values()), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    pending.replace(dest)
    print("Registered", ", ".join(requested))


if __name__ == "__main__":
    main()

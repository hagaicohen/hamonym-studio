"""Stage private release candidates from the archive's existing verification receipts."""

import csv
import importlib.util
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path


TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parents[1]
LOCAL = TOOLS / "local"
RELEASE = LOCAL / "r9-acceptance"
spec = importlib.util.spec_from_file_location("archive_media", TOOLS / "build-public-archive.py")
formats = importlib.util.module_from_spec(spec)
spec.loader.exec_module(formats)


def read(file, fallback=None):
    return formats.read(file) if file.is_file() else fallback


def main(extend=False):
    settings = read(LOCAL / "portal-home-draft.json")
    ids = [row["id"] for row in settings["historical"] if row["selected"]]
    existing = read(RELEASE / "index.json", {}) if extend else {}
    if extend:
        formats.require(bool(existing), "Build a private package before extending it")
        ids = [id for id in ids if id not in existing["campaigns"]]
        if not ids:
            return
    sources = {}
    for directory in (LOCAL / "recovery", LOCAL / "reconverted/capture-stage/recovery"):
        ledger = read(directory / "remote-preflight.json", {})
        verified = read(directory / "remote-verified-bindings.json", {})
        for batch in ledger.get("batches", []):
            for draft in batch["drafts"]:
                handles = set(verified.get(draft["sourceId"], {}).get("handles", []))
                for asset in draft["assets"]:
                    if asset.get("remoteHandle") in handles:
                        sources[draft["sourceId"], asset["localHandle"]] = asset
    blockers = []
    with tempfile.TemporaryDirectory(dir=LOCAL) as scratch:
        staged = Path(scratch) / "release"
        staged.mkdir()
        index = {}
        for campaign in ids:
            formats.require(re.fullmatch(r"\d+", campaign), "Invalid source ID")
            folder = staged / campaign
            folder.mkdir()
            source = LOCAL / f"reconverted/drafts/{campaign}.json"
            if not source.is_file():
                source = LOCAL / f"drafts/{campaign}.json"
            bundle = read(source)
            if not bundle:
                blockers.append([campaign, "", "document", "", "", "", "", "מקור מסמך חסר"])
                continue
            document = bundle["document"]
            hero = document.get("content", {}).get("hero", {})
            assets = {row["handle"]: row for row in bundle["mediaManifest"]}
            referenced = set(re.findall(r"hamonymmedia:[a-z0-9-]+", json.dumps(document))) | {
                "hamonymmedia:" + str(row["imageAssetId"]) for row in bundle.get("annex", {}).get("rewards", [])
                if row.get("imageAssetId")
            }
            index[campaign] = {}
            for handle in sorted(referenced):
                row = assets.get(handle, {})
                evidence = row.get("localEvidence") or {}
                proof = sources.get((campaign, handle))
                source_url = row.get("sourceUrl", "")
                role = row.get("role", "unbound")
                mime = evidence.get("mime") or row.get("mime") or ""
                recorded_hash = evidence.get("sha256") or ""
                reason = ""
                if proof and proof.get("source") == source_url and proof.get("embedVerified"):
                    try:
                        formats.provider_url(source_url)
                    except ValueError:
                        reason = "כתובת הטמעה אינה תואמת למדיניות"
                elif not proof or proof.get("source") != source_url or not proof.get("binaryVerified"):
                    reason = "חסרה אסמכתת אישור ושיוך פרטי תואמת"
                else:
                    local_name = evidence.get("file")
                    original = (ROOT / local_name.replace("\\", "/")).resolve() if local_name else None
                    if not original or not original.is_relative_to(LOCAL) or not original.is_file():
                        reason = "קובץ מקומי מקורי לא נמצא"
                    elif not recorded_hash or formats.digest(original) != recorded_hash:
                        reason = "SHA-256 של המקור אינו תואם"
                    else:
                        video = original.suffix.lower() in {".mp4", ".webm"}
                        name = recorded_hash + (original.suffix.lower() if video else ".webp")
                        file = folder / name
                        try:
                            if not file.exists():
                                if video:
                                    shutil.copyfile(original, file)
                                else:
                                    formats.render_image(original, file, handle == (hero.get("videoPoster") or hero.get("image")))
                            formats.validate_media(file)
                            index[campaign][proof["remoteHandle"]] = {
                                "file": name, "sha256": formats.digest(file), "bytes": file.stat().st_size,
                            }
                        except (OSError, ValueError) as error:
                            file.unlink(missing_ok=True)
                            reason = "הקובץ נכשל בפענוח או בכיווץ: " + type(error).__name__
                if reason:
                    blockers.append([campaign, handle, role, source_url, mime, recorded_hash, evidence.get("rights", ""), reason])
            cover_handle = hero.get("videoPoster") if hero.get("mediaType") == "video" else hero.get("image")
            cover_proof = sources.get((campaign, cover_handle))
            if not cover_proof or cover_proof.get("remoteHandle") not in index[campaign]:
                blockers.append([campaign, cover_handle or "", "cover", "", "", "", "", "כיסוי מקורי מאושר לא נארז"])
            formats.write(folder / "source-document.json", document)
            formats.write(folder / "source-manifest.json", {
                "id": campaign, "sourceDocumentSha256": formats.digest(source),
                "packagedDocumentSha256": formats.digest(folder / "source-document.json"),
                "assetCount": len(index[campaign]), "media": index[campaign],
            })
        counts = {campaign: sum(row[0] == campaign for row in blockers) for campaign in ids}
        formats.write(staged / "index.json", {"draftRevision": settings["revision"], "campaigns": index,
                                             "blockerCounts": counts,
                                             "candidates": read(LOCAL / "r9-candidates.json", [])})
        with (staged / "blockers.csv").open("w", encoding="utf-8-sig", newline="") as stream:
            writer = csv.writer(stream)
            writer.writerow(["campaign_id", "asset_handle", "role", "source", "mime", "original_sha256", "rights", "blocker"])
            writer.writerows(blockers)
        if extend:
            for campaign in index:
                formats.require(not (RELEASE / campaign).exists(), f"Unexpected package folder: {campaign}")
            for campaign in index:
                (staged / campaign).rename(RELEASE / campaign)
            for name in ("blockers.csv","source-blockers.csv"):
                with (RELEASE / name).open("a",encoding="utf-8",newline="") as stream:
                    csv.writer(stream).writerows(blockers)
            existing["campaigns"].update(index)
            existing["blockerCounts"].update(counts)
            existing["draftRevision"] = settings["revision"]
            temporary = RELEASE / "index.extend.tmp"
            formats.write(temporary,existing)
            temporary.replace(RELEASE / "index.json")
            print(f"Extended the private package for {len(index)} newly selected campaigns")
            return
        previous = RELEASE.with_name("r9-acceptance-previous")
        formats.require(not previous.exists(), "Move the previous private bundle before regeneration")
        if RELEASE.exists():
            RELEASE.rename(previous)
        try:
            staged.rename(RELEASE)
        except OSError:
            if previous.exists():
                previous.rename(RELEASE)
            raise
    print(f"{len(index)} selected campaigns; {sum(map(len,index.values()))} verified local asset bindings; {len(blockers)} blockers")


def audit():
    index_file = RELEASE / "index.json"
    index = read(index_file)
    blockers = RELEASE / "blockers.csv"
    with blockers.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        fields = reader.fieldnames
        issues = [row for row in reader if not row["blocker"].startswith("היטל מורשה:")]
    public_ok = bool(read(RELEASE / "r13-1-owner-approval.json", {}).get("public"))
    inventory = []
    projections = archived = expected = localized = size = 0
    for campaign, seed in index["campaigns"].items():
        folder = RELEASE / campaign
        page_file = folder / "approved-preview.json"
        page = read(page_file, {})
        preview = page.get("convertedPreview", {})
        projections += bool(preview)
        if preview:
            receipt = folder / "approved-preview.sha256"
            if receipt.is_file():
                formats.require(receipt.read_text(encoding="ascii").strip() == formats.digest(page_file),
                                f"Projection digest mismatch: {campaign}")
        assets = {**seed, **read(folder / "authorized-assets.json", {})}
        archived += len(assets)
        for asset in assets.values():
            name = asset["file"]
            formats.require(formats.FILE.fullmatch(name), f"Invalid media filename: {name}")
            file = folder / name
            formats.validate_media(file)
            formats.require(file.stat().st_size == asset["bytes"] and formats.digest(file) == asset["sha256"],
                            f"Media integrity mismatch: {campaign}/{name}")
            size += asset["bytes"]
        binding_by_slot = {(b["role"], b["ordinal"]): handle for handle, b in preview.get("bindings", {}).items()
                           if b.get("reviewStatus") == "approved" or b.get("reviewedForPrivatePreview")}
        revision = page.get("localBatchRevision", "")
        for entry in page.get("presentation", {}).get("privateMedia", []):
            handle = binding_by_slot.get((entry["role"], entry["ordinal"]))
            if not handle:
                continue
            expected += 1
            asset = assets.get(handle, {})
            file = asset.get("file", "")
            localized += bool(file)
            if not asset:
                issues.append(dict(campaign_id=campaign, asset_handle=handle, role=entry["role"], source=entry["url"],
                                   mime="", original_sha256="", rights="verified-private",
                                   blocker="היטל מורשה: קובץ עדיין אינו שמור בחבילת הקבלה"))
            mime = "image/webp" if file.endswith(".webp") else f"video/{file.rsplit('.', 1)[-1]}" if file else ""
            inventory.append([campaign, revision, handle, entry["role"], entry["url"], file, mime,
                              asset.get("bytes", ""), asset.get("sha256", ""), "verified-private",
                              "owner-approved-staging" if public_ok else "public-approval-not-recorded", "sha256-validated" if file else "not-yet-local"])
        for handle, url in preview.get("approvedEmbeds", {}).items():
            inventory.append([campaign, revision, handle, "embed", url, "", "", "", "", "verified-private",
                              "owner-approved-staging" if public_ok else "public-approval-not-recorded", "playback-pending-manual-acceptance"])
    with (RELEASE / "media-integrity.csv").open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["campaign_id", "projection_revision", "handle", "role", "source", "packaged_file", "mime",
                         "bytes", "sha256", "private", "public", "validation"])
        writer.writerows(inventory)
    with blockers.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(issues)
    index["blockerCounts"] = {id: sum(row["campaign_id"] == id for row in issues) for id in index["campaigns"]}
    temporary = index_file.with_suffix(".audit.tmp")
    formats.write(temporary,index)
    temporary.replace(index_file)
    print(json.dumps({"projections": projections, "localized": localized, "expected": expected,
                      "archived": archived, "bytes": size, "blockers": len(issues)}))


def reconcile():
    """Reissue the private manifests without decoding or converting source assets."""
    index_file = RELEASE / "index.json"
    index = read(index_file)
    blockers = RELEASE / "blockers.csv"
    baseline = RELEASE / "source-blockers.csv"
    if not baseline.exists():
        shutil.copyfile(blockers, baseline)
    with baseline.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        fields = reader.fieldnames
        rows = list(reader)
    receipts = read(LOCAL / "recovery/card-image-remote-receipts.json", {})
    admin = read(LOCAL / "admin-state.json", {})
    ledger = read(LOCAL / "recovery/remote-preflight.json", {})
    aliases = {(asset["remoteHandle"],asset["source"]) for batch in ledger.get("batches", [])
               for draft in batch["drafts"] for asset in draft["assets"] if asset.get("binaryVerified")}
    owner = read(RELEASE / "r13-1-owner-approval.json", {})
    owner_covers = owner.get("covers", {})
    owner_resolved = {tuple(row) for row in owner.get("closed", [])}
    covers = {}
    projections = {}
    manifest = {}
    for campaign, seed in index["campaigns"].items():
        folder = RELEASE / campaign
        projection = read(folder / "approved-preview.json", {})
        preview = projection.get("convertedPreview", {})
        assets = {**seed, **read(folder / "authorized-assets.json", {})}
        projections[campaign] = (preview, assets)
        receipt = receipts.get(campaign, {})
        image_edit = admin.get(campaign, {}).get("fields", {}).get("image")
        handle = receipt.get("handle")
        binding = preview.get("bindings", {}).get(handle, {})
        asset = assets.get(handle, {})
        if (receipt.get("status") == "verified" and image_edit in (None, receipt.get("source"))
                and binding.get("role") != "video"
                and (binding.get("reviewStatus") == "approved" or binding.get("reviewedForPrivatePreview"))
                and asset.get("file", "").endswith(".webp")):
            covers[campaign] = {"handle": handle, "file": asset["file"], "role": binding["role"], "ordinal": binding["ordinal"]}
        if campaign not in covers and image_edit is None:
            hero = preview.get("document", {}).get("content", {}).get("hero", {})
            handle = hero.get("image") if hero.get("mediaType") != "video" else hero.get("videoPoster")
            binding = preview.get("bindings", {}).get(handle, {})
            asset = assets.get(handle, {})
            filename = asset.get("file", "")
            if (binding.get("role") in {"hero", "gallery"} and
                    (binding.get("reviewStatus") == "approved" or binding.get("reviewedForPrivatePreview") is True)
                    and re.fullmatch(r"[a-f0-9]{64}\.webp", filename)
                    and (folder / filename).is_file() and formats.digest(folder / filename) == asset.get("sha256")
                    and (folder / filename).stat().st_size < 120 * 1024):
                covers[campaign] = {"handle": handle, "file": filename, "role": binding["role"],
                                    "ordinal": binding["ordinal"], "originalHero": True}
        explicit = owner_covers.get(campaign)
        if explicit and image_edit is None:
            binding = preview.get("bindings", {}).get(explicit, {})
            asset = assets.get(explicit, {})
            file = folder / asset.get("file", "")
            if (binding.get("reviewStatus") == "approved" and file.is_file() and file.suffix == ".webp"
                    and file.stat().st_size < 120 * 1024 and formats.digest(file) == asset.get("sha256")):
                covers[campaign] = {"handle": explicit, "file": file.name, "role": binding["role"],
                                    "ordinal": binding["ordinal"], "originalHero": True}
        page = folder / "approved-preview.json"
        manifest[campaign] = {
            "revision": projection.get("localBatchRevision"),
            "projection": {"file": f"{campaign}/approved-preview.json", "sha256": formats.digest(page)} if page.exists() else None,
            "cover": covers.get(campaign),
            "media": assets,
            "embeds": preview.get("approvedEmbeds", {}),
        }
    pending, classified = [], []
    for row in rows:
        campaign, role, source = row["campaign_id"], row["role"], row["source"]
        preview, assets = projections.get(campaign, ({}, {}))
        hero = preview.get("document", {}).get("content", {}).get("hero", {})
        match = hero.get("orgLogo")
        if role == "cover":
            category = "תמונת כיסוי חסרה"
            result = "נפתר באמצעות כיסוי חלופי מאושר שכבר נבחר" if campaign in covers else "נדרש כיסוי מקורי מאושר"
            resolved = campaign in covers
        elif (campaign, role, row["asset_handle"]) in owner_resolved and row["asset_handle"] in assets and (
                preview.get("bindings", {}).get(row["asset_handle"], {}).get("reviewStatus") == "approved"):
            category, result, resolved = "קובץ שאושר", "מקור מאומת, שיוך מאושר וקובץ ארוז", True
        elif role == "hero" and preview.get("approvedEmbeds", {}).get(hero.get("video")) == source and source:
            category, result, resolved = "קובץ קיים שאינו משויך", "נפתר: אותו מזהה ספק משויך ומאושר בהיטל", True
        elif role == "logo" and match in assets and (match, source) in aliases:
            category, result, resolved = "קובץ קיים שאינו משויך", "נפתר: מקור הלוגו ומזהה הנכס תואמים לאסמכתה", True
        elif role == "poster" and row["original_sha256"]:
            category, result, resolved = "Poster חסר", "קובץ מקורי קיים; נדרשים אישור זכויות ושיוך פרטי", False
        elif role == "hero" or row["rights"] == "pending":
            category, result, resolved = "אישור זכויות נדרש", "נדרשת אסמכתת אישור פרטית למקור", False
        elif row["blocker"].startswith("היטל מורשה:"):
            category, result, resolved = "בעיית טעינה או רינדור", "שיוך מאושר ללא עותק מקומי בעת הבדיקה", False
        else:
            category, result, resolved = "מדיה חסרה במצאי", "לא נמצאה התאמה מדויקת לנכס המקור ברישומי הגרסה", False
        classified.append({**row, "classification": category, "result": result, "resolved": resolved})
        if not resolved:
            pending.append(row)
    with (RELEASE / "classified-blockers.csv").open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream,fieldnames=fields+["classification","result","resolved"])
        writer.writeheader()
        writer.writerows(classified)
    with blockers.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream,fieldnames=fields)
        writer.writeheader()
        writer.writerows(pending)
    index["covers"] = covers
    temporary = index_file.with_suffix(".repack.tmp")
    formats.write(temporary,index)
    temporary.replace(index_file)
    audit()
    formats.write(RELEASE / "package-manifest.json", {"version":1,"scope":"private-acceptance",
                  "draftRevision":index["draftRevision"],"campaigns":manifest})
    print(json.dumps({"classified":len(rows),"resolved":len(rows)-len(pending),"remaining":len(pending),"covers":len(covers)}))


if __name__ == "__main__":
    if sys.argv[1:] == ["--reconcile"]:
        reconcile()
    elif sys.argv[1:] == ["--audit"]:
        audit()
    elif sys.argv[1:] == ["--extend"]:
        main(extend=True)
    else:
        main()

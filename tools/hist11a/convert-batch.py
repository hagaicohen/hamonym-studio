"""Build local Archive V2 candidates from the existing WordPress snapshot and converter."""
import hashlib
import csv
import json
import re
import sys
import time
from collections import Counter, defaultdict
from html import escape
from pathlib import Path
from urllib.parse import quote, urlsplit
from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "hist05a"))
from converter.__main__ import convert
from converter.common import editorial, key as stable_key
from converter.wordpress import media_reference
from converter.source_layout import media_key, source_layout

SQL_STRING = r"'(?:\\.|[^'\\])*'"
META = re.compile(rf"\(\d+,(\d+),'(_wp_attached_file|_thumbnail_id|campaign_(?:form|currency|subtitle|details|logo|banner_type|banner_image|banner_img|banner_video|banner_poster|content_text)|field_campaign_content_text|updates_content|sponsorships_slider_\d+_sponsorships_(?:logo|name|link))',({SQL_STRING}|NULL)\)")
POST_TOKEN = re.compile(rf"{SQL_STRING}|NULL|-?[\d.]+|[(),]")
UPLOADS = "https://hamonym.com/wp-content/uploads/"


def decode(value):
    if value == "NULL":
        return ""
    if not value.startswith("'"):
        return value
    return re.sub(r"\\(.)", lambda m: {"n": "\n", "r": "\r", "t": "\t", "0": ""}.get(m[1], m[1]), value[1:-1])


def load_source(snapshot, ids):
    posts, meta, attachment, forms = {}, defaultdict(dict), {}, {}
    with snapshot.open(encoding="utf8") as stream:
        for line in stream:
            if line.startswith("INSERT INTO `wp_posts` VALUES "):
                row = []
                for token in POST_TOKEN.findall(line.split(" VALUES ", 1)[1]):
                    if token == "(":
                        row.clear()
                    elif token == ")":
                        if row[0] in ids and row[20] == "'campaign'":
                            posts[row[0]] = {key: decode(row[i]) for i, key in [
                                (4, "body"), (6, "summary"), (7, "status"), (5, "title"), (11, "slug")]}
                    elif token != ",":
                        row.append(token)
            elif line.startswith("INSERT INTO `wp_postmeta` VALUES "):
                for id, key, value in META.findall(line):
                    if key == "_wp_attached_file":
                        attachment[id] = decode(value)
                    elif id in ids:
                        meta[id][key] = decode(value)
            elif line.startswith(("INSERT INTO `wp_gf_form_meta` VALUES ", "INSERT INTO `wp_rg_form_meta` VALUES ")):
                current = line.startswith("INSERT INTO `wp_gf_form_meta`")
                row = []
                for token in POST_TOKEN.findall(line.split(" VALUES ", 1)[1]):
                    if token == "(":
                        row.clear()
                    elif token == ")":
                        if row[0] not in forms or current:
                            for raw in row[1:]:
                                decoded = decode(raw)
                                if not decoded.startswith("{"):
                                    continue
                                try:
                                    definition = json.loads(decoded)
                                except ValueError:
                                    continue
                                if isinstance(definition, dict) and isinstance(definition.get("fields"), list):
                                    forms[row[0]] = definition["fields"]
                                    break
                    elif token != ",":
                        row.append(token)
    return posts, meta, attachment, forms


def reward_fields(fields, form, currency):
    result = []
    for item in fields:
        if not isinstance(item, dict) or item.get("type") != "product":
            continue
        capacity = str(item.get("inventory_max") or "")
        if not capacity.isdigit() or not 0 < int(capacity) <= 1000000:
            continue
        if item.get("inputType") in {"price", "user_defined_price", "calculation"}:
            continue
        def plain(value):
            return BeautifulSoup(str(value or ""), "html.parser").get_text(" ", strip=True)[:1500]
        title = plain(item.get("label"))
        if not title or re.fullmatch(r"(?:סכום|תרומה|תרומה חופשית|סכום אחר|donation|amount)", title, re.I):
            continue
        raw = str(item.get("basePrice") or "").strip().replace(",", "")
        amount = re.fullmatch(r"(?:₪|\$|€)?\s*(\d{1,10}(?:\.\d{1,2})?)\s*(?:₪|\$|€)?", raw)
        price = {"amount": amount[1], "currency": currency} if amount and currency in {"ILS", "USD", "EUR"} else None
        id = str(item.get("id", len(result) + 1))
        result.append({"key": id, "path": f"wp_gf_form_meta.{form}.product.{id}", "title": title,
                       "description": plain(item.get("description")), "price": price, "capacity": int(capacity)})
    return result


def value(row, field):
    return row["metadata"].get(field, {}).get("sourceValue")


def reviewed_drafts(inventory_path, posts):
    """Keep unpublished source material in the authenticated local workspace."""
    admitted = {"4379", "5549"}
    output = []
    with inventory_path.open(encoding="utf-8-sig", newline="") as stream:
        for item in csv.DictReader(stream):
            id = item["original_id"]
            if id not in admitted:
                continue
            post = posts[id]
            paid = sum(json.loads(item["active_paid_entries_by_currency_for_form"] or "{}").values())
            if post["status"] != "draft" or not post["slug"] or item["form_shared_count"] != "1" or not paid or not item["stored_raised"]:
                raise ValueError(f"Reviewed evidence changed for {id}")
            field = lambda val=None: {"sourceValue": val, "proposal": None, "manualValue": None}
            currency = item["currency_config"]
            metric = lambda val, unit, money=None: {"value": val, "unit": unit, "currency": money} if val else None
            output.append({
                "id": id, "sourceId": "hamonym.com:wp_posts:" + id, "originalUrl": "https://hamonym.com/campaign/" + post["slug"] + "/",
                "publishedOn": item["published"][:10], "endDate": item["explicit_end_raw"] or None,
                "ended": bool(item["explicit_end_raw"]), "archiveId": None, "mediaCandidates": [],
                "target": metric(item["target"], "money", currency), "raised": metric(item["stored_raised"], "money", currency),
                "supporters": metric(item["stored_contributors"], "supporters"), "verified": False, "conflict": False,
                "review": "historical operation corroborated; WordPress status is draft",
                "evidence": ["HIST-01: dedicated form with aggregate activity", "wp_posts: editorial story and slug"],
                "metadata": {key: field(post["title"] if key == "title" else None) for key in
                             ("title", "summary", "category", "tags", "organizer", "manager", "location", "image", "hero")},
            })
    return output


def atomic_json(path, data):
    pending = path.with_suffix(".pending")
    pending.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    for attempt in range(6):
        try:
            pending.replace(path)
            break
        except PermissionError:
            if attempt == 5:
                raise
            time.sleep(.1 * (attempt + 1))


def clean_editorial(markup):
    """Remove source-page controls while preserving caption text and its image."""
    markup = re.sub(r"\[/?(?:caption|hamonym_share_buttons|faster_share_buttons|embed|gallery)\b[^\]]*\]",
                    "", markup or "", flags=re.I).strip()
    if not markup:
        return ""
    fragment = BeautifulSoup(markup, "html.parser")
    for control in fragment.select("button, form, script, style, .hamonym-share-buttons, .gform_wrapper, .campaign-btns"):
        if control.parent is not None:
            control.decompose()
    if not fragment.get_text(" ", strip=True) and not fragment.select_one("img[src], img[data-src], img[srcset], img[data-srcset], video[src], video source[src], iframe[src]"):
        return ""
    return str(fragment)


def editorial_source(row, post, meta, attachments, children, rewards, source_page=None, media_evidence=None):
    source_page = source_page or {}
    media_evidence = media_evidence or {}
    def asset(key):
        raw = meta.get(key, "").strip()
        if raw in attachments:
            return UPLOADS + quote(attachments[raw], safe="/"), raw
        return (raw, None) if raw.startswith("https://") else (None, None)

    logo, logo_id = asset("campaign_logo")
    photo, photo_id = asset("campaign_banner_image")
    if not photo:
        photo, photo_id = asset("campaign_banner_img")
    video, _ = asset("campaign_banner_video")
    if not video:
        recorded = BeautifulSoup(meta.get("campaign_banner_video", ""), "html.parser")
        for element in recorded.select("iframe[src],video[src],video source[src]"):
            candidate = element.get("src", "")
            if candidate.startswith("//"):
                candidate = "https:" + candidate
            parsed = urlsplit(candidate)
            if parsed.scheme == "http" and parsed.hostname in {"youtube.com", "www.youtube.com", "youtu.be", "vimeo.com", "player.vimeo.com"}:
                candidate = parsed._replace(scheme="https").geturl()
            if ref := media_reference(candidate, "video"):
                video = ref["sourceUrl"]
                break
    poster, _ = asset("campaign_banner_poster")
    cover, cover_id = asset("_thumbnail_id")
    if not cover:
        cover = source_page.get("card")
    mode = meta.get("campaign_banner_type")
    hero = {"type": "video", "url": video, "attachmentId": None} if video and (mode == "video" or not photo) else (
        {"type": "image", "url": photo, "attachmentId": photo_id} if photo else None)
    observed = source_page.get("hero")
    verified_wp_hero = None
    if not observed and hero and hero["type"] == "image" and photo_id and not media_reference(photo, "image"):
        verified_wp_hero = {"sourceUrl": photo, "attachmentId": photo_id}
    chosen = observed or hero
    if not poster and chosen and chosen["type"] == "video":
        poster = source_page.get("poster") or media_evidence.get(chosen["url"], {}).get("poster")
    if not logo:
        logo = source_page.get("logo")
    sections, seen = [], set()
    for key, title, content in [
        ("post_content", "סיפור הקמפיין", post["body"]),
        ("field_campaign_content_text", "על הקמפיין", meta.get("field_campaign_content_text")),
        ("campaign_content_text", "על הקמפיין", meta.get("campaign_content_text")),
        ("campaign_details", "פרטים נוספים", meta.get("campaign_details")),
        ("updates_content", "עדכונים", meta.get("updates_content")),
    ]:
        content = clean_editorial(content)
        if content and content not in seen:
            sections.append({"key": key, "title": title, "role": "campaign", "path": key, "html": content})
            seen.add(content)
    if not sections:
        sections.extend({**section, "key": f"public-{i}"} for i, section in enumerate(source_page.get("sections", [])))
    sponsors = []
    for key in meta:
        if re.fullmatch(r"sponsorships_slider_\d+_sponsorships_logo", key):
            image, attachment = asset(key)
            name = meta.get(key.removesuffix("logo") + "name")
            if image or name:
                sponsors.append({"key": key, "path": "wp_postmeta." + key, "imageUrl": image,
                                 "attachmentId": attachment, "name": name, "link": meta.get(key.removesuffix("logo") + "link")})
    metrics = []
    for key, kind in [("target", "goal"), ("raised", "raised"), ("supporters", "participants")]:
        item = row[key]
        if item and item["unit"] != "unresolved":
            metrics.append({"key": key, "kind": kind, "scope": "root", "path": "HIST-11A." + key, **item})
    summary = post["summary"] or escape(row["metadata"]["summary"]["proposal"] or value(row, "summary") or "")
    return {
        "format": "wordpress-editorial-v1",
        "source": {"siteOrigin": "https://hamonym.com", "sourceId": row["id"],
                   "canonicalUrl": row["originalUrl"], "locale": "he"},
        "identity": {"title": value(row, "title"), "subtitle": meta.get("campaign_subtitle"),
                     "organizerName": value(row, "organizer"), "path": "wp_posts.post_title",
                     "logoUrl": logo, "logoAttachmentId": logo_id},
        "hero": {"path": observed["path"] if observed else "wp_postmeta.campaign_banner_video/campaign_banner_image",
                 "observed": observed, "configured": hero, "posterUrl": poster},
        "summaryHtml": summary, "sections": sections, "metrics": metrics, "sponsors": sponsors, "rewards": rewards,
        "media": [{"sourceUrl": cover, "type": "image", "attachmentId": cover_id}] if cover else [],
        "relationships": [{"sourceId": id, "path": "wp_posts.post_parent"} for id in children],
        "evidence": [{"path": "wp_posts.ID", "sourceUrl": row["originalUrl"]}],
        "verifiedWpHero": verified_wp_hero,
    }


def apply_historical_template(document):
    defaults = json.loads((HERE / "historical-template-defaults.json").read_text(encoding="utf8"))
    document["template"] = defaults["template"]
    document["content"]["hero"].update(defaults["hero"])
    document["content"]["donatePresentation"] = defaults["donatePresentation"]


def package(row, output):
    doc = output["candidate-campaign-document"]
    normalized = output["normalized-campaign"]
    annex = output["historical-annex"]
    apply_historical_template(doc)
    hero = doc["content"]["hero"]
    source_hero = normalized["hero"]
    plain = lambda text: text.replace("<", "‹").replace(">", "›")
    for item in (hero, doc["content"]["title"]):
        for key, text in item.items():
            if isinstance(text, str):
                item[key] = plain(text)
    handle = lambda id: "hamonymmedia:" + id if id else ""
    hero.update(mediaType="video" if source_hero["type"] == "video" else "image")
    if source_hero["assetId"]:
        hero["video" if source_hero["type"] == "video" else "image"] = handle(source_hero["assetId"])
    hero["videoPoster"] = handle(source_hero["posterAssetId"])
    hero["orgLogo"] = handle(normalized["identity"]["logoAssetId"])
    hero["showOrgLogo"] = bool(hero["orgLogo"])
    blocks = {block["id"]: block for block in doc["content"]["story"]["blocks"]}
    sections = [{"id": section["id"], "title": section["title"],
                 "blocks": [blocks[id] for id in section["blockIds"] if id in blocks]}
                for section in normalized["story"].get("sections", [])]
    sections = [section for section in sections if section["blocks"]]
    if len(sections) > 1:
        doc["content"]["story"]["blocks"] = [{"id": "story-sections", "type": "sections", "displayMode": "tabs",
                                              "mobileDisplayMode": "tabs", "sections": sections}]
    doc["visible"]["footer"] = True
    doc["content"]["footer"] = {"footerRightTitle": plain(value(row, "organizer") or ""), "showBrand": True,
                                  "showSocial": False, "showNewsletter": False, "showContact": False}
    manifest = [{**asset, "handle": handle(asset["id"]), "reviewStatus": "pending"} for asset in annex["media"]]
    return {"sourceId": row["id"], "archiveDocumentFormat": 2, "documentFormatVersion": 1, "document": doc,
            "annex": annex, "mediaManifest": manifest, "review": {
                "hero": "layout-unverified", "rewards": "source-inventory" if normalized["rewards"] else "no-verified-inventory",
                "media": "pending-approval", "donors": "excluded-without-specific-approval",
            }}


def derived_summary(story):
    for block in story["blocks"]:
        if block["type"] not in {"paragraph", "list", "heading"}:
            continue
        runs = block.get("runs", []) or [run for item in block.get("items", []) for run in item]
        text = editorial("".join(run["text"] for run in runs), 1800)
        if len(text) < 55 or re.search(r"\[(?:פרט הושמט|embed|gallery)|^https?\b", text, re.I):
            continue
        if len(text) > 320:
            sentence = max(text.rfind(mark, 65, 320) for mark in (". ", "! ", "? ", "׃"))
            text = text[:sentence + 1] if sentence >= 65 else text[:316].rsplit(" ", 1)[0] + "…"
        return text, block["evidenceIds"]
    return None


def include_verified_attachment(output, candidate, evidence):
    """Retain a proven attachment even when the editorial URL filter rejects its numeric filename."""
    if not evidence or evidence.get("status") not in {"staged-local", "verified-existing"} or not evidence.get("mime", "").startswith("image/"):
        return
    normalized, annex = output["normalized-campaign"], output["historical-annex"]
    if normalized["hero"]["assetId"]:
        return
    scope = normalized["source"]["sourceId"]
    id = stable_key("asset", scope, "hero", candidate["attachmentId"])
    locator = "wp_postmeta._wp_attached_file:" + candidate["attachmentId"]
    evidence_id = stable_key("evidence", scope, locator)
    asset = {"id": id, "role": "hero", "type": "image", "sourceUrl": candidate["sourceUrl"],
             "sourceAttachmentId": candidate["attachmentId"], "aliases": [], "mime": evidence["mime"],
             "width": None, "height": None, "sha256": evidence["sha256"], "availability": "reference-only",
             "rights": "pending", "provider": None, "evidenceIds": [evidence_id]}
    normalized["media"].append(asset)
    normalized["hero"].update({"assetId": id, "type": "image", "state": "candidate", "evidenceIds": [evidence_id]})
    output["source-evidence"]["entries"].append({"id": evidence_id, "sourceKind": "wordpress", "locator": locator,
                                                 "sourceUrl": candidate["sourceUrl"], "valueSummary": None, "observedAt": None})
    annex["issues"][:] = [issue for issue in annex["issues"] if not (issue["category"] == "missing" and issue["path"] == "/hero")]


def convert_captured_layout(source, directory, *, r2=False, r3=False, r4=False, embedded_title=False):
    recovery = directory / "recovery"
    def load(path):
        return json.loads(path.read_text(encoding="utf-8"))
    catalog = load(HERE / "catalog.json")["campaigns"]
    row = next(row for row in catalog if row["id"] == source)
    bundle = load(directory / "drafts" / (source + ".json"))
    ledger = load(recovery / "remote-preflight.json")
    entry = next(draft for batch in ledger["batches"] for draft in batch["drafts"] if draft["sourceId"] == source)
    verified = load(recovery / "remote-verified-bindings.json")[source]["handles"]
    approved = {media_key(asset["source"]): asset["remoteHandle"] for asset in entry["assets"]
                if asset["binaryVerified"] and asset["remoteHandle"] in verified}
    result = source_layout((recovery / (source + "-view-source.html")).read_bytes(), row["originalUrl"],
                           bundle["document"], approved, (p.read_bytes() for p in sorted(recovery.glob(source + "-child-*.html"))),
                           responsive_media=r2 or r3 or r4, embedded_title=embedded_title, strip_share=r3 or r4)
    manual_file = directory / "admin-state.json"
    manual = (load(manual_file).get(source, {}).get("fields", {}) if manual_file.exists() else {})
    apply_historical_template(result["document"])
    content = result["document"]["content"]
    if manual.get("hero") in {"regular", "split"}:
        content["hero"]["splitEnabled"] = manual["hero"] == "split"
    if "title" in manual:
        content["hero"]["title"] = manual["title"]
    if "summary" in manual:
        content["title"]["description"] = manual["summary"]
    if "organizer" in manual:
        content["hero"]["subtitle"] = manual["organizer"]
    result["evidence"]["catalogObservations"] = {name: row.get(name) for name in ("target", "raised", "supporters", "endDate")}
    result["evidence"]["childInventoryIds"] = [x["id"] for x in load(HERE / "catalog.json")["exclusions"]
                                               if x.get("parentId") == source]
    if r2 or r3 or r4:
        content["hero"].pop("tag", None)
        observations = result["evidence"]["observations"]
        catalog_values = result["evidence"]["catalogObservations"]
        result["metricReview"] = {
            name: {
                "sourceValue": observations.get(name), "source": row["originalUrl"] + "#campaign-meta",
                "catalogValue": catalog_values.get(name), "catalogSource": row["sourceId"] + " / HIST-11",
                "verification": "conflict" if catalog_values.get(name) and
                    str(catalog_values[name].get("value", "")).strip() != re.sub(r"[^\d.]", "", observations.get(name, "")) else "observed",
                "approvedDisplayValue": None,
            } for name in ("target", "raised", "supporters")
        }
    if r4:
        dom = BeautifulSoup((recovery / (source + "-view-source.html")).read_bytes(), "html.parser", from_encoding="utf-8")
        result["sourceDonors"] = []
        for card in dom.select("#last-top-contributors .col-sm-2"):
            text = card.get_text(" ", strip=True)
            observed = re.fullmatch(r"(.+?)\s*₪\s*([\d,]+(?:\.\d{1,2})?)", text)
            if observed:
                result["sourceDonors"].append({"displayName": observed[1].strip(), "amount": observed[2].replace(",", ""),
                                               "currency": "ILS"})
    suffix = "-r4" if r4 else "-r3" if r3 else "-r2" if r2 else ""
    atomic_json(recovery / (source + "-source-layout" + suffix + ".json"), result)
    print("Local structural draft:", source, "rewards:", len(result["rewards"]))


def main():
    if len(sys.argv) in (4, 5) and sys.argv[1] in {"--source-layout-r2", "--source-layout-r3", "--source-layout-r4"}:
        if len(sys.argv) == 5 and sys.argv[4] != "--embedded-hero-title":
            raise SystemExit("Unknown structural conversion option")
        convert_captured_layout(sys.argv[2], Path(sys.argv[3]), r2=sys.argv[1].endswith("r2"),
                                r3=sys.argv[1].endswith("r3"), r4=sys.argv[1].endswith("r4"), embedded_title=len(sys.argv) == 5)
        return
    if len(sys.argv) == 4 and sys.argv[1] == "--source-layout":
        convert_captured_layout(sys.argv[2], Path(sys.argv[3]))
        return
    args = sys.argv[1:]
    include_pilots = "--include-pilots" in args
    args = [arg for arg in args if arg != "--include-pilots"]
    source, destination = map(Path, args[:2])
    if include_pilots and destination.exists():
        raise SystemExit("Pilot conversion requires a new output directory")
    catalog = json.loads((HERE / "catalog.json").read_text(encoding="utf8"))
    destination.mkdir(parents=True, exist_ok=True)
    drafts = destination / "drafts"
    drafts.mkdir(exist_ok=True)
    index_path = destination / "conversion.json"
    index = json.loads(index_path.read_text(encoding="utf8")) if index_path.exists() else {}
    children = defaultdict(list)
    for record in catalog["exclusions"]:
        if record["reason"] == "child":
            children[record["parentId"]].append(record["id"])
    rows = {row["id"]: row for row in catalog["campaigns"] if include_pilots or not row["archiveId"]}
    posts, meta, attachments, forms = load_source(source, {row["id"] for row in catalog["campaigns"]} | {"4379", "5549"})
    supplemental_path = destination / "reviewed-source.json"
    if include_pilots:
        supplemental = json.loads((HERE / "local/reviewed-source.json").read_text(encoding="utf8"))
        atomic_json(supplemental_path, supplemental)
    elif len(args) > 2:
        supplemental = reviewed_drafts(Path(args[2]), posts)
        atomic_json(supplemental_path, supplemental)
    else:
        supplemental = json.loads(supplemental_path.read_text(encoding="utf8")) if supplemental_path.exists() else []
    rows.update({row["id"]: row for row in supplemental})
    recovery = destination / "recovery"
    def recovered(name):
        path = (HERE / "local/recovery" if include_pilots else recovery) / (name + "-evidence.json")
        return json.loads(path.read_text(encoding="utf8")) if path.exists() else {}
    pages, assets = recovered("page"), recovered("media")
    attachment_candidates = set()
    admitted = {row["id"] for row in supplemental}
    form_references = Counter(meta[id].get("campaign_form") for id in posts)
    pipeline = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    counts = Counter()
    for id, row in rows.items():
        path = drafts / f"{id}.json"
        try:
            post = posts[id]
            if post["status"] != "publish" and id not in admitted:
                raise ValueError("root-not-published")
            form = meta[id].get("campaign_form")
            rewards = reward_fields(forms.get(form, []), form, meta[id].get("campaign_currency")) if form_references[form] == 1 else []
            payload = editorial_source(row, post, meta[id], attachments, children[id], rewards,
                                       pages.get(id, {}), assets)
            attachment_candidate = payload.get("verifiedWpHero")
            if attachment_candidate:
                attachment_candidates.add(attachment_candidate["sourceUrl"])
            attachment_evidence = assets.get(attachment_candidate["sourceUrl"]) if attachment_candidate else None
            fingerprint = hashlib.sha256(json.dumps([pipeline, payload, attachment_evidence], sort_keys=True).encode()).hexdigest()
            if index.get(id, {}).get("fingerprint") == fingerprint and path.is_file():
                counts["resumed"] += 1
                continue
            if index.get(id, {}).get("state") != "local":
                index[id] = {"state": "processing"}
                atomic_json(index_path, index)
            output = convert(payload)
            derived = None
            if not output["normalized-campaign"]["summary"]:
                found = derived_summary(output["normalized-campaign"]["story"])
                source_summary = pages.get(id, {}).get("summary")
                if found or source_summary:
                    text, evidence_ids = found if found else (source_summary["value"][:320], [source_summary["path"]])
                    payload["summaryHtml"] = escape(text)
                    output = convert(payload)
                    if output["normalized-campaign"]["summary"]:
                        derived = {"value": text, "confidence": "high", "method": "source-excerpt",
                                   "evidenceIds": evidence_ids, "evidence": "original editorial story or matched page metadata"}
            if attachment_candidate:
                include_verified_attachment(output, attachment_candidate, attachment_evidence)
            bundle = package(row, output)
            if derived:
                bundle["review"]["derivedSummary"] = derived
            for asset in bundle["mediaManifest"]:
                entry = assets.get(asset["sourceUrl"])
                if entry:
                    asset["localEvidence"] = entry
            gaps = Counter(issue["category"] for issue in bundle["annex"]["issues"])
            atomic_json(path, bundle)
            index[id] = {"state": "local", "fingerprint": fingerprint, "gaps": dict(gaps),
                         "media": len(bundle["mediaManifest"]), "blocks": len(bundle["annex"]["story"]["blocks"]),
                         "rewards": len(bundle["annex"]["rewards"]), "sponsors": len(bundle["annex"]["sponsors"]),
                         "imageOptions": [{"id": asset["sourceUrl"], "label": asset["role"]} for asset in bundle["mediaManifest"]
                                          if asset["type"] == "image" and asset["role"] in {"hero", "poster", "other"}]}
            counts["converted"] += 1
        except Exception as error:
            failure = {"error": type(error).__name__, "path": list(getattr(error, "absolute_path", []))}
            previous = index.get(id, {})
            index[id] = {**previous, "lastError": failure} if previous.get("state") == "local" and path.is_file() else {
                "state": "error", **failure}
            counts["errors"] += 1
        atomic_json(index_path, index)
    print(json.dumps({"processed": counts, "total": Counter(item["state"] for item in index.values()),
                      "preservedPilots": 0 if include_pilots else sum(bool(row["archiveId"]) for row in catalog["campaigns"])}))
    recovery.mkdir(exist_ok=True)
    atomic_json(recovery / "attachment-candidates.json", sorted(attachment_candidates))


if __name__ == "__main__":
    main()

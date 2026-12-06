"""Offline profiling, design selection and target capability resolution."""

from collections import Counter
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path

from jsonschema import Draft202012Validator


DEVICES = ("desktop", "mobile")
CONTRACTS = Path(__file__).resolve().parents[1] / "design-contracts"
PALETTE = {"primary": "#246f65", "secondary": "#e7b46e", "surface": "#f8f5ef",
           "ink": "#203a36", "font": "Heebo"}


def fingerprint(value):
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return sha256(encoded.encode("utf-8")).hexdigest()


def verify_contract(name, value):
    schema = json.loads((CONTRACTS / f"{name}.schema.json").read_text(encoding="utf-8"))
    Draft202012Validator(schema).validate(value)
    return value


def load_capabilities(path=None):
    path = path or CONTRACTS / "archive-preview-v1.json"
    return verify_contract("capability-matrix", json.loads(path.read_text(encoding="utf-8")))


def campaign_profile(campaign):
    media = {asset["id"]: {key: asset[key] for key in
             ("id", "type", "role", "availability", "rights", "provider", "width", "height", "evidenceIds")}
             for asset in campaign["media"]}
    story = campaign["story"]
    # A gallery inside the story is never promoted to a HERO series.
    series = campaign["hero"].get("seriesAssetIds", [])
    return verify_contract("campaign-profile", {
        "schemaVersion": 1, "sourceFingerprint": fingerprint(campaign),
        "identityEvidence": campaign["identity"]["evidenceIds"],
        "summaryEvidence": [entry["id"] for entry in campaign["evidence"]
                            if entry["locator"] == "wp_posts.post_excerpt"],
        "summaryLength": sum(len(run["text"]) for run in campaign["summary"]),
        "hero": {**campaign["hero"], "seriesAssetIds": [
            asset_id for asset_id in dict.fromkeys(series)
            if asset_id in media and media[asset_id]["type"] == "image" and media[asset_id]["role"] == "hero"
        ]},
        "logoAssetId": campaign["identity"]["logoAssetId"],
        "media": media,
        "story": { "blocks": [{key: block[key] for key in ("id", "type", "assetId", "assetIds", "evidenceIds")
                                if key in block} for block in story["blocks"]],
                   "sections": story.get("sections", []) },
        "metrics": campaign["metrics"],
        "rewards": [{"id": item["id"], "evidenceIds": item["evidenceIds"]} for item in campaign["rewards"]],
        "sponsors": [{"id": item["id"], "evidenceIds": item["evidenceIds"]} for item in campaign["sponsors"]],
    })


def preferred_design(profile):
    hero = profile["hero"]
    story = profile["story"]
    goals = [metric for metric in profile["metrics"]
             if metric["kind"] == "goal" and metric["scope"] == "root" and metric["value"] is not None]
    goal = next((metric for metric in goals if metric["unit"] not in ("money", "other")),
                goals[0] if goals else None)
    monetary = goal and goal["unit"] == "money"
    roles = {section["role"] for section in story["sections"]}
    long_intro = profile["summaryLength"] >= 200
    headings = Counter(block["type"] for block in story["blocks"])["heading"]
    if len(hero["seriesAssetIds"]) >= 2 and hero["state"] == "observed":
        template, layout, rule = "slider", "linear", "observed-hero-series"
    elif monetary and long_intro and {"about", "faq"} <= roles:
        template, layout, rule = "panorama", "split-intro", "multi-part-editorial-intro"
    elif monetary and long_intro and (len(roles) >= 3 or headings >= 12):
        template, layout, rule = "panorama", "independent-sidebar", "fundraising-reference-alongside-story"
    else:
        template, layout, rule = "nature", "linear", "narrative-or-compact-intro"

    asset = profile["media"].get(hero["assetId"], {})
    provider = (asset.get("provider") or {}).get("kind")
    hero_type = "slider" if template == "slider" else hero["type"]
    evidence = profile["identityEvidence"]
    story_evidence = list(dict.fromkeys(ev for block in story["blocks"] for ev in block["evidenceIds"]))
    decisions = []
    for device in DEVICES:
        desktop = device == "desktop"
        arrangement = layout if desktop else "linear"
        specs = [
            ("layout", arrangement if arrangement != "linear" else "linear", arrangement,
             [*evidence, *hero["evidenceIds"], *(goal["evidenceIds"] if goal else []), *story_evidence[:1]]),
            ("hero", f"hero-{provider or 'file'}" if hero_type == "video" else f"hero-{hero_type}",
             {"type": hero_type, "assetId": hero["assetId"], "provider": provider}, hero["evidenceIds"]),
            ("logo", "logo", "hero-identity" if profile["logoAssetId"] else "omitted", evidence),
            ("summary", "summary", ("alongside-hero" if arrangement == "split-intro" else "after-hero")
             if profile["summaryLength"] else "omitted", profile["summaryEvidence"]),
            ("metrics", "metrics-money" if monetary else "metrics-count", (
                "sidebar" if arrangement == "independent-sidebar" else "alongside-summary"
                if arrangement == "split-intro" else "after-summary") if goal else "omitted",
             goal["evidenceIds"] if goal else []),
            ("story", "story-sections" if len(story["sections"]) > 1 else "story-flat",
             "after-intro" if story["blocks"] else "omitted", story_evidence),
            ("rewards", "historical-rewards", "after-story" if profile["rewards"] else "omitted",
             [ev for item in profile["rewards"] for ev in item["evidenceIds"]]),
            ("sponsors", "sponsors", "after-story" if profile["sponsors"] else "omitted",
             [ev for item in profile["sponsors"] for ev in item["evidenceIds"]]),
            ("theme", "theme", "neutral-studio-palette", evidence),
        ]
        for component, capability, target, refs in specs:
            if component == "layout":
                fallback = "linear"
            elif component == "hero":
                fallback = ["poster", "role-confirmed-image", "text"]
            elif component == "story":
                fallback = "flat-headings"
            elif component == "summary":
                fallback = "after-hero"
            else:
                fallback = "annex"
            decisions.append({"decisionId": f"{component}:{device}", "device": device, "component": component,
                              "requirement": capability, "target": target, "evidenceIds": sorted(set(refs)),
                              "rationale": {"layout": rule, "theme": "no-approved-brand-palette-input"}.get(
                                  component, f"source-role-{component}"),
                              "alternatives": fallback})
    return verify_contract("preferred-design", {
        "schemaVersion": 1, "rulesVersion": "1.0.0", "profileFingerprint": fingerprint(profile),
        "template": template, "templateRule": rule,
        "heroSeries": hero["seriesAssetIds"] if template == "slider" else [],
        "primaryMetric": ({key: goal[key] for key in ("unit", "scope", "currency")} if goal else None),
        "palette": deepcopy(PALETTE), "decisions": decisions,
    })


def capability_gap(matrix, capability, device):
    row = matrix["features"].get(capability)
    if row is None:
        return "C", "capability-unverified"
    support = row[device]
    if not support["renderer"]:
        return "D", "renderer-capability-missing"
    if not support["contract"] or not support["adapter"]:
        return "C", "target-projection-unavailable"
    return None


def resolve_design(profile, preferred, matrix, *, asset_bindings=None):
    verify_contract("capability-matrix", matrix)
    if preferred["profileFingerprint"] != fingerprint(profile):
        raise ValueError("PreferredDesign does not match CampaignProfile")
    bindings = {} if asset_bindings is None else asset_bindings
    if not isinstance(bindings, dict) or any(
        asset_id not in profile["media"] or not isinstance(row, dict)
        or set(row) != {"state", "available"} or row["state"] not in ("approved", "pending", "rejected")
        or type(row["available"]) is not bool for asset_id, row in bindings.items()
    ):
        raise ValueError("Invalid asset availability assertions")

    def usable(asset_id):
        asset = profile["media"].get(asset_id)
        binding = bindings.get(asset_id, {})
        return bool(asset and asset["rights"] != "rejected" and binding.get("state") == "approved"
                    and binding.get("available") is True)

    def image_fallback(devices):
        if any(capability_gap(matrix, "hero-image", device) for device in devices):
            return None
        candidates = [profile["hero"]["posterAssetId"], *preferred["heroSeries"], *(
            asset["id"] for asset in profile["media"].values()
            if asset["role"] == "hero" and asset["type"] == "image")]
        return next((asset_id for asset_id in candidates if usable(asset_id)
                     and profile["media"][asset_id]["type"] == "image"), None)

    def safe_hero(devices):
        image = image_fallback(devices)
        if image:
            return {"type": "image", "assetId": image, "provider": None}
        if not any(capability_gap(matrix, "hero-text", device) for device in devices):
            return {"type": "text", "assetId": None, "provider": None}
        return None

    records = []
    for decision in preferred["decisions"]:
        component = decision["component"]
        device = decision["device"]
        target = decision["target"]
        gap = capability_gap(matrix, decision["requirement"], device)
        result, status, gaps = target, "mapped", []
        if target == "omitted":
            result, status = None, "omitted"
        elif component == "hero":
            selected = target["assetId"]
            if gap:
                gaps.append(gap)
            if target["type"] == "slider":
                available = all(usable(asset_id) for asset_id in preferred["heroSeries"])
            else:
                available = target["type"] == "text" or usable(selected)
            if not available:
                gaps.append(("E", "no-approved-available-hero-binding"))
            if gaps:
                result = safe_hero((device,))
                status = "fallback" if result else "blocked"
        elif component == "logo" and not usable(profile["logoAssetId"]):
            gaps, result, status = [("E", "no-approved-available-logo-binding")], None, "blocked"
        elif component == "metrics":
            # Historical amounts belong to the annex and a separately authorized projection.
            gaps = ([gap] if gap else []) + [("E", "no-reviewed-metric-set-in-offline-input")]
            result, status = None, "blocked"
        elif component == "sponsors":
            gaps = ([gap] if gap else []) + [("E", "sponsor-review-required")]
            result, status = None, "blocked"
        elif component == "rewards":
            # The document profile contains no historical reward module.
            gaps = [gap] if gap else [("C", "historical-rewards-outside-document-profile")]
            result, status = None, "blocked"
        elif component == "story" and decision["requirement"] == "story-sections":
            gaps = [gap or ("C", "sections-outside-document-profile")]
            result = "flat-headings" if not capability_gap(matrix, "story-flat", device) else None
            status = "fallback" if result else "blocked"
        elif gap:
            gaps.append(gap)
            result = "linear" if component == "layout" and not capability_gap(matrix, "linear", device) else None
            status = "fallback" if result else "blocked"
        if component == "summary" and result == "alongside-hero" and capability_gap(matrix, "split-intro", device):
            gaps.append(capability_gap(matrix, "split-intro", device))
            result, status = "after-hero", "fallback"
        records.append({**decision, "effective": result, "status": status,
                        "gaps": [{"class": code, "reason": reason} for code, reason in gaps],
                        "requiredApproval": any(code == "E" for code, _ in gaps)})

    by_id = {decision["decisionId"]: decision for decision in records}
    heroes = [by_id[f"hero:{device}"] for device in DEVICES]
    if heroes[0]["effective"] != heroes[1]["effective"]:
        # CampaignDocument has one media binding shared by both devices.
        fallback = safe_hero(DEVICES)
        for row in heroes:
            row["effective"] = fallback
            row["status"] = "fallback" if fallback else "blocked"
            row["gaps"].append({"class": "C", "reason": "hero-media-is-shared-by-devices"})
    template = preferred["template"]
    if (template == "panorama" and by_id["layout:desktop"]["effective"] in (None, "linear")) or (
        template == "slider" and any(by_id[f"hero:{device}"]["status"] != "mapped" for device in DEVICES)
    ):
        template = "nature"
    media_decisions = []
    for block in profile["story"]["blocks"]:
        if block["type"] not in ("image", "video", "gallery"):
            continue
        asset_ids = block.get("assetIds") or [block["assetId"]]
        gaps = [capability_gap(matrix, f"story-{block['type']}", d) for d in DEVICES]
        gaps = list(dict.fromkeys(gap for gap in gaps if gap))
        if not all(usable(asset_id) for asset_id in asset_ids):
            gaps.append(("E", "no-approved-available-story-binding"))
        media_decisions.append({"blockId": block["id"], "assetIds": asset_ids,
                                "evidenceIds": block["evidenceIds"], "status": "blocked" if gaps else "mapped",
                                "gaps": [{"class": code, "reason": reason} for code, reason in gaps]})
    return verify_contract("resolution-plan", {
        "schemaVersion": 1, "preferredFingerprint": fingerprint(preferred),
        "capabilitiesVersion": matrix["matrixVersion"], "accessMode": "offline-draft",
        "preferredTemplate": preferred["template"], "effectiveTemplate": template,
        "decisions": records, "mediaDecisions": media_decisions,
    })

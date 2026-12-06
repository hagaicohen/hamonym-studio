import json
import re
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker

from .common import PRIVATE

SCHEMA = Path(__file__).resolve().parents[1] / "HIST-04F_NORMALIZED_CAMPAIGN_SCHEMA.json"


def validate(campaign):
    schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
    Draft202012Validator(schema, format_checker=FormatChecker()).validate(campaign)
    source_id = campaign["source"]["sourceId"]
    if not source_id.isascii() or not source_id.isdigit():
        raise ValueError("WordPress source ID must be numeric")
    for relationship in campaign["relationships"]:
        if not relationship["target"]["sourceId"].isascii() or not relationship["target"]["sourceId"].isdigit():
            raise ValueError("WordPress child ID must be numeric")
    entities = [campaign[k] for k in ("media","metrics","rewards","sponsors","relationships","evidence","issues")]
    entities.extend([campaign["story"]["blocks"], campaign["story"].get("sections",[])])
    ids = [item["id"] for group in entities for item in group]
    if len(ids) != len(set(ids)):
        raise ValueError("Duplicate normalized IDs")
    evidence = {x["id"] for x in campaign["evidence"]}
    media = {x["id"] for x in campaign["media"]}
    metrics = {x["id"]: x for x in campaign["metrics"]}
    for group in entities + [[campaign["hero"],campaign["identity"]]]:
        for item in group:
            if not set(item.get("evidenceIds",[])) <= evidence:
                raise ValueError("Unknown evidence reference")
            for field in ("assetId","posterAssetId","logoAssetId","imageAssetId"):
                if (ref := item.get(field)) is not None and ref not in media:
                    raise ValueError("Unknown media reference")
            if not set(item.get("assetIds",[]) + item.get("seriesAssetIds",[])) <= media:
                raise ValueError("Unknown gallery or HERO series media reference")
            if not set(item.get("inputMetricIds",[])) <= metrics.keys() or item.get("id") in item.get("inputMetricIds",[]):
                raise ValueError("Invalid metric derivation reference")
            locator = re.sub(r"#node:[a-f0-9]{24}:\d+$", "", item.get("locator",""))
            if PRIVATE.search(locator):
                raise ValueError("Sensitive evidence locator")
    def walk_metric(mid, visited):
        if mid in visited:
            raise ValueError("Cyclic metric derivation")
        m = metrics[mid]
        for parent in m["inputMetricIds"]:
            q = metrics[parent]
            if any(m[k] != q[k] for k in ("scope","unit","currency")):
                raise ValueError("Incompatible metric derivation scope")
            walk_metric(parent, visited | {mid})
    for mid in metrics:
        walk_metric(mid,set())
    story = campaign["story"]
    if story["mode"] == "sections":
        order = [bid for s in story["sections"] for bid in s["blockIds"]]
        if order != [b["id"] for b in story["blocks"]]:
            raise ValueError("Story section references must partition the ordered story")

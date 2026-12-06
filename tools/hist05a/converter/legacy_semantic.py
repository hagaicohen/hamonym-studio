"""Project DOM evidence into a compact, offline Studio assembly input."""
import argparse
from decimal import Decimal
import json
from pathlib import Path

from .common import key
from .legacy_html import asset, extract, explicitly_hidden, parse_dom, render_report
from .projection import rich_runs
from .wordpress import parse_content


def campaign_components(raw, evidence):
    rows = evidence["elements"]
    source = evidence["source"]
    identity = source["campaignId"] or source["url"]
    dom = parse_dom(raw)
    components, bindings = [], {}

    def add(role, refs, content, target, support="supported", approval="none", visibility=None):
        components.append({"id": key("component", identity, role), "role": role, "content": content,
                           "position": min((r["order"] for r in refs), default=None),
                           "sourceNodes": [r["id"] for r in refs], "studioTarget": target,
                           "sourceVisibility": visibility or (refs[0]["sourceVisibility"] if refs else "missing"),
                           "recognition": "identified" if refs else "missing",
                           "studioSupport": support, "approval": approval,
                           "mediaDependencies": list(dict.fromkeys(
                               m["sourceUrl"] for r in refs for m in r["media"])),
                           "projection": "annex"})

    def of(*roles):
        return [r for r in rows if r["role"] in roles]

    intro = of("intro")
    info = intro[0]["content"] if intro else {}
    add("title", intro, info.get("title"), "content.hero.title")
    add("summary", intro, info.get("summary", []), "content.title.description")
    logo = of("logo")
    add("logo", logo, [m for r in logo for m in r["media"]], "content.hero.orgLogo", approval="media")
    heroes = of("hero", "hero-wrapper")
    media = {m["sourceUrl"]: m for row in heroes for m in row["media"]}
    vimeo = any((m.get("provider") or {}).get("kind") == "vimeo" for m in media.values())
    add("hero", heroes, {"media": list(media.values()), "title": info.get("title"),
                        "sourceLayouts": [r["layout"] for r in heroes]},
        "content.hero", "text-fallback" if vimeo else "supported", "media")

    metrics = of("metrics")
    observations = [item for region in metrics for item in region["content"]]
    cash = [r for r in observations if r["unit"] in ("money", "subscriptions") and r["amount"] is not None]
    calculated = None
    if len(cash) == 2 and cash[0]["unit"] == cash[1]["unit"] and cash[0]["label"] == "יעד" and Decimal(cash[0]["amount"]):
        calculated = str(Decimal(cash[1]["amount"]) * 100 / Decimal(cash[0]["amount"]))
    add("metrics", metrics, {"observations": observations, "calculatedPercent": calculated},
        "content.stats + historical metrics", approval="metrics")
    donations = of("donation")
    add("donation", donations, {"mode": "ARCHIVE_READ_ONLY",
                               "sourceControls": [r["content"] for r in donations]},
        "content.donate / donationBox (archive projection)", "archive-projection")
    add("share", of("share"), {"channels": sorted({c for r in of("share") for c in r["content"]["channels"]})},
        "content.share", approval="public-canonical")

    panels = sorted(of("section", "updates"), key=lambda r: r["content"]["menuOrder"])
    if not panels:
        panels = of("story")
    sections, evidence_refs = [], []
    for panel in panels:
        access = panel["sourceVisibility"]
        region = dom.select_one(panel["source"]["path"])
        # A fresh subtree protects the full DOM evidence from editorial filtering.
        region = parse_dom(str(region).encode()) if region else None
        blocks, omissions = [], []
        if region and access != "hidden":
            for node in list(region.select(
                    ".hamonym-share-buttons, .card-inventory-list, #card-inventory-list, "
                    ".last-top-contributors, #last-top-contributors, .sponsorship-slider, "
                    ".gform_wrapper, .campaign-donate, .donate-button")):
                if node.name:
                    node.decompose()
            for node in list(region.find_all(True))[1:]:
                if node.name and explicitly_hidden(node):
                    node.decompose()
            # The recognizer handles the single safe WordPress video cache marker.
            for video in region.find_all("video"):
                if ref := asset(video, source["url"]):
                    video["src"] = ref["sourceUrl"]
            ast, omissions = parse_content(str(region))
            for ordinal, item in enumerate(ast, 1):
                block_id = key("block", identity, panel["id"], ordinal)
                kind = item["type"]
                if "media" in item:
                    media_ref = item["media"]
                    provider = (media_ref.get("provider") or {}).get("kind")
                    if kind == "video" and provider:
                        omissions.append(f"story-{provider}-embed-unsupported")
                        blocks.append({"id": block_id, "type": kind, "sourceMedia": media_ref, "status": "unsupported"})
                        continue
                    handle = "hamonymmedia:" + key("asset", identity, media_ref["sourceUrl"])
                    bindings[handle] = {"sourceMedia": media_ref, "rights": "pending"}
                    blocks.append({"id": block_id, "type": kind, "mediaHandle": handle, "status": "pending-media"})
                elif kind == "list":
                    tag = "ol" if item["ordered"] else "ul"
                    markup = f"<{tag}>" + "".join(f"<li>{rich_runs(runs)}</li>" for runs in item["items"]) + f"</{tag}>"
                    blocks.append({"id": block_id, "type": "text", "value": markup})
                else:
                    tag = f"h{item['level']}" if kind == "heading" else "p"
                    blocks.append({"id": block_id, "type": "text", "value": f"<{tag}>{rich_runs(item['runs'])}</{tag}>"})
        evidence_refs.append(panel)
        sections.append({"id": key("section", identity, panel["id"]),
                         "title": (panel["content"] or {}).get("label") or "הסיפור",
                         "visibility": access, "sourceNode": panel["id"], "blocks": blocks,
                         "omissions": sorted(set(omissions))})
    add("story", evidence_refs, sections, "content.story.blocks[].sections (STUDIO-01R V5)", visibility="source-tabs")
    components[-1]["mediaDependencies"] = list(dict.fromkeys(
        (bindings[b["mediaHandle"]]["sourceMedia"] if "mediaHandle" in b else b["sourceMedia"])["sourceUrl"]
        for section in sections for b in section["blocks"] if "mediaHandle" in b or "sourceMedia" in b))
    add("rewards", of("reward"), [{"id": r["id"], "content": r["content"], "media": r["media"]}
                                  for r in of("reward")], "content.rewards.items (archive projection)",
        "archive-projection", "media")
    add("donors", of("donors"), [r["content"] for r in of("donors")], "donors (approved display data)",
        "archive-projection", "privacy")
    add("partners", of("partner"), [{"content": r["content"], "media": r["media"]}
                                    for r in of("partner")], "sponsors (archive projection)",
        "archive-projection", "media")
    for component in components:
        if component["recognition"] == "missing":
            component["projection"] = "missing"
    return {"schemaVersion": 1, "source": source, "components": components,
            "unresolvedMedia": bindings, "mode": "ARCHIVE_READ_ONLY"}


def build_inputs(html, source, campaign_id, previous, output, *, stylesheets=(), layout=False, classifications=()):
    raw = html.read_bytes()
    evidence = extract(raw, source, campaign_id)
    semantic = campaign_components(raw, evidence)
    output.mkdir(parents=True, exist_ok=True)
    for name, data in (("CAMPAIGN_MAP", evidence), ("SEMANTIC_MAP", semantic)):
        (output / f"{name}.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if layout:
        from .semantic_layout import semantic_layout
        tree = semantic_layout(raw, source, stylesheets, classifications=classifications)
        (output / "SEMANTIC_LAYOUT.json").write_text(json.dumps(tree, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (output / "RECOGNITION_HE.md").write_text(render_report(evidence, previous), encoding="utf-8")
    return semantic


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path)
    parser.add_argument("--source", required=True)
    parser.add_argument("--campaign-id")
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--layout", action="store_true")
    parser.add_argument("--stylesheet", nargs=2, metavar=("SOURCE_URL", "LOCAL_FILE"), action="append", default=[])
    parser.add_argument("--classifications", type=Path)
    args = parser.parse_args()
    prior = json.loads(args.previous.read_text(encoding="utf-8")) if args.previous else None
    css = [(url, Path(file).read_bytes()) for url, file in args.stylesheet]
    proposals = json.loads(args.classifications.read_text(encoding="utf-8")) if args.classifications else []
    build_inputs(args.html, args.source, args.campaign_id, prior, args.out,
                 stylesheets=css, layout=args.layout, classifications=proposals)

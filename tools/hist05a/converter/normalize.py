from collections import Counter, defaultdict
from decimal import Decimal, InvalidOperation

from .common import digest, editorial, key, url
from .wordpress import media_reference, parse_content
from urllib.parse import urlsplit
import re


def normalize(source):
    raw = source["source"]
    origin = url(raw["siteOrigin"])
    if not origin or urlsplit(origin).path != "/":
        raise ValueError("Source origin must be an HTTPS origin")
    identity = {"system": "wordpress", "siteOrigin": origin, "entityType": "campaign",
                "sourceId": str(raw["sourceId"]), "locale": raw["locale"].replace("_", "-"),
                "canonicalUrl": url(raw.get("canonicalUrl")), "translationGroup": raw.get("translationGroup")}
    scope = (origin, identity["sourceId"], identity["locale"])
    evidence, paths, issues = [], {}, []

    def ev(path, kind="wordpress", summary=None, source_url=None, observed_at=None):
        eid = key("evidence", scope, path, kind)
        if eid not in paths:
            evidence.append({"id": eid, "sourceKind": kind, "locator": path,
                             "observedAt": observed_at, "valueSummary": editorial(summary, 2000) or None,
                             "sourceUrl": url(source_url)})
            paths[eid] = path
        return [eid]

    def issue(path, category, detail, evidence_ids, severity="warning"):
        iid = key("issue", scope, path, category, detail, sorted(evidence_ids))
        if not any(x["id"] == iid for x in issues):
            issues.append({"id": iid, "path": path, "category": category, "severity": severity,
                           "description": detail, "evidenceIds": evidence_ids})

    for item in source["evidence"]:
        eids = ev(item["path"], item.get("kind","wordpress"), item.get("summary"), item.get("sourceUrl"), item.get("observedAt"))
        if item.get("editorialOmission") is True:
            issue("/story","unsafe-omitted","Source fixture records a prior editorial omission.",eids)

    catalog = {}
    for item in source["media"]:
        ref = media_reference(item.get("sourceUrl"), item["type"], item.get("attachmentId"))
        if ref:
            if ref["sourceUrl"] in catalog:
                raise ValueError("Duplicate media catalog URL")
            catalog[ref["sourceUrl"]] = item
    media = {}

    def asset(ref, role, evidence_ids):
        if not ref:
            return None
        details = catalog.get(ref["sourceUrl"], {})
        attachment = details.get("attachmentId") or ref["attachmentId"]
        aid = key("asset", scope, role, attachment or ref["sourceUrl"])
        if aid in media and media[aid]["sourceUrl"] != ref["sourceUrl"]:
            issue("/media","conflict","Conflicting URLs for the same source attachment and role.",evidence_ids)
        if aid not in media:
            media[aid] = {"id": aid, "role": role, "type": ref["type"], "sourceUrl": ref["sourceUrl"],
                          "sourceAttachmentId": str(attachment) if attachment else None,
                          "aliases": [str(x) for x in details.get("aliases", [])],
                          **{k: details.get(k) for k in ("mime", "width", "height", "sha256")},
                          "availability": details.get("availability", "reference-only"),
                          "rights": details.get("rights", "unknown"), "provider": ref["provider"],
                          "evidenceIds": list(evidence_ids)}
        else:
            media[aid]["evidenceIds"] = list(dict.fromkeys(media[aid]["evidenceIds"] + evidence_ids))
        return aid

    ident = source["identity"]
    ie = ev(ident["path"])
    logo = asset(media_reference(ident.get("logoUrl"),"image",ident.get("logoAttachmentId")), "logo", ie)
    hero_raw = source["hero"]
    observed, configured = hero_raw.get("observed"), hero_raw.get("configured")
    he = ev(hero_raw["path"], "rendered-html" if observed else "wordpress")
    if configured and observed:
        he += ev(hero_raw.get("configuredPath","wp_postmeta.campaign_banner_type"))
    selected = observed or configured
    hero_ref = media_reference(selected.get("url"),selected["type"],selected.get("attachmentId")) if selected and selected["type"] in ("image","video") else None
    hid = asset(hero_ref, "hero", he)
    poster = asset(media_reference(hero_raw.get("posterUrl"),"image"), "poster", he)
    conflict = bool(configured and observed and configured["type"] != observed["type"])
    if conflict:
        issue("/hero","conflict","Observed HERO takes precedence over the recorded selector.",he)
    if not hid:
        issue("/hero","missing","No supported HERO media reference. Retain a text fallback.",he)
    if not logo:
        issue("/identity/logoAssetId","missing","No source logo reference.",ie)
    hero = {"state":"conflict" if conflict else ("observed" if observed and hid else ("candidate" if hid else "missing")),
            "type":hero_ref["type"] if hid else "text","assetId":hid,"posterAssetId":poster,"evidenceIds":he}
    if observed and observed.get("series") and hid and hero_ref["type"] == "image":
        series = [hid]
        for image in observed["series"]:
            ref = media_reference(image.get("url"), "image", image.get("attachmentId"))
            if ref:
                series.append(asset(ref, "hero", he))
        hero["seriesAssetIds"] = list(dict.fromkeys(series))

    summary_nodes, summary_omitted = parse_content(source["summaryHtml"])
    se = ev("wp_posts.post_excerpt")
    summary = []
    for node in summary_nodes:
        runs = node.get("runs",[])
        if runs and summary:
            summary[-1]["text"] = summary[-1]["text"].rstrip() + " "
        summary.extend(runs)
    if summary_omitted:
        issue("/summary","unsafe-omitted",", ".join(summary_omitted),se)
    if not summary:
        issue("/summary","missing","No safe source excerpt.",se)

    sections, blocks = [], []
    section_keys = set()
    for src in source["sections"]:
        sid = key("section", scope, src["key"])
        if sid in section_keys:
            raise ValueError("Duplicate source section key")
        section_keys.add(sid)
        se = ev(src["path"])
        nodes, omitted = parse_content(src.get("html",""))
        if omitted:
            issue("/story","unsafe-omitted",", ".join(omitted),se)
        seen = Counter()
        block_ids = []
        for node in nodes:
            semantic = digest(node)
            seen[semantic] += 1
            bid = key("block", sid, semantic, seen[semantic])
            be = ev(f"{src['path']}#node:{semantic[:24]}:{seen[semantic]}")
            if node["type"] in ("image","video"):
                node["assetId"] = asset(node.pop("media"), "story", be)
            blocks.append({"id":bid, **node, "evidenceIds":be})
            block_ids.append(bid)
        if block_ids:
            title = editorial(src.get("title"),250)
            if title:
                sections.append({"id":sid,"title":title,"role":src["role"],"blockIds":block_ids,"evidenceIds":se})
            else:
                sections.append({"id":sid,"title":"סיפור הקמפיין","role":src["role"],"blockIds":block_ids,"evidenceIds":se})
        else:
            issue("/story","missing","Empty or fully omitted source section.",se,"info")
    story = {"mode":"sections","blocks":blocks,"sections":sections} if sections else {"mode":"flat","blocks":[]}

    metrics = []
    metric_keys = {m["key"]: key("metric", scope, m["key"]) for m in source["metrics"]}
    if len(metric_keys) != len(source["metrics"]):
        raise ValueError("Duplicate source metric key")
    for m in source["metrics"]:
        me = ev(m["path"],m.get("sourceKind","wordpress"),observed_at=m.get("observedAt"))
        value = m.get("value")
        if value is not None:
            try:
                if not re.fullmatch(r"-?\d{1,30}(?:\.\d{1,10})?", str(value)):
                    raise ValueError
                amount = Decimal(str(value))
                value = format(amount,"f")
            except (ValueError,InvalidOperation):
                issue("/metrics","conflict","Invalid numeric representation. Value left missing.",me)
                value = None
        if value is None:
            issue("/metrics","missing","Source metric has no numeric value.",me,"info")
        metrics.append({"id":metric_keys[m["key"]],"kind":m["kind"],"unit":m["unit"],"scope":m["scope"],
                        "unitLabel":editorial(m.get("unitLabel"),100) or None,"currency":m.get("currency"),
                        "value":value,"state":m.get("state","observed"),"evidenceIds":me,
                        "inputMetricIds":[metric_keys[k] for k in m.get("inputs",[])]})
    metric_groups = defaultdict(list)
    for metric in metrics:
        if metric["value"] is not None:
            metric_groups[tuple(metric[k] for k in ("kind","scope","currency","unit"))].append(metric)
    for group in metric_groups.values():
        if len({Decimal(metric["value"]) for metric in group}) > 1:
            eids = list(dict.fromkeys(e for metric in group for e in metric["evidenceIds"]))
            issue("/metrics","conflict","Observations disagree for the same metric, unit and scope. No winner inferred.",eids)

    rewards, sponsors, relationships = [], [], []
    for s in source["sponsors"]:
        es = ev(s["path"])
        aid = asset(media_reference(s.get("imageUrl"),"image",s.get("attachmentId")), "sponsor", es)
        sponsors.append({"id":key("sponsor", scope, s["key"]),"name":editorial(s.get("name"),300) or None,
                         "logoAssetId":aid,"linkCandidate":url(s.get("link")),"evidenceIds":es})
    for r in source["rewards"]:
        revid = ev(r["path"])
        aid = asset(media_reference(r.get("imageUrl"),"image",r.get("attachmentId")), "reward", revid)
        if not aid:
            issue("/rewards","missing","No source image reference for this reward.",revid,"info")
        title = editorial(r.get("title"),300)
        if not title:
            issue("/rewards","missing","No safe editorial reward title. Source evidence retained.",revid)
            continue
        rewards.append({"id":key("reward", scope, r["key"]),"title":title,"description":editorial(r.get("description"),6000) or None,
                        "imageAssetId":aid,"price":r.get("price"),"capacity":r.get("capacity"),"recordedCount":r.get("recordedCount"),
                        "availabilityEvidence":r.get("availabilityEvidence","unknown"),"evidenceIds":revid})
    for child in source["relationships"]:
        ce = ev(child["path"])
        target = {**identity,"sourceId":str(child["sourceId"]),"canonicalUrl":None,"translationGroup":None}
        relationships.append({"id":key("relationship",scope,child["sourceId"]),"target":target,
                              "kind":"child","evidenceIds":ce})

    placed = {m["sourceUrl"] for m in media.values()}
    for source_url,item in catalog.items():
        if source_url not in placed:
            ce = ev(f"editorialExport.media#{digest(source_url)[:12]}")
            asset(media_reference(source_url,item["type"],item.get("attachmentId")), "other", ce)
            issue("/media","review","Inventory reference has no proven placement in the editorial source.",ce)

    for item in media.values():
        if item["availability"] != "present-in-approved-source":
            issue("/media","missing",f"{item['id']}: local asset not proven available.",item["evidenceIds"])
        if item["rights"] != "approved":
            issue("/media","review",f"{item['id']}: rights or embedding not approved.",item["evidenceIds"],"info")
    result = {"schemaVersion":"1.0","source":identity,
              "identity":{"title":editorial(ident["title"],300),"subtitle":editorial(ident.get("subtitle"),600) or None,
                          "organizerName":editorial(ident.get("organizerName"),300) or None,"logoAssetId":logo,"evidenceIds":ie},
              "hero":hero,"summary":summary,"story":story,"media":list(media.values()),"metrics":metrics,"rewards":rewards,
              "sponsors":sponsors,"relationships":relationships,"evidence":evidence,"issues":issues}
    result["provenance"] = {"adapterVersion":"wordpress-editorial-v1","snapshotFingerprint":digest(result),
                            "capturedAt":raw.get("capturedAt")}
    return result

"""Compare newly extracted R5 source inventory against authorized private projections."""
from collections import Counter
import sys
import json
from pathlib import Path
import unicodedata

here = Path(__file__).resolve().parent
local = here/"local"
out = local/"template-r2-review"
read = lambda p: json.loads(p.read_text(encoding="utf8"))
source = read(local/"default-template-r2/r5-source.json")
r6 = "--r6" in sys.argv
api = read(out/("r6-api-evidence.json" if r6 else "r5-api-evidence.json"))
r6_sources = read(local/"r6-source/sources.json") if r6 else {}
r6_donor_rows = read(here/"r6-donor-preview-approvals.json")["rows"] if r6 else {}
approved = read(here/"approved-preview-revisions.json")
catalog = {r["id"]:r for r in read(here/"catalog.json")["campaigns"] + read(local/"reviewed-source.json")}
name = lambda value: " ".join(unicodedata.normalize("NFC", value or "").split())
key = lambda r: (name(r.get("name")), float(r["amount"]) if r.get("amount") is not None else None)
reports = []
for id,entry in source.items():
    dto = api.get(id,{})
    sections = dto.get("story",{}).get("sections",[])
    source_rewards = entry["rewards"]
    actual = dto.get("rewards",[])
    unused = Counter(map(key,source_rewards))-Counter(map(key,actual))
    source_tabs = [tab["title"] for tab in entry["tabs"]]
    excluded = [title for title in source_tabs if name(title) not in map(name,sections)]
    donor_count = entry["donorsSource"]
    approved_donors = dto.get("donors",0)
    donor_approval = r6_donor_rows.get(id)
    eligible_donors = (len(donor_approval["ordinals"]) if "ordinals" in donor_approval else donor_approval["count"]) if donor_approval else approved_donors
    approved_media = [reward for reward in source_rewards if reward.get("image")]
    match_media = [reward for reward in approved_media if
        any(key(actual_reward)==key(reward) and actual_reward.get("image") for actual_reward in actual)]
    metrics = {m["key"]:m for m in dto.get("metrics",{}).get("values",[])}
    status = {
        "rewards": "source-unavailable" if not dto.get("private") else "conversion-gap" if unused else
            "ok" if source_rewards else "missing-in-source" if entry.get("capture") and not actual and not entry["sharedForm"] else "source-unavailable",
        "rewardImages": "conversion-gap" if len(match_media) < len(approved_media) else
            "awaiting-approval" if len(approved_media) < len(entry.get("rewardImageSources",{})) else
            "ok" if match_media else "source-unavailable" if not entry.get("capture") else "missing-in-source",
        "donors": "conversion-gap" if donor_approval and approved_donors < eligible_donors else
            "privacy-withheld" if donor_approval and eligible_donors < donor_approval["count"] else
            "awaiting-approval" if (entry.get("donorsExtracted") or 0) > approved_donors else
            "source-unavailable" if donor_count and not entry.get("donorsExtracted") else
            "ok" if approved_donors and donor_count is not None else "source-unavailable" if donor_count is None else "missing-in-source",
        "tabs": "conversion-gap" if excluded and approved.get(id,{}).get("state") != "promoted" else "ok" if source_tabs else "source-unavailable",
        "metrics": "ok" if metrics else "missing-in-source" if not any(catalog[id].get(k) for k in ("raised","target","supporters")) else "awaiting-approval",
    }
    checks = {}
    if r6:
        evidence = r6_sources.get(id,{})
        def check(field, source_count, extracted, studio, eligible, projected, missing=(), locations=()):
            state = status[field]
            reason = {
              "ok":None, "conversion-gap":"mapping-gap", "awaiting-approval":"approval-pending",
              "privacy-withheld":"contact-like-data",
              "source-unavailable":"source-evidence-unavailable", "missing-in-source":"verified-absent",
            }[state]
            checks[field] = {"sourceEvidence":{**evidence,"locations":list(locations)},"sourceCount":source_count,
                "extractedCount":extracted,"studioCount":studio,"eligibleCount":eligible,"projectionCount":projected,
                "missingIds":list(missing),"reason":reason,"fix":"shared-source-to-private-projection" if state=="ok" else None,
                "status":state}
        check("rewards",len(source_rewards) if entry.get("capture") or source_rewards else None,len(source_rewards),None,
              len(actual),len(actual),(name for name,amount in unused),[entry.get("rewardEvidence")])
        check("donors",donor_count,entry.get("donorsExtracted"),None,eligible_donors,approved_donors,
              locations=[entry.get("donorEvidence")])
        check("tabs",len(source_tabs) if source_tabs else None,len(source_tabs),len(sections),len(sections),len(sections),
              excluded,[tab.get("source") for tab in entry["tabs"]])
        checks["tabs"].update(sourceOrder=source_tabs,studioOrder=sections,projectionOrder=sections)
        catalog_metrics={k:catalog[id].get(k) for k in ("raised","target","supporters")}
        check("metrics",sum(bool(v) for v in catalog_metrics.values()),len(metrics),None,len(metrics),len(metrics),locations=["WordPress catalog"])
        checks["metrics"].update(sourceValues=catalog_metrics,projectedValues=metrics,
            approvalSources=(dto.get("metrics") or {}).get("sources",{}),htmlObservations=entry.get("sourceMetricObservations"))
        checks["metrics"]["sourceCount"] = sum(bool(v) for v in catalog_metrics.values()) or None
        media_sources = [asset for asset in catalog[id].get("mediaCandidates",[]) if asset.get("safe_reference")]
        approval_count = len(dto.get("bindingHandles",[]))
        media_count = dto.get("media")
        status["media"] = ("source-unavailable" if not dto.get("private") or not media_sources else
                          "awaiting-approval" if len(media_sources)>approval_count else "ok")
        check("media",len(media_sources) if media_sources else None,len(media_sources),None,approval_count,media_count,
              locations=["WordPress media inventory","Archive V2 approved bindings and private assets"])
        checks["media"].update(sourceRoles=[asset.get("role") for asset in media_sources],
            hero=dto.get("hero"),embedCount=len(dto.get("embeds",{})))
    reports.append({"id":id,"checks":checks,"source":catalog[id]["originalUrl"],"preview":f"http://localhost:4200/archive-preview/local-{id}-batch/v2",
        "wordpress":entry["wordpressAvailable"],"capture":entry.get("capture"),"status":status,"sourceTabs":entry["tabs"],
        "apiTabs":sections,"missingTabs":excluded,"unavailableTabs":dto.get("story",{}).get("unavailableSections",[]),
        "rewards":{"source":source_rewards,"api":actual,"unmatched":[{"name":k[0],"amount":k[1],"count":v} for k,v in unused.items()],
                   "evidence":entry["rewardEvidence"],"sourceImageCount":len(entry.get("rewardImageSources",{})),"approvedSourceImages":len(approved_media),"matchedApprovedImages":len(match_media)},
        "donors":{"sourceCount":donor_count,"extractedCount":entry.get("donorsExtracted"),"displayedCount":approved_donors,"evidence":entry["donorEvidence"]},
        "metrics":{"catalog":{k:catalog[id].get(k) for k in ("raised","target","supporters")},
                   "privateProjection":dto.get("metrics"),"approvedMetrics":dto.get("approvedMetrics")}})
summary = {"campaigns":len(reports),"wordpress":sum(row["wordpress"] for row in reports),"html":sum(bool(row["capture"]) for row in reports),
 "api":sum(bool(value.get("private")) for value in api.values()),
 "sourceRewards":sum(bool(x["rewards"]["source"]) for x in reports),"projectedRewards":sum(bool(x["rewards"]["api"]) for x in reports),
 "sourceDonors":sum(bool(x["donors"]["sourceCount"]) for x in reports),"projectedDonors":sum(bool(x["donors"]["displayedCount"]) for x in reports),
 "sourceTabs":sum(bool(x["sourceTabs"]) for x in reports),"projectedTabs":sum(bool(x["apiTabs"]) for x in reports),
 "projectedMetrics":sum(bool((x["metrics"]["privateProjection"] or {}).get("values")) for x in reports),
 "statuses":dict(Counter(check for row in reports for check in row["status"].values()))}
(out/("r6-review.json" if r6 else "r5-review.json")).write_text(json.dumps({"summary":summary,"campaigns":reports},ensure_ascii=False,indent=2),encoding="utf8")
print(json.dumps(summary))

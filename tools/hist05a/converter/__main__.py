import argparse
from collections import Counter
import json
from pathlib import Path
import sys

from jsonschema import ValidationError

from .normalize import normalize
from .design_engine import campaign_profile, load_capabilities, preferred_design, resolve_design
from .projection import project, project_design
from .templates import select_template
from .validate import validate
from .wordpress import extract


def convert(payload, *, design_engine=False, capabilities=None, asset_bindings=None):
    campaign = normalize(extract(payload))
    validate(campaign)
    extra = {}
    if design_engine:
        profile = campaign_profile(campaign)
        preferred = preferred_design(profile)
        resolution = resolve_design(profile, preferred, capabilities or load_capabilities(),
                                    asset_bindings=asset_bindings)
        template = {"recommended": preferred["template"], "candidateTemplate": resolution["effectiveTemplate"],
                    "reason": preferred["templateRule"]}
        document, annex, coverage = project_design(campaign, preferred, resolution)
        extra = {"campaign-profile": profile, "preferred-design": preferred, "resolution-plan": resolution,
                 "design-decisions": {
                     "preferredTemplate": preferred["template"], "effectiveTemplate": resolution["effectiveTemplate"],
                     "decisions": resolution["decisions"], "mediaDecisions": resolution["mediaDecisions"]}}
    else:
        template = select_template(campaign)
        document, annex, coverage = project(campaign,template)
    counts = Counter(r["status"] for r in coverage)
    return {
        **extra,
        "normalized-campaign":campaign,
        "template-recommendation":template,
        "candidate-campaign-document":document,
        "historical-annex":annex,
        "gaps-and-media":{
            "issues":campaign["issues"],
            "unavailableOrUnapproved":[x for x in campaign["media"] if
                 x["availability"]!="present-in-approved-source" or x["rights"]!="approved"],
        },
        "source-evidence":{"source":campaign["source"],"entries":campaign["evidence"]},
        "dry-run":{"scope":"offline-no-system-writes","source":campaign["source"],
                   "snapshotFingerprint":campaign["provenance"]["snapshotFingerprint"],
                   "recordCounts":{k:counts[k] for k in ("mapped","fallback","blocked","omitted")},
                   "records":coverage},
    }


def main():
    parser=argparse.ArgumentParser(description="HIST-05A offline editorial conversion with optional HIST-06B design engine")
    parser.add_argument("input",type=Path, help="Local WordPress editorial fixture/export")
    parser.add_argument("--out",required=True,type=Path,help="New local output directory")
    parser.add_argument("--design-engine",action="store_true",help="Enable the versioned HIST-06B contracts and projection")
    parser.add_argument("--capabilities",type=Path,help="Local versioned capability matrix for HIST-06B")
    parser.add_argument("--asset-bindings",type=Path,help="Local reviewed asset availability assertions for HIST-06B")
    args=parser.parse_args()
    try:
        if args.input.stat().st_size > 10_000_000:
            raise ValueError("Editorial input exceeds size limit")
        payload=json.loads(args.input.read_text(encoding="utf-8-sig"))
        if (args.capabilities or args.asset_bindings) and not args.design_engine:
            raise ValueError("Design inputs require --design-engine")
        bindings = None
        if args.asset_bindings:
            if args.asset_bindings.stat().st_size > 1_000_000:
                raise ValueError("Asset binding input exceeds size limit")
            bindings = json.loads(args.asset_bindings.read_text(encoding="utf-8"))
        outputs=convert(payload,design_engine=args.design_engine,
                        capabilities=load_capabilities(args.capabilities) if args.capabilities else None,
                        asset_bindings=bindings)
        encoded={k:json.dumps(v,ensure_ascii=False,sort_keys=True,indent=2,allow_nan=False)+"\n" for k,v in outputs.items()}
        args.out.mkdir(parents=True,exist_ok=False)
        for name,value in encoded.items():
            (args.out/f"{name}.json").write_text(value,encoding="utf-8")
    except (ValueError,TypeError,KeyError,OSError,ValidationError,RecursionError) as error:
        kind = type(error).__name__
        where = "/".join(map(str,error.absolute_path)) if isinstance(error,ValidationError) else ""
        print(f"Conversion failed: {kind} {where}".rstrip(),file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

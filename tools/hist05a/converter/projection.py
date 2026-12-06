from html import escape


def rich_runs(runs):
    tags = {"bold":"strong","italic":"em","underline":"u"}
    pieces = []
    for item in runs:
        value = escape(item["text"])
        for mark in reversed(item["marks"]):
            tag = tags[mark]
            value = f"<{tag}>{value}</{tag}>"
        # Candidate links are retained in the annex pending review.
        pieces.append(value)
    return "".join(pieces)


def project(campaign, template):
    identity, hero, story = (campaign[x] for x in ("identity","hero","story"))
    evidence = {e["id"]: e for e in campaign["evidence"]}
    coverage = []

    def report(component, eids, target, state, reason):
        coverage.append({"component":component,"sourcePaths":[evidence[i]["locator"] for i in eids],
                         "evidenceIds":eids,"targetPath":target,"status":state,"reason":reason})

    def preserve(collection, item, reason, state="blocked"):
        report(item["id"],item["evidenceIds"],f"HistoricalAnnex.{collection}[{item['id']}]",state,reason)

    blocks = []
    report("identity",identity["evidenceIds"],"CampaignDocument.content.hero.title","mapped","Editorial title and subtitle. Organizer attribution is retained in the annex.")
    if campaign["summary"]:
        eids = [e["id"] for e in evidence.values() if e["locator"] == "wp_posts.post_excerpt"]
        report("summary",eids,"CampaignDocument.content.title.description","mapped","Separate intro in ordinary flow.")
    elif missing_summary := next((x for x in campaign["issues"] if x["path"]=="/summary"),None):
        report("summary",missing_summary["evidenceIds"],"CampaignDocument.content.title.description","omitted","No safe excerpt.")
    report("theme",identity["evidenceIds"],"CampaignDocument.theme","fallback","Existing neutral Studio defaults. No inferred branding.")
    report("hero",hero["evidenceIds"],"CampaignDocument.content.hero","fallback","Text-only HERO in offline candidate. Media remains in the annex pending trusted resolution.")
    for b in story["blocks"]:
        t = b["type"]
        if t in ("image","video","gallery"):
            if t == "gallery":
                block = {"id":b["id"],"type":"gallery",
                         "images":["hamonymmedia:"+aid for aid in b["assetIds"]]}
            else:
                block = {"id":b["id"],"type":t,"value":"hamonymmedia:"+b["assetId"]}
                if t == "image":
                    block["imageFit"] = "contain"
            blocks.append(block)
            report(b["id"],b["evidenceIds"],f"CampaignDocument.content.story.blocks[{len(blocks)-1}]",
                   "blocked","Ordered local media handle. Resolution must be approved before rendering.")
            continue
        if t == "list":
            tag = "ol" if b["ordered"] else "ul"
            value = "<"+tag+">"+"".join("<li>"+rich_runs(item)+"</li>" for item in b["items"])+"</"+tag+">"
        else:
            tag = f"h{b['level']}" if t=="heading" else "p"
            value = f"<{tag}>{rich_runs(b['runs'])}</{tag}>"
        blocks.append({"id":b["id"],"type":"text","value":value})
        report(b["id"],b["evidenceIds"],f"CampaignDocument.content.story.blocks[{len(blocks)-1}]","mapped","Safe markup generated from editorial AST.")
        all_runs = b.get("runs") or [run for item in b.get("items",[]) for run in item]
        if any(run["linkCandidate"] for run in all_runs):
            preserve("story.blocks",b,"Editorial link withheld from projection until reviewed.")
    for section in story.get("sections",[]):
        preserve("story.sections",section,"Flattened into the Story module; stable section and block references await STUDIO-01.","fallback")
    for collection, reason in {
      "metrics":"Historical evidence only. No funded value projected without approval.",
      "media":"Resource reference retained. No network, Storage or public resolution in offline profile.",
      "rewards":"Editorial offer data. STUDIO-05 and approval required; no live rewards.",
      "sponsors":"Historical association and image evidence pending review.",
      "relationships":"Source relation only. No ambassador inference or aggregation.",
    }.items():
        for item in campaign[collection]:
            preserve(collection,item,reason)
    for item in campaign["issues"]:
        preserve("issues",item,item["description"],"omitted" if item["category"]=="unsafe-omitted" else "blocked")

    visible = dict.fromkeys(("header","hero","title","stats","campaignInfo","nav","story","sponsors","share",
                             "donate","donors","updates","rewards","comments","ambassadors","races","footer"),False)
    visible.update(header=True,hero=True,title=bool(campaign["summary"]),story=bool(blocks))
    document = {
      "version":1,"template":template["candidateTemplate"],
      "theme":{"primary":"#246f65","secondary":"#e7b46e","surface":"#f8f5ef","ink":"#203a36","font":"Heebo"},
      "visible":visible,
      "content":{
        "hero":{"title":identity["title"],"subtitle":identity["subtitle"] or identity["organizerName"] or "",
                "mediaType":"image","image":"","orgLogo":"","showText":True,"showTextMobile":True,"showOrgLogo":False,
                "tag":"הקמפיין הסתיים"},
        "title":{"title":"","description":"".join(x["text"] for x in campaign["summary"])},
        "story":{"heading":"","blocks":blocks},
      },
    }
    annex = {k:campaign[k] for k in ("source","identity","hero","summary","story","metrics","media","rewards","sponsors","relationships","issues")}
    annex["intent"] = "offline-design-only"
    annex["mediaBindings"] = {
        "hamonymmedia:"+x["id"]: {"assetId":x["id"],"state":"unresolved"}
        for x in campaign["media"] if x["role"]=="story"
    }
    annex["dependencies"] = [x for condition,x in [
        (story.get("sections"),"STUDIO-01"),
        (hero["assetId"] and any(m["id"]==hero["assetId"] and (m["provider"] or {}).get("kind")=="vimeo" for m in campaign["media"]),"STUDIO-04"),
        (campaign["rewards"],"STUDIO-05"),
        (any(x["unit"] in ("buyers","subscriptions") for x in campaign["metrics"]),"STUDIO-06"),
        (campaign["relationships"],"STUDIO-07"),
    ] if condition] + template["conditionalDependencies"]
    return document, annex, coverage


def project_design(campaign, preferred, resolution):
    """Project the resolved design while preserving the source annex and stable IDs."""
    template = {"candidateTemplate": resolution["effectiveTemplate"], "conditionalDependencies": []}
    document, annex, coverage = project(campaign, template)
    decisions = {row["decisionId"]: row for row in resolution["decisions"]}
    layout_dependencies = {"split-intro": "STUDIO-02", "independent-sidebar": "STUDIO-03"}
    for row in decisions.values():
        if row["requirement"] in layout_dependencies and any(gap["class"] == "D" for gap in row["gaps"]):
            dependency = layout_dependencies[row["requirement"]]
            if dependency not in annex["dependencies"]:
                annex["dependencies"].append(dependency)
    evidence = {row["id"]: row["locator"] for row in campaign["evidence"]}
    media = {row["blockId"]: row for row in resolution["mediaDecisions"]}
    for row in coverage:
        if row["component"] in media and row["targetPath"].startswith("CampaignDocument."):
            decision = media[row["component"]]
            row["status"] = decision["status"]
            row["reason"] = ("Approved local binding; original block position retained."
                             if row["status"] == "mapped" else "Unresolved block retained in the historical annex.")
            row["targetPath"] = f"HistoricalAnnex.story.blocks[{row['component']}]"
            if row["status"] == "mapped":
                row["targetPath"] = f"CampaignDocument.content.story.blocks[id={row['component']}]"
    coverage = [row for row in coverage if row["component"] not in ("hero", "summary", "theme")]
    for row in resolution["decisions"]:
        coverage.append({"component": row["decisionId"],
                         "sourcePaths": [evidence[ref] for ref in row["evidenceIds"]],
                         "evidenceIds": row["evidenceIds"], "targetPath": f"ResolutionPlan.{row['decisionId']}",
                         "status": row["status"], "reason": ", ".join(gap["reason"] for gap in row["gaps"])
                         or row["rationale"]})

    def bind(asset_id):
        handle = "hamonymmedia:" + asset_id
        annex["mediaBindings"][handle] = {"assetId": asset_id, "state": "approved-local"}
        return handle

    hero = document["content"]["hero"]
    rendered_hero = decisions["hero:desktop"]["effective"]
    hero.update(textAnchor="middle-center", mobileTextAnchor="bottom-center", subtitleWrap="auto")
    if rendered_hero and rendered_hero["type"] == "slider":
        hero["image"], *hero["slides"] = [bind(asset_id) for asset_id in preferred["heroSeries"]]
    elif rendered_hero and rendered_hero["type"] == "image":
        hero["image"] = bind(rendered_hero["assetId"])
    elif rendered_hero and rendered_hero["type"] == "video":
        hero.update(mediaType="video", video=bind(rendered_hero["assetId"]))
    if all(decisions[f"logo:{device}"]["status"] == "mapped" for device in ("desktop", "mobile")):
        hero.update(orgLogo=bind(campaign["identity"]["logoAssetId"]), showOrgLogo=True,
                    logoWidth=160, logoWidthMobile=100, logoResponsive=True)
    document["theme"] = preferred["palette"].copy()
    document["visible"]["hero"] = bool(rendered_hero)
    document["visible"]["title"] = any(decisions[f"summary:{device}"]["effective"] for device in ("desktop", "mobile"))
    story = document["content"]["story"]
    story["blocks"] = [block for block in story["blocks"]
                       if block["id"] not in media or media[block["id"]]["status"] == "mapped"]
    for row in media.values():
        if row["status"] == "mapped":
            for asset_id in row["assetIds"]:
                bind(asset_id)
    by_start = {}
    present = {block["id"] for block in story["blocks"]}
    for section in campaign["story"].get("sections", []):
        first = next((bid for bid in section["blockIds"] if bid in present), None)
        if first and section["title"]:
            by_start[first] = {"id": section["id"], "type": "text", "value": "<h2>"+escape(section["title"])+"</h2>"}
    story["blocks"] = [item for block in story["blocks"] for item in (
        [by_start[block["id"]], block] if block["id"] in by_start else [block])]
    document["visible"]["story"] = bool(story["blocks"]) and any(
        decisions[f"story:{device}"]["effective"] for device in ("desktop", "mobile"))
    document["deviceVisibility"] = {}
    for part, component in (("hero", "hero"), ("title", "summary"), ("story", "story")):
        active = [device for device in ("desktop", "mobile") if document["visible"][part]
                  and decisions[f"{component}:{device}"]["effective"]]
        document["deviceVisibility"][part] = "both" if len(active)==2 else active[0] if active else "none"
    document["sectionOrder"] = {
        device: [part for part in ("header", "hero", "title", "story") if document["visible"][part]
                 and document["deviceVisibility"].get(part, "both") in ("both", device)]
        for device in ("desktop", "mobile")}
    return document, annex, coverage

"""Re-extract available source tabs, rewards and donor counts without rewriting Archive V2 drafts."""
from collections import Counter
import json
import runpy
import re
import sys
import tempfile
from pathlib import Path
from urllib.parse import urljoin
from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
LOCAL = HERE / "local"
read = lambda p: json.loads(p.read_text(encoding="utf8"))
converter = runpy.run_path(str(HERE/"convert-batch.py"))
catalog = read(HERE/"catalog.json")["campaigns"] + read(LOCAL/"reviewed-source.json")
posts, meta, _, forms = converter["load_source"](Path(sys.argv[1]), {row["id"] for row in catalog})
form_uses = Counter(values.get("campaign_form") for values in meta.values())
verified = read(LOCAL/"recovery/remote-verified-bindings.json")
assets = {row["sourceId"]:row["assets"] for group in read(LOCAL/"recovery/remote-preflight.json")["batches"] for row in group["drafts"]}
known_tabs = read(LOCAL/"default-template-r2/source-tabs-r4.json")
r6 = LOCAL/"r6-source"
illustrations = read(r6/"screenshot-tabs.json") if (r6/"screenshot-tabs.json").is_file() else {}
result = {}
donor_candidates = {}
for row in catalog:
    source_id = row["id"]
    draft = read(LOCAL/"reconverted/drafts"/(source_id+".json"))
    basis = draft["document"]
    fields = meta[source_id]
    form = fields.get("campaign_form")
    rewards = converter["reward_fields"](forms.get(form,[]), form, fields.get("campaign_currency")) if form and form_uses[form] == 1 else []
    sql_rewards = [
        {"id":converter["stable_key"]("reward",source_id,record["key"]),
         "name":converter["editorial"](record["title"],300),"description":record["description"],
         **({"amount":float(record["price"]["amount"])} if record["price"] and record["price"]["currency"]=="ILS" else {})}
        for record in rewards
    ]
    entry = {"wordpressAvailable": source_id in posts,"form":form if rewards else None,
             "sharedForm":bool(form and form_uses[form]>1),"rewards":sql_rewards,"rewardEvidence":"Unique WordPress inventory form" if rewards else None,
             "tabs":known_tabs.get(source_id,[]),"capturedSections":[],"donorsSource":None,"donorEvidence":None}
    capture = next((p for p in (
        LOCAL/"recovery"/(source_id+"-view-source.html"),
        LOCAL/"sample/captures"/(source_id+".html"),
        Path(tempfile.gettempdir())/"hist-semantic-layout"/(source_id+".html"), r6/(source_id+".html"),
        *sorted((LOCAL/"hadar-handoff/source").glob("*_"+source_id+"_VIEW_SOURCE.txt")),
    ) if p.is_file()),None)
    if capture:
        raw = capture.read_bytes()
        dom = BeautifulSoup(raw,"html.parser",from_encoding="utf8")
        entry["capture"] = capture.name
        # The complete donor list is not inferred from the supporter total.
        donor_cards = [card for card in dom.select("#last-top-contributors .col-sm-2")
                       if card.get_text(" ",strip=True) and not re.fullmatch(r"[xX\u00d7]\s*\d+", card.get_text(" ",strip=True))]
        entry["donorsSource"] = len(donor_cards)
        entry["donorEvidence"] = capture.name+" #last-top-contributors"
        for ordinal, card in enumerate(donor_cards):
            observed = re.fullmatch(r"(.+?)\s*([\u20aa\u20ac$])\s*([\d,]+(?:\.\d{1,2})?)", card.get_text(" ",strip=True))
            if observed:
                declared = fields.get("campaign_currency")
                currency = {"\u20aa":"ILS","\u20ac":"EUR"}.get(observed[2])
                if observed[2] == "$" and declared in {"USD","CAD","AUD","NZD"}:
                    currency = declared
                donor_candidates.setdefault(source_id,[]).append({"source":entry["donorEvidence"],"ordinal":ordinal,
                    "displayName":observed[1],"amount":observed[3].replace(",",""),"currency":currency,"approval":"review-required"})
        entry["donorsExtracted"] = len(donor_candidates.get(source_id,[]))
        handles = set(verified.get(source_id,{}).get("handles",[]))
        approved = {converter["media_key"](record["source"]):record["remoteHandle"]
                    for record in assets.get(source_id,[]) if record.get("remoteHandle") in handles}
        try:
            extracted = converter["source_layout"](raw,row["originalUrl"],basis,approved,responsive_media=True,strip_share=True)
        except (ValueError,KeyError,AttributeError) as error:
            entry["captureError"] = str(error)
        else:
            entry["sourceMetricObservations"] = extracted["evidence"]["observations"]
            if extracted["rewards"]:
                entry["rewards"] = extracted["rewards"]
                entry["rewardEvidence"] = capture.name+" #card-inventory-list"
                entry["rewardImageSources"] = {record["id"]:record["imageSource"] for record in extracted["evidence"]["rewards"] if record.get("imageSource")}
            nav = [tab for tab in extracted["evidence"]["tabs"] if not tab["hidden"] and tab["name"]]
            if nav:
                entry["tabs"] = [{"key":converter["stable_key"]("tab",source_id,tab["id"]),"title":tab["name"],
                                  "source":capture.name+" #"+tab["id"],"main":tab["id"]=="pills-content"} for tab in nav]
                group = extracted["document"]["content"]["story"]["blocks"][0]
                titles = {tab["name"] for tab in nav if tab["id"]!="pills-content"}
                entry["capturedSections"] = [section for section in group.get("sections",[]) if section["title"] in titles]
    illustration = illustrations.get(source_id)
    if illustration and illustration["url"] == row["originalUrl"] and not any(tab.get("main") for tab in entry["tabs"]):
        entry["tabs"] = [{**tab,"source":illustration["source"],"sourceSha256":illustration["sha256"]}
                         for tab in illustration["tabs"]]
    result[source_id] = entry
converter["atomic_json"](LOCAL/"default-template-r2/r5-source.json",result)
converter["atomic_json"](LOCAL/"default-template-r2/r5-donor-approval-private.json",donor_candidates)
print("Source campaigns",len(result),"rewards",sum(bool(x["rewards"]) for x in result.values()),
      "tabs",sum(bool(x["tabs"]) for x in result.values()),"donors",sum(bool(x["donorsSource"]) for x in result.values()))

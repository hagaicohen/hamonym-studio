"""Capture missing public campaign HTML by stable source identity. Never fetch assets or execute markup."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
import json, runpy, tempfile
from pathlib import Path
from urllib.parse import parse_qs,urlsplit
from bs4 import BeautifulSoup

here=Path(__file__).resolve().parent
local=here/"local"
out=local/"r6-source"
out.mkdir(exist_ok=True)
tools=runpy.run_path(str(here/"source-recovery.py"))
read=tools["read"]
catalog=read(here/"catalog.json")["campaigns"]+read(local/"reviewed-source.json")
def capture(row):
    id=row["id"]; original=row["originalUrl"]
    observed=datetime.now(timezone.utc).isoformat()
    archived=next((p for p in (local/"recovery"/(id+"-view-source.html"),local/"sample/captures"/(id+".html"),
      Path(tempfile.gettempdir())/"hist-semantic-layout"/(id+".html"),*sorted((local/"hadar-handoff/source").glob("*_"+id+"_VIEW_SOURCE.txt"))) if p.is_file()),None)
    if archived:
        return id, {"status":"existing-capture","url":original,"capture":archived.name}
    url=tools["safe_url"](original,original,tools["WP"])
    if not url: return id,{"status":"invalid-url","url":original,"checkedAt":observed}
    info,raw=tools["fetch"](url,hosts=tools["WP"],limit=2_500_000)
    status=info.get("status")
    evidence={"status":status,"url":original,"checkedAt":observed}
    if status!=200 or info.get("mime") not in ("text/html","application/xhtml+xml"): return id,evidence
    dom=BeautifulSoup(raw,"html.parser",from_encoding="utf8")
    link=dom.select_one('link[rel="canonical"]')
    canonical=tools["safe_url"](link.get("href"),url,tools["WP"]) if link and link.get("href") else None
    short=dom.select_one('link[rel="shortlink"]')
    wp_id=bool(dom.body and "postid-"+id in dom.body.get("class",[])) or bool(short and parse_qs(urlsplit(short.get("href","")).query).get("p")==[id])
    matched=wp_id or bool(canonical and tools["key"](canonical)[1].rstrip("/")==tools["key"](url)[1].rstrip("/"))
    if not matched: return id,{**evidence,"status":"identity-not-confirmed"}
    file=out/(id+".html")
    if not file.exists(): file.write_bytes(raw)
    return id,{**evidence,"status":"matched-source","canonical":canonical or info.get("url"),"capture":file.name}

with ThreadPoolExecutor(max_workers=8) as pool: report=dict(pool.map(capture,catalog))
tools["write"](out/"sources.json",report)
print("R6 capture attempts",len(report),"verified new",sum(r["status"]=="matched-source" for r in report.values()),"retained",sum(r["status"]=="existing-capture" for r in report.values()))

"""Build an offline R9 review sheet. References original files without copying media."""

import csv
import hashlib
import json
import os
import re
from pathlib import Path
from PIL import Image, ImageOps
from urllib.parse import quote, urlsplit


ROOT = Path(__file__).resolve().parents[2]
LOCAL = ROOT / "tools/hist11a/local"
PACKAGE = LOCAL / "r9-acceptance"
OUTPUT = LOCAL / "r12-2-media-review.html"
THUMBNAILS = LOCAL / "r12-2-review-thumbnails"
BASE = "http://localhost:4200"
IMAGE_HOSTS = {"hamonym.com", "i.ytimg.com"}


def load(file, fallback=None):
    return json.loads(file.read_text(encoding="utf-8-sig")) if file.is_file() else fallback


def read_csv(file):
    with file.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def file_ref(file, expected):
    file = file.resolve()
    if not file.is_relative_to(LOCAL) or not file.is_file() or not expected or digest(file) != expected:
        return None
    return quote(Path(os.path.relpath(file, OUTPUT.parent)).as_posix(), safe="/")


def evidence_files():
    roots = (LOCAL / "recovery/assets", LOCAL / "reconverted/recovery/assets",
             LOCAL / "reconverted/capture-stage/recovery/assets")
    return {file.stem: file for root in roots for file in root.glob("*")
            if file.is_file() and re.fullmatch(r"[a-f0-9]{64}", file.stem)}


def thumbnail(original, expected):
    if not original or not file_ref(original, expected):
        return None
    THUMBNAILS.mkdir(exist_ok=True)
    target = THUMBNAILS / (expected + ".webp")
    try:
        with Image.open(original) as source:
            image = ImageOps.exif_transpose(source)
            image.thumbnail((320, 200))
            image.save(target, "WEBP", quality=82)
        return file_ref(target, digest(target))
    except (OSError, ValueError):
        return None


def safe_url(value, hosts=None):
    try:
        url = urlsplit(value or "")
        if (url.scheme == "https" and url.hostname and not url.username and not url.password
                and not url.port and (hosts is None or url.hostname in hosts)):
            return value
    except ValueError:
        pass
    return None


def player_url(value):
    url = safe_url(value, {"www.youtube.com", "player.vimeo.com"})
    if not url:
        return None
    parts = urlsplit(url)
    if parts.hostname == "www.youtube.com" and re.fullmatch(r"/embed/[a-zA-Z0-9_-]{11}", parts.path):
        return "https://www.youtube.com" + parts.path
    if parts.hostname == "player.vimeo.com" and re.fullmatch(r"/video/[0-9]{1,20}", parts.path):
        if not parts.query or re.fullmatch(r"h=[a-zA-Z0-9]{6,64}", parts.query):
            return "https://player.vimeo.com" + parts.path + ("?" + parts.query if parts.query else "")
    return None


def package_item(folder, manifest, handle, sources):
    asset = manifest.get("media", {}).get(handle, {})
    filename = asset.get("file", "")
    if not re.fullmatch(r"[a-f0-9]{64}[.](?:webp|avif|mp4|webm)", filename):
        return None
    ref = file_ref(folder / filename, asset.get("sha256"))
    if not ref:
        return None
    return {"local": ref, "kind": "video" if filename.endswith((".mp4", ".webm")) else "image",
            "source": safe_url(sources.get(handle)) or safe_url(asset.get("sourceUrl")),
            "archivePath": asset.get("sourceUrl") if str(asset.get("sourceUrl")).startswith("/api/platform/archive/") else None,
            "handle": handle, "approved": True}


def pending_item(row, assets, originals, wordpress):
    handle = row["asset_handle"]
    asset = assets.get(handle, {})
    evidence = asset.get("localEvidence") or {}
    raw_path = evidence.get("file")
    expected = row["original_sha256"] or evidence.get("sha256")
    declared = ROOT / raw_path.replace(chr(92), "/") if raw_path else None
    local = thumbnail(declared, expected) or thumbnail(originals.get(expected), expected)
    source = safe_url(row["source"] or asset.get("sourceUrl"))
    role = row["role"]
    return {
        "key": f'{row["campaign_id"]}:{role}:{handle or "unassigned"}',
        "role": role,
        "handle": handle,
        "source": source,
        "local": local,
        "remoteImage": safe_url(source, IMAGE_HOSTS) if role in {"poster", "story", "logo", "cover"} else None,
        "rights": row["rights"] or asset.get("rights") or "",
        "blocker": row["blocker"],
        "wordpress": wordpress.get(handle),
    }


def collect():
    catalog = load(ROOT / "tools/hist11a/catalog.json")["campaigns"] + load(LOCAL / "reviewed-source.json", [])
    records = {str(row["id"]): row for row in catalog}
    draft = load(LOCAL / "portal-home-draft.json")
    manifest = load(PACKAGE / "package-manifest.json")["campaigns"]
    blockers = read_csv(PACKAGE / "blockers.csv")
    ledger = load(LOCAL / "recovery/remote-preflight.json", {})
    sources = {asset["remoteHandle"]: asset["source"] for batch in ledger.get("batches", [])
               for draft_entry in batch["drafts"] for asset in draft_entry["assets"]
               if asset.get("remoteHandle") and asset.get("source")}
    for receipt in load(LOCAL / "recovery/card-image-remote-receipts.json", {}).values():
        if receipt.get("status") == "verified":
            sources[receipt["handle"]] = receipt["source"]
    cards = []
    originals = evidence_files()
    wordpress = load(LOCAL / "r12-2-wordpress-evidence.json", {})
    for selection in draft["historical"]:
        if not selection["selected"]:
            continue
        campaign = selection["id"]
        folder = PACKAGE / campaign
        record = records[campaign]
        entry = manifest[campaign]
        page = load(folder / "approved-preview.json")
        preview = page["convertedPreview"]
        hero = preview["document"]["content"].get("hero", {})
        doc = load(LOCAL / f"reconverted/drafts/{campaign}.json", {})
        source_assets = {asset["handle"]: asset for asset in doc.get("mediaManifest", [])}
        pending = [pending_item(row, source_assets, originals, wordpress) for row in blockers if row["campaign_id"] == campaign]
        cover = entry.get("cover") or {}
        cover_handle = cover.get("handle") or hero.get("videoPoster") or hero.get("image")
        current_cover = package_item(folder, entry, cover_handle, sources)
        if hero.get("mediaType") == "video":
            video = hero.get("video")
            embed = player_url(preview.get("approvedEmbeds", {}).get(video))
            current_hero = package_item(folder, entry, video, sources)
            if not current_hero and embed:
                current_hero = {"kind": "embed", "source": embed, "handle": video, "approved": True}
        else:
            current_hero = package_item(folder, entry, hero.get("image"), sources)
        current_poster = package_item(folder, entry, hero.get("videoPoster"), sources)
        existing_mp4 = next((package_item(folder, entry, handle, sources) for handle, asset in entry["media"].items()
                             if asset["file"].endswith(".mp4")), None)
        comparisons = []
        if any(asset["role"] in {"story", "logo"} for asset in pending):
            comparisons = [item for handle in entry["media"]
                           if (item := package_item(folder, entry, handle, sources)) and item["kind"] == "image"]
        document_id = f"local-{campaign}-batch"
        cards.append({
            "id": campaign, "title": page.get("title") or hero.get("title") or campaign,
            "source": safe_url(record.get("originalUrl")),
            "preview": f"{BASE}/archive-preview/{document_id}/v2?portalPalette=draft",
            "studio": f"{BASE}/historical-studio/{document_id}",
            "cover": current_cover, "hero": current_hero, "poster": current_poster,
            "proposed": next((asset for asset in pending if asset["role"] == "poster"), None),
            "mp4": existing_mp4 if not current_hero or existing_mp4 != current_hero else None,
            "comparisons": comparisons,
            "pending": pending,
        })
    assert len(cards) == len({card["id"] for card in cards})
    assert sum(len(card["pending"]) for card in cards) == len(blockers)
    return {"version": 1, "draftRevision": draft["revision"], "campaigns": cards}


PAGE = r"""<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file: https://hamonym.com https://i.ytimg.com; media-src file:; frame-src https://www.youtube.com/embed/ https://player.vimeo.com/video/; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>המונים · סקירת מדיה לקמפיינים</title>
<style>
:root{font:16px/1.55 Arial,sans-serif;color:#20263a;background:#f5f5f9;--accent:#5135a1;--line:#dedde9;--muted:#565c70}
*{box-sizing:border-box}
body{margin:0}
main{max-width:1160px;margin:auto;padding:22px clamp(12px,4vw,36px) 50px}
h1,h2,h3,p{margin:0} h1{font-size:clamp(25px,5vw,37px);line-height:1.16}
h2{font-size:23px} h3{font-size:16px}
header{border-bottom:1px solid var(--line);padding-block:8px 18px}
header p,.note{color:var(--muted);margin-block:8px}
a{color:var(--accent)}
.toolbar,.links,.checks{display:flex;align-items:center;flex-wrap:wrap;gap:8px 15px}
.toolbar{padding-block:13px}.toolbar input[type=search]{min-width:min(100%,230px)}
button,input[type=search],select{font:inherit;padding:6px 10px;border:1px solid var(--line);border-radius:7px;background:white;color:inherit}
button{cursor:pointer}.primary{background:var(--accent);color:white;border-color:var(--accent)}
:focus-visible{outline:3px solid #8465d9;outline-offset:2px}
.campaign{background:white;border:1px solid var(--line);border-radius:13px;margin-block:15px;padding:clamp(13px,3vw,21px)}
.campaign-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-block-end:12px}
.id,.meta{color:var(--muted);font-size:13px}
.media,.issues{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.issues{grid-template-columns:repeat(2,minmax(0,1fr));margin-block:10px}
.tile,.issue{min-width:0;border:1px solid var(--line);border-radius:9px;padding:10px}
.tile h3,.issue h3{margin-block-end:8px}
.media-content{display:grid;place-items:center;min-height:85px;background:#f6f5fb;border-radius:6px;overflow:hidden;text-align:center}
.media-content:has(img,video,iframe){aspect-ratio:16/9}
img,video,iframe{display:block;width:100%;height:100%;object-fit:contain;border:0}
.issue .media-content{max-width:250px;margin-block:8px}
.comparison{display:grid;grid-template-columns:repeat(auto-fill,minmax(155px,1fr));gap:8px;margin-block-start:12px}
.status{display:inline-block;background:#fff4db;color:#61440e;padding:2px 8px;border-radius:5px;font-size:13px}
.checks{padding-block-start:10px}
.checks label{display:inline-flex;align-items:center;gap:4px;font-size:14px}
.checks input{accent-color:var(--accent)}
.empty{color:var(--muted);padding:12px;font-size:14px}
code{overflow-wrap:anywhere;font-size:12px}
details{margin-block-start:13px} summary{cursor:pointer;font-weight:bold}
@media(max-width:680px){.media,.issues{grid-template-columns:1fr}.campaign-head{display:block}.links{margin-top:6px}}
</style>
</head>
<body><main>
<header>
 <h1>סקירת מדיה לקמפיינים</h1>
 <p id="totals"></p>
 <p class="note">הסימונים נשמרים בדפדפן וניתנים לייצוא. הם אינם משנים את הקטלוג או את החבילה ואינם מהווים אסמכתה לזכויות.</p>
</header>
<div class="toolbar">
 <label>חיפוש <input id="search" type="search" placeholder="שם או מזהה"></label>
 <label><input type="checkbox" id="pending-only"> קמפיינים עם פערים בלבד</label>
 <button class="primary" id="export" type="button">ייצוא סימונים</button>
 <button id="import" type="button">ייבוא סימונים</button>
 <input id="decision-file" type="file" accept="application/json,.json" hidden>
 <span role="status" id="status" class="meta"></span>
</div>
<div id="campaigns"></div>
</main>
<script type="application/json" id="data">__REVIEW_DATA__</script>
<script>
'use strict';
const data = JSON.parse(document.getElementById('data').textContent);
const backingKey = 'hamonym-r12-2-media-review-v1';
const options = [
 ['fit','מתאים לקמפיין'],['private','מאושר לתצוגה פרטית'],['public','מאושר לפרסום ציבורי']
];
const roles = {cover:'כיסוי',poster:'Poster',story:'תמונת סיפור',logo:'לוגו',hero:'מדיית HERO'};
const rights = {pending:'ממתין לאסמכתת זכויות',unknown:'זכויות לא מאומתות','verified-private':'אומת לתצוגה פרטית'};
const allIssues = new Map(data.campaigns.flatMap(card=>card.pending.map(issue=>[issue.key,issue])));
const status = document.getElementById('status');
let selected = {};
function validated(input) {
  const output = {};
  if (input && typeof input === 'object') for (const [key,row] of Object.entries(input)) {
    if (!allIssues.has(key) || !row || typeof row !== 'object') continue;
    const values = Object.fromEntries(options.filter(([id])=>row[id] === true).map(([id])=>[id,true]));
    if (Object.keys(values).length) output[key] = values;
  }
  return output;
}
try { selected = validated(JSON.parse(localStorage.getItem(backingKey) || '{}')); }
catch { status.textContent = 'שמירה בדפדפן אינה זמינה. ניתן לייצא סימונים.'; }
function el(tag,text,className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function link(label,url) {
  const a = el('a',label);
  a.href=url; a.target='_blank'; a.rel='noopener noreferrer';
  return a;
}
function save() {
  try { localStorage.setItem(backingKey,JSON.stringify(selected)); status.textContent = 'הסימונים נשמרו בדפדפן.'; }
  catch { status.textContent = 'סימונים זמינים לייצוא. שמירה בדפדפן אינה זמינה.'; }
}
function image(src,container,message) {
  const img = el('img'); img.src = src; img.alt=''; img.loading='lazy'; img.decoding='async';
  img.referrerPolicy='no-referrer';
  img.addEventListener('error',()=>container.replaceChildren(el('p',message,'empty')),{once:true});
  container.replaceChildren(img);
}
function media(target,item,missing) {
  const content = el('div','','media-content');
  target.append(content);
  if (item?.local && item.kind !== 'video') {
    image(item.local,content,'לא ניתן לקרוא את הקובץ המקומי.');
  } else if (item?.local && item.kind === 'video') {
    const player = el('video'); player.controls=true; player.preload='metadata'; player.src=item.local;
    content.append(player);
  } else if (item?.kind === 'embed') {
    const open = el('button','טעינת נגן חיצוני');
    open.addEventListener('click',()=>{
      const frame = el('iframe'); frame.src=item.source; frame.title='נגן הווידאו של הקמפיין';
      frame.allow='fullscreen; encrypted-media; picture-in-picture'; frame.referrerPolicy='no-referrer';
      content.replaceChildren(frame);
    },{once:true});
    content.append(open);
  } else if (item?.remoteImage) {
    const open = el('button','הצגת התמונה מהמקור');
    open.addEventListener('click',()=>image(item.remoteImage,content,'תמונת המקור לא נטענה. אפשר לפתוח את הקישור למקור.'),{once:true});
    content.append(open);
  } else content.append(el('p',missing,'empty'));
  if (item?.source) target.append(link('מקור המדיה',item.source));
  else if (item?.archivePath) {
    const origin=el('details');origin.append(el('summary','מקור בארכיון המוגן'),el('code',item.archivePath));
    target.append(origin);
  }
}
function tile(title,item,missing) {
  const box = el('div','','tile');
  box.append(el('h3',title)); media(box,item,missing);
  if(item?.approved)box.append(el('p','משויך ומאושר בהיטל הפרטי','meta'));
  return box;
}
function issueBox(issue) {
  const box=el('section','','issue');
  box.append(el('h3',roles[issue.role] || issue.role));
  box.append(el('p',issue.blocker,'note'));
  box.append(el('span',rights[issue.rights] || 'אישור זכויות אינו מתועד','status'));
  if (issue.wordpress?.attachmentIds?.length) {
    box.append(el('p', 'WordPress: ' + issue.wordpress.attachmentIds.join(', ') + ' ? HTTP ' + issue.wordpress.sourceStatus, 'meta'));
  }
  if (issue.handle) box.append(el('p',issue.handle,'meta'));
  media(box,issue,'תמונת נכס אינה זמינה במצאי המקומי.');
  const controls=el('div','','checks');
  for(const [field,label] of options){
    const wrapper=el('label'), check=el('input');
    check.type='checkbox'; check.checked=selected[issue.key]?.[field]===true;
    check.addEventListener('change',()=>{
      const row={...selected[issue.key]};
      if(check.checked)row[field]=true;
      else delete row[field];
      if(Object.keys(row).length)selected[issue.key]=row;
      else delete selected[issue.key];
      save();
    });
    wrapper.append(check,document.createTextNode(label)); controls.append(wrapper);
  }
  box.append(controls);
  return box;
}
function render() {
  const root=document.getElementById('campaigns');
  const query=document.getElementById('search').value.toLocaleLowerCase('he').trim();
  const only=document.getElementById('pending-only').checked;
  root.replaceChildren();
  for(const card of data.campaigns){
    const title = plain(card.title);
    if((only&&!card.pending.length)||!(title+' '+card.id).toLocaleLowerCase('he').includes(query))continue;
    const section=el('article','','campaign');section.id='campaign-'+card.id;
    const head=el('div','','campaign-head'), heading=el('div'), links=el('div','','links');
    heading.append(el('h2',title),el('p','מזהה '+card.id+' · '+card.pending.length+' פערים','id'));
    if(card.source)links.append(link('מקור הקמפיין',card.source));
    links.append(link('תצוגה מקדימה',card.preview),link('עריכה ב־Simple Studio',card.studio));
    head.append(heading,links);
    const preview=el('div','','media');
    preview.append(tile('כיסוי נוכחי',card.cover,'אין כיסוי מאושר בהיטל שנבדק.'),
      tile('HERO נוכחי',card.hero,'אין תמונה או וידאו מאושרים המשויכים ל־HERO.'),
      tile(card.poster && !card.proposed?'Poster קיים':'Poster מוצע',card.proposed || card.poster,
        card.hero?.kind==='image'?'ה־HERO משתמש בתמונה.':'לא זוהה Poster מקורי לשיוך.'));
    section.append(head,preview);
    if(card.mp4){
      const details=el('details');details.append(el('summary','קובץ וידאו מקומי בחבילה'));
      details.addEventListener('toggle',()=>{if(details.open && details.childElementCount===1)media(details,card.mp4,'');});
      section.append(details);
    }
    if(card.pending.length){
      const issues=el('div','','issues');
      card.pending.forEach(row=>issues.append(issueBox(row)));
      section.append(issues);
    }
    if(card.comparisons.length){
      const details=el('details');details.append(el('summary','תמונות מהגרסה המורשית להשוואה'));
      details.addEventListener('toggle',()=>{
        if(!details.open||details.childElementCount>1)return;
        const grid=el('div','','comparison');
        for(const item of card.comparisons){
          const box=el('div','','tile');media(box,item,'');
          box.append(el('code',item.handle));grid.append(box);
        }
        details.append(grid);
      });
      section.append(details);
    }
    root.append(section);
  }
  if(!root.childElementCount)root.append(el('p','אין קמפיינים התואמים לסינון.','empty'));
}
function plain(value) {
  let result=String(value);
  for(let i=0;i<3&&/[<&]/.test(result);i++){
    const text=result.replace(/<\/?template(?=[\s/>])/gi,x=>x.replace(/template/i,'review-inert'));
    const fragment=new DOMParser().parseFromString('<template>'+text+'</template>','text/html').querySelector('template').content;
    fragment.querySelectorAll('script,style,iframe,review-inert').forEach(node=>node.remove());
    fragment.querySelectorAll('br,p,div').forEach(node=>node.after(' '));
    const next=fragment.textContent;
    if(next===result)break;
    result=next;
  }
  return result.replace(/\s+/g,' ').trim();
}
document.getElementById('totals').textContent=data.campaigns.length+' קמפיינים · '+allIssues.size+' פערים';
document.getElementById('search').addEventListener('input',render);
document.getElementById('pending-only').addEventListener('change',render);
document.getElementById('export').addEventListener('click',()=>{
  const decisions=Object.entries(selected).map(([key,choices])=>({key,...choices}));
  const payload={version:1,scope:'r12-2-review-draft',draftRevision:data.draftRevision,decisions};
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
  const a=el('a');a.href=url;a.download='hamonym-r12-2-media-review-decisions.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
});
const file=document.getElementById('decision-file');
document.getElementById('import').addEventListener('click',()=>file.click());
file.addEventListener('change',async()=>{
  try {
    const payload=JSON.parse(await file.files[0].text());
    if(payload.version!==1||payload.scope!=='r12-2-review-draft'||!Array.isArray(payload.decisions))
      throw new Error('invalid file');
    selected=validated(Object.fromEntries(payload.decisions.map(row=>[row.key,row])));
    save();render();
  } catch { status.textContent='לא ניתן לייבא את קובץ הסימונים.'; }
  finally { file.value=''; }
});
render();
</script>
</body></html>
"""


if __name__ == "__main__":
    review = collect()
    payload = json.dumps(review, ensure_ascii=False).replace("<", chr(92) + "u003c")
    OUTPUT.write_text(PAGE.replace("__REVIEW_DATA__", payload), encoding="utf-8")
    print(f"{len(review['campaigns'])} campaigns; "
          f"{sum(len(card['pending']) for card in review['campaigns'])} issues; {OUTPUT}")

"""HIST-10 offline source extraction and semantic recognition. No Studio writes."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re
from urllib.parse import urljoin, urlsplit, urlunsplit

from bs4 import BeautifulSoup, NavigableString, Tag

from .common import ACTION, editorial, key, text, url
from .wordpress import MEDIA, media_reference


REGIONS = {
    "campaign-logo": "logo", "campaign-banner-video-wrapper": "hero",
    "campaign-banner": "hero", "campaign-banner-image": "hero",
    "campaign-intro": "intro", "campaign-meta": "metrics",
    "pills-campaign-tab": "section-menu", "campaign-main-content": "story",
    "card-inventory-list": "rewards", "last-top-contributors": "donors",
    "sponsorship-slider": "partners", "hamonym-share-buttons": "share",
}
CARDS = ".card-inventory, .card-inventory-item, .inventory-card"
TARGETS = {
    "logo": "hero.orgLogo", "hero": "hero", "intro": "title", "metrics": "stats",
    "section-menu": "story.blocks[].sections", "story": "story.blocks",
    "section": "story.blocks[].sections", "rewards": "rewards", "reward": "rewards.items",
    "donors": "donors (reviewed display data)", "partners": "sponsors",
    "partner": "sponsors.items", "share": "share", "donation": "donationBox",
    "heading": "story text heading", "paragraph": "story text", "list": "story text list",
    "list-item": "story text list item", "image": "image in its source slot",
    "video": "video in its source slot", "divider": "story divider", "gallery": "story gallery",
    "link": "reviewed story link", "emphasis": "story inline marks",
}
BLOCKED = {"script", "style", "template", "noscript", "object", "embed"}
TAGS = {"p": "paragraph", "ol": "list", "ul": "list", "li": "list-item", "hr": "divider",
        "a": "link", "strong": "emphasis", "b": "emphasis", "em": "emphasis",
        "i": "emphasis", "blockquote": "quote", "table": "table", "figure": "figure",
        "figcaption": "caption", "details": "disclosure"}
MONEY = re.compile(r"(?:₪|ש[״\"']ח|ILS)\s*([\d,.]+)|([\d,.]+)\s*(?:₪|ש[״\"']ח|ILS)")
NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")


def classes(tag):
    return set(tag.get("class", []))


def dom_path(tag):
    parts = []
    while isinstance(tag, Tag) and tag.name != "[document]":
        index = 1 + sum(isinstance(sibling, Tag) and sibling.name == tag.name
                        for sibling in tag.previous_siblings)
        parts.append(f"{tag.name}:nth-of-type({index})")
        tag = tag.parent
    return " > ".join(reversed(parts))


def clean(tag):
    return editorial(tag.get_text(" ", strip=True)) if tag else ""


def editorial_sentences(value):
    return " ".join(safe for sentence in re.split(r"(?<=[.!?׃])\s+|\n+", value)
                    if (safe := editorial(sentence)))


def explicitly_hidden(tag):
    style = tag.get("style", "")
    return (tag.has_attr("hidden") or tag.get("aria-hidden") == "true" or "d-none" in classes(tag)
            or bool(re.search(r"(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b", style, re.I)))


def dimensions(tag):
    result = {name: int(tag[name]) for name in ("width", "height")
              if re.fullmatch(r"[1-9][0-9]{0,4}", str(tag.get(name, "")))}
    if len(result) == 2:
        result["aspectRatio"] = f"{result['width']}:{result['height']}"
    grid = sorted(name for name in classes(tag) if re.fullmatch(r"col(?:-[a-z]+)?(?:-\d+)?|row", name))
    if grid:
        result["gridClasses"] = grid
    if tag.get("dir") in ("rtl", "ltr"):
        result["direction"] = tag["dir"]
    return result


def asset(tag, source):
    kind = "image" if tag.name == "img" else "video"
    src = tag.get("src") or tag.get("data-src")
    if not src and tag.name == "video" and (child := tag.find("source")):
        src = child.get("src")
    attachment = next((m[9:] for m in classes(tag) if re.fullmatch(r"wp-image-\d+", m)), None)
    candidate = urljoin(source, src) if src else ""
    parsed = urlsplit(candidate)
    if (kind == "video" and parsed.hostname == urlsplit(source).hostname
            and re.fullmatch(r"_=\d+", parsed.query) and parsed.path.lower().endswith((".mp4", ".webm"))):
        candidate = urlunsplit(parsed._replace(query=""))
    ref = media_reference(candidate, kind, attachment) if candidate else None
    if ref:
        ref.update(dimensions(tag), rights="pending")
        ref["alt"] = editorial(tag.get("alt"), 400) or None
    return ref


def classify(tag, role):
    if role in ("form", "button", "input", "select", "textarea"):
        return "donation" if ACTION.search(text(tag.get_text(" ", strip=True))) else "control"
    if tag.name in MEDIA:
        return "image" if tag.name == "img" else "video"
    if re.fullmatch(r"h[1-6]", tag.name):
        return "heading"
    if any("gallery" in name for name in classes(tag)) and tag.find("img"):
        return "gallery"
    return TAGS.get(tag.name, "container")


def parse_dom(raw):
    if not raw or len(raw) > 8 * 1024 * 1024:
        raise ValueError("HTML input must be between 1 byte and 8 MiB")
    return BeautifulSoup(raw, "html.parser")


def recognize(dom, source, campaign_id=None):
    roles, details = {}, {}
    for token, role in REGIONS.items():
        for tag in dom.select(f".{token}, #{token}"):
            roles[id(tag)] = role
    menu = dom.select(".pills-campaign-tab a, #pills-campaign-tab a, #pills-campaign-tab button")
    for order, link in enumerate(menu, 1):
        target = link.get("data-bs-target") or link.get("data-target") or link.get("href", "")
        label = clean(link)
        if not re.fullmatch(r"#[\w-]+", target):
            continue
        panel = dom.find(id=target[1:])
        hidden = explicitly_hidden(link) or any(explicitly_hidden(x) for x in link.parents if isinstance(x, Tag))
        selected = link.get("aria-selected") == "true" or "active" in classes(link)
        panel_access = "hidden" if hidden or not panel else "selected" if selected else "tab-reachable"
        details[id(link)] = {"label": label, "panel": target[1:], "menuOrder": order,
                             "panelFound": panel is not None, "sourceVisibility": panel_access}
        roles[id(link)] = "section-reference"
        if panel:
            role = ("comments" if re.search(r"תגובות|comments", label, re.I) else
                    "donors" if re.search(r"תומכים|תורמים|contributors|donors", label, re.I) else
                    "updates" if re.fullmatch(r"עדכונים|updates", label, re.I) else "section")
            roles[id(panel)] = role
            details[id(panel)] = {"label": label, "menuOrder": order, "sourceVisibility": panel_access,
                                  "menuSource": dom_path(link), "hasText": bool(panel.get_text(strip=True))}
    for root in dom.select(".card-inventory-list, #card-inventory-list"):
        for card in root.select(CARDS):
            roles[id(card)] = "reward"
    for root in dom.select(".sponsorship-slider, #sponsorship-slider"):
        for card in root.find_all(recursive=False):
            if card.find("img"):
                roles[id(card)] = "partner"
    for tag in dom.select(".gform_wrapper, form[id^=gform_], .campaign-donate, .donate-button"):
        roles[id(tag)] = "donation"
        details[id(tag)] = {"historicalOnly": True, "hasFreeAmountControl": bool(tag.select_one(
            ".ginput_amount, .gfield_price input[type=number], .ginput_container_product_price input")),
            "buttonCount": len(tag.select("button, input[type=submit]"))}
    if not roles:
        raise ValueError("No recognized campaign regions")
    return roles, details


def extract(raw, source, campaign_id=None):
    source = url(source)
    if not source:
        raise ValueError("Expected a safe HTTPS source URL")
    dom = parse_dom(raw)
    roles, details = recognize(dom, source, campaign_id)
    anchors = [tag for tag in dom.find_all(True) if id(tag) in roles]
    kept = {id(parent) for tag in anchors for parent in tag.parents}
    rows = []

    def walk(tag, parent, context=None):
        semantic = roles.get(id(tag))
        if tag.name in BLOCKED or (not semantic and not context and id(tag) not in kept):
            return
        role = semantic or classify(tag, tag.name)
        path = dom_path(tag)
        node = {"id": key("element", campaign_id or source, path), "parent": parent,
                "role": role, "tag": tag.name, "order": len(rows) + 1, "children": [],
                "source": {"path": path, "line": tag.sourceline, "column": tag.sourcepos},
                "layout": dimensions(tag), "media": [], "target": TARGETS.get(role),
                "status": "identified", "gaps": [], "content": None}
        rows.append(node)
        if parent:
            parent_row = index[parent]
            parent_row["children"].append(node["id"])
        index[node["id"]] = node
        content = details.get(id(tag))
        if role == "donors":
            records = tag.select(".row.centered > .col-sm-2")
            content = {**(content or {}), "visibleRows": len(records) if records else None,
                       "fieldTypes": ["display name", "amount"] if records else [],
                       "restricted": True}
            node.update(status="awaiting-privacy", gaps=["Donor row values withheld; count is not total supporters."])
        elif role in ("comments", "control"):
            node.update(status="unmapped", gaps=["System or active control content excluded."])
        elif role == "donation":
            content = {**(content or {}), "readOnlyTarget": True}
            node.update(status="identified", gaps=["Historical controls recorded structurally; no action retained."])
        elif role == "share":
            content = {"channels": sorted({name.removeprefix("hamonym-share-") for child in tag.select("a,button")
                                           for name in classes(child) if name.startswith("hamonym-share-")
                                           and name != "hamonym-share-btn"})}
            node.update(status="partial", gaps=["Requires an approved public canonical URL."])
        elif role in ("image", "video"):
            ref = asset(tag, source)
            if ref:
                node["media"] = [ref]
                if (ref.get("provider") or {}).get("kind") == "vimeo":
                    node.update(status="unsupported", gaps=["Vimeo recognition is supported; Studio embedding is not."])
                else:
                    node.update(status="awaiting-media", gaps=["Availability and rights require separate verification."])
            else:
                node.update(status="partial", gaps=["Safe media reference is missing or unsupported."])
        elif role == "reward":
            headings = [clean(n) for n in tag.select(".card-body .card-title")]
            price = next((match for value in headings if (match := MONEY.search(value))), None)
            inventory = clean(tag.select_one(".invitory-messege, .inventory-message"))
            counts = re.search(r"(\d[\d,]*)\s+(?:תומכים\s+)?מתוך\s+(\d[\d,]*)", inventory)
            singular = re.search(r"תומך אחד\s+מתוך\s+(\d[\d,]*)", inventory)
            capacity = (counts[2] if counts else singular[1] if singular else "").replace(",", "") or None
            recorded = (counts[1].replace(",", "") if counts else "1" if singular else None)
            content = {"name": next((value for value in headings if value and not MONEY.fullmatch(value)), None),
                       "amount": (price[1] or price[2]).replace(",", "") if price else None,
                       "currency": "ILS" if price else None, "description": clean(tag.select_one(".card-text")) or None,
                       "inventoryText": inventory or None,
                       "inventoryCount": recorded,
                       "rewardSupporters": recorded if singular or "תומכים" in inventory else None,
                       "capacity": capacity,
                       "soldOut": int(recorded) >= int(capacity) if capacity is not None else None,
                       "sourceId": tag.get("id") if re.fullmatch(r"[\w-]{1,100}", tag.get("id", "")) else None}
            if not all(content[name] for name in ("name", "amount", "description")):
                node.update(status="partial", gaps=["One or more editorial card fields are missing."])
            if not capacity:
                node["gaps"].append("No explicit numeric capacity; source message retained.")
        elif role == "partner":
            img = tag.find("img")
            content = {"name": (editorial(img.get("alt"), 250) or None) if img else None}
            node.update(status="awaiting-media", gaps=["Logo rights and organization identity require review."])
        elif role == "intro":
            content = {"title": clean(tag.select_one("h1,h2,h3,h4,h5,h6")) or None,
                       "summary": list(dict.fromkeys(value for p in tag.select("p")
                                       if (value := editorial_sentences(p.get_text(" ", strip=True))))),
                       "organizer": clean(tag.select_one(".campaign-organizer, .organization-name")) or None}
        elif role == "metrics":
            content = []
            for li in tag.select("li"):
                label, _, value = clean(li).partition(":")
                number = NUMBER.search(value)
                currency = "ILS" if MONEY.search(value) else None
                unit = "money" if currency else "subscriptions" if "מנויים" in value else (
                    "supporters" if "תומכים" in label else None)
                content.append({"label": label.strip(), "sourceValue": value.strip() or None,
                                "amount": number[0].replace(",", "") if unit and number else None,
                                "unit": unit, "currency": currency, "source": dom_path(li)})
            region = next((p for p in tag.parents if roles.get(id(p)) == "intro"), tag)
            for meter in region.select('[role="progressbar"], .progress-bar'):
                observed = re.search(r"(\d+(?:\.\d+)?)\s*%", meter.get_text(" ", strip=True))
                if observed:
                    roles[id(meter)] = "metric-evidence"
                    content.append({"label": "אחוז גיוס", "sourceValue": observed[0],
                                    "amount": observed[1], "unit": "percent", "currency": None,
                                    "source": dom_path(meter), "basis": "source-display"})
                    break
        elif role in ("heading", "paragraph", "list-item", "emphasis", "link", "caption"):
            label = clean(tag)
            content = {"text": label or None}
            if role == "link":
                content["candidate"] = (url(urljoin(source, tag["href"]))
                                        if label and tag.get("href") and not tag["href"].startswith("#") else None)
            if not label:
                node.update(status="unmapped", gaps=["Empty or withheld text."])
        elif role == "container":
            direct = " ".join(str(child) for child in tag.children if type(child) is NavigableString)
            content = {"text": editorial(direct) or None}
            if not semantic and content["text"]:
                node.update(status="unmapped", gaps=["Unclassified nonempty text container."])
        node["content"] = content
        hidden = explicitly_hidden(tag) or (parent and index[parent]["sourceVisibility"] == "hidden")
        node["sourceVisibility"] = (content.get("sourceVisibility") if isinstance(content, dict) else None) or (
            "hidden" if hidden else "visible")
        if role in ("donation", "control"):
            for child in tag.find_all(recursive=False):
                if id(child) in kept or id(child) in roles:
                    walk(child, node["id"])
        elif role not in ("donors", "comments", "share", "image", "video"):
            for child in tag.find_all(recursive=False):
                walk(child, node["id"], semantic or context)

    index = {}
    if dom.body:
        walk(dom.body, None)
    else:
        for root in dom.find_all(recursive=False):
            walk(root, None)
    for node in rows:
        if node["role"] not in ("hero", "reward", "partner", "logo"):
            continue
        stack = list(reversed(node["children"]))
        while stack:
            item = index[stack.pop()]
            node["media"].extend(item["media"])
            stack.extend(reversed(item["children"]))
        if node["role"] == "hero":
            kinds = sorted({entry["type"] for entry in node["media"]})
            node["content"] = {"kind": kinds[0] if len(kinds) == 1 else "mixed" if kinds else "unknown"}
            node["content"]["relatedRegions"] = [
                {"role": other["role"], "id": other["id"], "sameParent": other["parent"] == node["parent"],
                 "sourceOrder": "before" if other["order"] < node["order"] else "after"}
                for other in rows if other["role"] in ("intro", "logo", "metrics")]
            if not kinds:
                node.update(status="partial", gaps=["No explicit safe media reference found in the HERO region."])
            elif any((entry.get("provider") or {}).get("kind") == "vimeo" for entry in node["media"]):
                node.update(status="unsupported", gaps=["Vimeo and source column geometry retained as evidence."])
        elif node["role"] == "reward" and not node["media"]:
            node["gaps"].append("No safe image found in the card.")
    for node in rows:
        if node["role"] == "hero":
            parent = node["parent"]
            while parent:
                ancestor = index[parent]
                if ancestor["role"] == "hero":
                    ancestor.update(role="hero-wrapper", target=None)
                parent = ancestor["parent"]
        if node["role"] in ("heading", "paragraph", "image", "link", "emphasis"):
            parent = node["parent"]
            while parent:
                ancestor = index[parent]
                if ancestor["role"] in ("intro", "metrics", "reward", "logo", "hero", "hero-wrapper", "partner"):
                    node["target"] = None
                    break
                parent = ancestor["parent"]
        state = node["status"]
        node["recognition"] = "partial" if state == "partial" else "identified"
        node["studioSupport"] = ("unsupported" if state == "unsupported" else
                                 "supported" if node["target"] else "evidence-only")
        node["approval"] = {"awaiting-media": "media", "awaiting-privacy": "privacy"}.get(state, "none")
    return {"schemaVersion": 1, "source": {"url": source, "campaignId": campaign_id,
            "sha256": sha256(raw).hexdigest()}, "elements": rows}


LABELS = {
    "hero": "HERO", "logo": "לוגו", "intro": "זהות ותקציר", "metrics": "מדדים",
    "section-menu": "תפריט מקטעים", "section-reference": "הפניה למקטע", "story": "סיפור",
    "section": "מקטע עריכתי", "donation": "תרומה היסטורית", "control": "פקד",
    "reward": "תשורה", "rewards": "תשורות", "donors": "תורמים", "share": "שיתוף",
    "partner": "שותף", "partners": "שותפים", "image": "תמונה", "video": "וידאו",
    "container": "מכל", "heading": "כותרת", "paragraph": "פסקה", "comments": "תגובות",
    "updates": "עדכונים", "link": "קישור", "list": "רשימה", "list-item": "פריט רשימה",
}
STATUS = {"identified": "זוהה", "partial": "זוהה חלקית", "unsupported": "אינו נתמך בסטודיו",
          "awaiting-media": "ממתין לזכויות מדיה", "awaiting-privacy": "ממתין לאישור פרטיות",
          "unmapped": "זוהה ללא מיפוי"}
FIELD = {"intro": "identity", "logo": "identity", "hero": "hero", "section": "sections",
         "story": "sections", "metrics": "metrics", "reward": "rewards", "partner": "sponsors",
         "image": "media", "video": "media"}


def render_report(result, previous=None):
    rows = result["elements"]
    counts = Counter((row["role"], row["status"]) for row in rows)
    rewards = [row for row in rows if row["role"] == "reward"]
    images = {m["sourceUrl"] for row in rewards for m in row["media"]}
    donors = [row["content"]["visibleRows"] for row in rows if row["role"] == "donors"]
    lines = ["# HIST‑10 — דוח זיהוי היררכי", "", f"מקור: [{result['source']['campaignId'] or 'HTML'}]"
             f"({result['source']['url']}). גיבוב SHA‑256: `{result['source']['sha256']}`.",
             "", f"{len(rows)} צומתי מבנה ותוכן, {len(rewards)} תשורות ו־{len(images)} כתובות תמונה ייחודיות לתשורות. "
             f"ספירות שורות תורמים שזוהו: {', '.join(str(n) for n in donors if n is not None) or 'אין ספירה'} (ללא פרטי רשומות).",
             "", "הספירה מתייחסת למופעי DOM בתחום האזורים שנבדקו. מופעי מדיה בתוך כרטיסים נספרים גם כצומתי מדיה. מיפוי אפשרי מציין רכיב יעד, לפני אישור נתונים ומדיה. אין אומדן לפריטים שמחוץ לאזור שזוהה.", "",
             "| סוג | מועמדים במקור | זוהו במלואם | ניתנים למיפוי ישיר | פתוחים למיפוי או לאישור | פערים |",
             "| --- | ---: | ---: | ---: | ---: | --- |"]
    for role in sorted({r["role"] for r in rows} | {"hero", "logo", "rewards", "donors", "partners", "share"}):
        total = sum(n for (kind, _), n in counts.items() if kind == role)
        direct = counts[role, "identified"] if role in TARGETS else 0
        gaps = ", ".join(f"{STATUS[s]} ×{n}" for (kind, s), n in counts.items()
                         if kind == role and s != "identified")
        if total and role not in TARGETS:
            gaps = (gaps + "; " if gaps else "") + "מבנה/ראיה ללא יעד עצמאי"
        lines.append(f"| {LABELS.get(role, role)} | {total} | {total-counts[role,'partial']} | {direct} | {total-direct} | {gaps or ('חסר באזור שנבדק' if not total else '—')} |")
    lines.extend(["", "## השוואה לפלט הקודם", "", "| קבוצה | ידוע ב־fixture הקודם | התרומה של HTML |",
                  "| --- | --- | --- |"])
    for role, field in FIELD.items():
        if role not in {r["role"] for r in rows}:
            continue
        old = (previous or {}).get(field)
        known = f"{field}: {len(old)} שדות/פריטים" if isinstance(old, (list, dict)) else "אין ראיה ב־fixture שסופק"
        lines.append(f"| {LABELS.get(role, role)} | {known} | צומת DOM, אב, סדר וראיה ישירה; הימצאות קודמת אינה גילוי חדש |")
    if previous:
        old_metrics = [{k: row.get(k) for k in ("key", "unit", "scope", "value", "sourceKind")}
                       for row in previous.get("metrics", [])]
        if old_metrics:
            lines.extend(["", "תצפיות המדדים הקודמות לפי מקור ותחום נשמרו להשוואה. הן אינן מחליפות את תצפית ה־HTML.", "",
                          "```json", json.dumps(old_metrics, ensure_ascii=False, indent=2), "```"])
    lines.extend(["", "ההפניות לתפריט, מסגרות הפריסה, מבני התרומה והשיתוף וספירת שורות התורמים נמדדים ישירות ב־HTML. תשורות וחסויות כבר נשמרו בנתוני המחקר הקודמים. מיפוי HERO לפי אזור מפורש מונע החלפתו בתמונת סיפור. נתון חסר, סתירה בין תצפית לגיבוי והרשאות נשארים לבירור. זיהוי אינו אישור להצגה.", "",
                  "## תרשים מבנה", "", "```text"])
    depth = {}
    for row in rows:
        depth[row["id"]] = depth.get(row["parent"], -1) + 1
        if row["role"] not in ("container", "control", "heading", "paragraph", "emphasis", "link", "list-item", "caption"):
            lines.append("  " * depth[row["id"]] + f"{row['order']:04} {LABELS.get(row['role'], row['role'])}")
    lines.extend(["```", "", "## פירוט לפי סדר המקור", ""])
    for row in rows:
        origin = row["source"]
        lines.extend([f"### {row['order']:04} · {LABELS.get(row['role'], row['role'])} · `{row['id']}`", "",
                      f"אב `{row['parent'] or '—'}` · ילדים {', '.join(row['children']) or '—'} · יעד {row['target'] or '—'}",
                      f"מקור שורה {origin['line']}, עמודה {origin['column']} · `{origin['path']}`",
                      f"מצב {STATUS[row['status']]} · {'; '.join(row['gaps']) or '—'}", ""])
        data = {k: row[k] for k in ("content", "layout", "media") if row[k]}
        if data:
            lines.extend(["```json", json.dumps(data, ensure_ascii=False, indent=2), "```", ""])
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description="Extract an offline HIST-10 campaign structure from View Source")
    parser.add_argument("html", type=Path)
    parser.add_argument("--source", required=True)
    parser.add_argument("--campaign-id")
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    previous = json.loads(args.previous.read_text(encoding="utf-8")) if args.previous else None
    if args.html.stat().st_size > 8 * 1024 * 1024:
        parser.error("HTML input exceeds 8 MiB")
    result = extract(args.html.read_bytes(), args.source, args.campaign_id)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "CAMPAIGN_MAP.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (args.out / "RECOGNITION_HE.md").write_text(render_report(result, previous), encoding="utf-8")


if __name__ == "__main__":
    main()

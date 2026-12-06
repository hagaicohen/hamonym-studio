"""Convert legacy campaign DOM structure to existing Archive V2 Studio blocks."""
from copy import deepcopy
from html import escape
import re
from urllib.parse import unquote, urljoin, urlsplit

from bs4 import BeautifulSoup, NavigableString, Tag
import soupsieve
import tinycss2

from .common import key


def parse(raw):
    return BeautifulSoup(raw, "html.parser", from_encoding="utf-8")


def media_key(url):
    parsed = urlsplit(url)
    return (parsed.hostname or "").removeprefix("www."), unquote(parsed.path)


def plain(value, limit=10000):
    # The Archive text fields contain literal text, never HTML or angle brackets.
    return value.replace("<", "‹").replace(">", "›")[:limit]


def caption_figure(match):
    fragment = parse(match[2])
    img = fragment.find("img")
    if not img:
        return escape(fragment.get_text(" ", strip=True))
    img.extract()
    caption = fragment.get_text(" ", strip=True)
    size = re.search(r'\bwidth=["\']?(\d{1,4})', match[1])
    if size and not img.get("width"):
        img["width"] = size[1]
    return "<figure>" + str(img) + "<figcaption>" + escape(caption) + "</figcaption></figure>"


def labelled_metrics(node):
    labels = {"יעד": "target", "גויס עד כה": "raised", "תומכים": "supporters",
              "תאריך גמר הקמפיין": "endDate"}
    observations = {}
    for item in node.select("#campaign-meta li"):
        label, separator, raw = item.get_text(" ", strip=True).partition(":")
        if separator and label.strip() in labels:
            observations[labels[label.strip()]] = raw.strip()
    return observations


IMAGE_RULE_PROPERTIES = {"width", "height", "max-width", "max-height", "float"}
IMAGE_TEXT_TAGS = {"p", "h1", "h2", "h3", "h4", "h5", "h6"}


def image_declarations(tokens):
    return {item.lower_name: tinycss2.serialize(item.value).strip()
            for item in tinycss2.parse_declaration_list(tokens, skip_comments=True, skip_whitespace=True)
            if item.type == "declaration" and item.lower_name in IMAGE_RULE_PROPERTIES}


def pixels(value):
    match = re.fullmatch(r"([1-9]\d{0,3})(?:px)?", str(value or "").strip(), re.I)
    return int(match[1]) if match else None


def image_context(node, css):
    # Use stylesheet values only when matching rules agree. Record ambiguous
    # declarations without treating them as a computed browser style.
    applicable = {}
    for selector, properties in css:
        try:
            if soupsieve.match(selector, node):
                for name, value in properties.items():
                    applicable.setdefault(name, set()).add(value)
        except (soupsieve.SelectorSyntaxError, NotImplementedError):
            continue
    inline = image_declarations(node.get("style", ""))
    effective = {name: next(iter(values)) for name, values in applicable.items() if len(values) == 1}
    effective.update(inline)
    attr_width, attr_height = (pixels(node.get(name)) for name in ("width", "height"))
    width = pixels(effective.get("width")) or attr_width
    height = pixels(effective.get("height")) or attr_height
    width_cap, height_cap = (pixels(effective.get(name)) for name in ("max-width", "max-height"))
    if width_cap and (not width or width_cap < width):
        width = width_cap
    if width and attr_width and attr_height and not pixels(effective.get("height")):
        height = max(1, round(width * attr_height / attr_width))
    if height_cap:
        height = min(height, height_cap) if height else height_cap
    align = next((side for side in ("right", "left", "center") if "align" + side in (node.get("class") or [])), None)
    side = effective.get("float", align)
    return {"displayWidth": width, "displayHeight": height, "align": side if side in ("left", "right", "center") else None,
            "styleRules": {name: sorted(values) for name, values in applicable.items()}}


def source_layout(raw, url, baseline, approved, children=(), *, responsive_media=False, embedded_title=False, strip_share=False):
    dom = parse(raw)
    image_rules = []
    if responsive_media:
        for sheet in dom.select("style"):
            for rule in tinycss2.parse_stylesheet(sheet.get_text(), skip_comments=True, skip_whitespace=True):
                if rule.type == "qualified-rule" and (props := image_declarations(rule.content)):
                    image_rules.append((tinycss2.serialize(rule.prelude).strip(), props))
    document = deepcopy(baseline)
    content, visible = document["content"], document["visible"]
    hero, title = content["hero"], content["title"]
    evidence = {"images": [], "omissions": [], "observations": labelled_metrics(dom),
                "tabs": [], "rewards": [], "children": []}
    references = {}
    counter = 0

    def block(kind, **values):
        nonlocal counter
        counter += 1
        return {"id": key("source", url, counter), "type": kind, **values}

    def text(value):
        return block("text", value=value)

    def image(node, role, context=None):
        original = node.get("data-src") or node.get("src")
        src = urljoin(url, original) if original else ""
        handle = approved.get(media_key(src)) if src else None
        layout = {attribute: node.get(attribute) for attribute in ("width", "height", "alt", "class", "style", "srcset")}
        if context:
            layout.update(context)
            layout["parent"] = {"tag":node.parent.name, "class":node.parent.get("class"), "style":node.parent.get("style")}
            if responsive_media and not handle and context["displayWidth"]:
                candidates = []
                for entry in (node.get("data-srcset") or node.get("srcset") or "").split(","):
                    candidate = re.fullmatch(r"\s*(\S+)\s+([1-9]\d{0,4})w\s*", entry)
                    if not candidate:
                        continue
                    available = urljoin(url, candidate[1])
                    if approved_handle := approved.get(media_key(available)):
                        candidates.append((int(candidate[2]), available, approved_handle))
                if candidates:
                    required = context["displayWidth"]
                    _, src, handle = min(candidates, key=lambda item: (item[0] < required, abs(item[0] - required)))
                    layout["originalUrl"] = urljoin(url, original) if original else None
        evidence["images"].append({"role": role, "url": src, "approved": bool(handle), **layout})
        if handle:
            references[handle] = src
        return handle

    def rich(node):
        if isinstance(node, NavigableString):
            return escape(str(node), quote=False)
        if node.name in {"script", "style", "form", "button", "input", "iframe", "svg", "img"}:
            return ""
        value = "".join(rich(child) for child in node.children)
        tag = {"b": "strong", "i": "em", "h1": "h2"}.get(node.name, node.name)
        if tag == "br":
            return "<br>"
        if tag == "a" and node.get("href") and not node["href"].startswith("#"):
            link = urljoin(url, node["href"])
            if urlsplit(link).scheme == "https":
                evidence.setdefault("editorialLinks", []).append({"label": node.get_text(" ", strip=True), "url": link})
        if tag in {"p", "h2", "h3", "h4", "h5", "h6", "strong", "em", "u", "ul", "ol", "li"}:
            return f"<{tag}>{value}</{tag}>"
        return value

    def picture(node, role="story", context=None):
        context = context or image_context(node, image_rules)
        handle = image(node, role, context)
        if not handle:
            return []
        style = {}
        height = context["displayHeight"]
        if responsive_media and not height and context["align"] in ("left", "right"):
            height = 320
        if height:
            height = min(1000, height)
            align = context["align"] or "center"
            style = {device: {"height": height, "align": align} for device in ("desktop", "mobile")}
        return [block("image", value=handle, imageFit="contain", **({"style": style} if style else {}))]

    def walk(node):
        if not isinstance(node, Tag) or node.has_attr("hidden") or "d-none" in node.get("class", []):
            return []
        if node.get("class") and set(node["class"]) & {"hamonym-share-buttons", "gform_wrapper", "campaign-btns"}:
            return []
        if node.name in {"button", "form", "script", "style"}:
            return []
        if node.name == "hr":
            return [block("divider")]
        if node.name == "img":
            return picture(node)
        if node.name == "figure":
            caption = node.find("figcaption")
            return [part for img in node.select("img") for part in picture(img, "captioned-story-image")] + (
                [text("<p>" + escape(caption.get_text(" ", strip=True)) + "</p>")] if caption else [])
        if responsive_media and set(node.get("class", [])) & {"gallery", "wp-block-gallery"} and not node.find("figcaption"):
            handles = [image(img, "gallery") for img in node.select("img")]
            return [block("gallery", images=[handle for handle in handles if handle], galleryStyle="grid")] if any(handles) else []
        if node.name == "table":
            evidence["omissions"].append("table-grid-unavailable")
            return [text("<p>" + escape(" · ".join(cell.get_text(" ", strip=True) for cell in row.select("th,td"))) + "</p>")
                    for row in node.select("tr")]
        columns = [child for child in node.find_all(recursive=False)
                   if any(re.fullmatch(r"column|col(?:-(?:xs|sm|md|lg|xl))?-\d+", cls) for cls in child.get("class", []))]
        if len(columns) in (2, 3):
            groups = [walk(column) for column in columns]
            if all(groups):
                # Two or three Studio columns. Consecutive blocks in one column use a nested column.
                cells = [parts[0] if len(parts) == 1 else
                         text("".join(part["value"] for part in parts)) if all(part["type"] == "text" for part in parts) else
                         block("container", layout="2", mobileLayout="stack", children=parts)
                         for parts in groups]
                return [block("container", layout=str(len(cells)), mobileLayout="stack", children=cells)]
            return [part for group in groups for part in group]
        if node.name in (IMAGE_TEXT_TAGS if responsive_media else {"p"}) and (img := node.find("img")):
            label = node.get_text(" ", strip=True)
            context = image_context(img, image_rules)
            dimensions = [context["displayWidth"], context["displayHeight"]]
            if label and len(node.select("img")) == 1 and all(value and value <= 64 for value in dimensions):
                icon = picture(img, "inline-icon", context) if responsive_media else []
                if not responsive_media:
                    image(img, "inline-icon")
                lower = label.lower()
                if any(value in lower for value in ("תשלום", "זיכוי ממס", "סעיף 46")):
                    label = "מידע היסטורי מדף הקמפיין · " + label
                # The current rich text schema cannot carry inline images.
                # Record dimensions and preserve the statement without promoting the icon.
                statement = text("<p>" + escape(label) + "</p>")
                if icon:
                    return [block("container", layout="2", mobileLayout="columns", children=[icon[0], statement])]
                if not responsive_media:
                    evidence["omissions"].append("inline-icon-size-unsupported")
                return [statement]
            words = rich(node)
            pictures = [part for item in node.select("img") for part in picture(item)]
            side = context["align"]
            if side in ("left", "right") and label and len(pictures) == 1:
                pair = [pictures[0], text(words)]
                rtl = dom.html.get("dir") != "ltr" if dom.html else True
                if (side == "right") != rtl:
                    pair.reverse()
                return [block("container", layout="2", mobileLayout="stack", children=pair)]
            return pictures + ([text(words)] if label else [])
        if node.name in {"p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol"}:
            words = rich(node)
            if node.get_text(" ", strip=True):
                return [text(words)]
            return []
        return [part for child in node.find_all(recursive=False) for part in walk(child)]

    media = dom.select_one("#campaign-banner-video-wrapper")
    intro = dom.select_one("#campaign-intro")
    banner_img = media.find("img") if media else None
    logo = dom.select_one("#campaign-logo img")
    if media and intro and media.parent is intro.parent:
        hero.update(splitEnabled=True, splitRatio="two-one" if "col-lg-8" in media.get("class", []) else "equal")
        document["template"] = "panorama"
    if banner_img:
        hero.update(image=image(banner_img, "hero") or "", mediaType="image", video="", videoPoster="")
        if responsive_media and embedded_title and hero["image"]:
            hero.update(showText=False, showTextMobile=False)
    if logo:
        hero.update(orgLogo=image(logo, "logo") or "", showOrgLogo=True)
    if intro and (summary := intro.find("p")):
        title["description"] = plain(summary.get_text(" ", strip=True))
        visible["title"] = True
    main = dom.select_one("#campaign-main-content .campaign-main-content-inner")
    if not main:
        raise ValueError("Legacy campaign story was not found")
    if strip_share:
        for node in main.select(".hamonym-share-buttons"):
            node.decompose()
    if responsive_media and "[caption" in str(main).lower():
        markup = re.sub(r"\[caption\b([^\]]*)\](.*?)\[/caption\]", caption_figure, str(main), flags=re.I | re.S)
        main = parse(markup).select_one(".campaign-main-content-inner")
    sections = []

    def section(label, blocks):
        idx = len(sections)
        if blocks:
            sections.append({"id": key("section", url, idx), "title": plain(label, 100), "blocks": blocks})

    saw_main = False
    for tab in dom.select("#pills-campaign-tab [aria-controls]"):
        target = tab["aria-controls"]
        pane = dom.find(id=target)
        hidden = "d-none" in tab.parent.get("class", []) or tab.has_attr("hidden") or tab.get("aria-hidden") == "true"
        label = tab.get_text(" ", strip=True)
        evidence["tabs"].append({"name": label, "id": target, "hidden": hidden})
        if hidden or not pane or not label:
            continue
        if target == "pills-content":
            section(label, walk(main))
            saw_main = True
            continue
        # Public historical comments may have separate reuse restrictions, regardless of WordPress moderation.
        if re.search(r"comment|תגובה|תגובות|donor|contributor|תורמים|תומכים|inventory|reward|תשורות", target + " " + label, re.I):
            continue
        # This is an editorial pane. Forms, actions and scripts are excluded by walk().
        editorial = pane.select_one(".campaign-qa,.campaign-main-content-inner") or pane
        section(label, walk(editorial))
    if not saw_main:
        primary = walk(main)
        if primary:
            sections.insert(0, {"id": key("section", url, "primary"), "title": "סיפור הקמפיין", "blocks": primary})
    for anchor, capture in zip(dom.select("#top-campaign a[href]"), children):
        child = parse(capture)
        href = anchor["href"]
        canonical = child.select_one('link[rel="canonical"]')
        body = child.find("body")
        child_title = child.select_one("#campaign-intro .campaign-title")
        name = anchor.get_text(" ", strip=True)
        if canonical and media_key(href) != media_key(canonical.get("href", "")):
            continue
        if not body or "campaign-son" not in body.get("class", []) or not child_title or child_title.get_text(" ", strip=True) != name:
            continue
        source_id = next((cls.removeprefix("postid-") for cls in body.get("class", []) if re.fullmatch(r"postid-\d+", cls)), None)
        total = anchor.parent.get_text(" ", strip=True)
        amounts = re.findall(r"₪\s*([\d,.]+)", total)
        evidence["children"].append({"title": name, "url": href, "sourceId": source_id,
                                     "listedAmount": amounts[-1] if amounts else None,
                                     "observations": labelled_metrics(child)})
    if evidence["children"]:
        section("דפי גיוס מובילים", [text("<ul>" + "".join(
            "<li>" + escape(child["title"] + (" · ₪" + child["listedAmount"] if child["listedAmount"] else "")) + "</li>"
            for child in evidence["children"]) + "</ul>")])
    evidence["amountOptions"] = [int(button["data-value"]) for button in dom.select(".static-payment-option button[data-value]")
                                 if re.fullmatch(r"[1-9]\d{0,8}", button["data-value"])]
    date = evidence["observations"].get("endDate")
    if date or (evidence["amountOptions"] and not responsive_media):
        details = []
        if date:
            details.append(text("<p>תאריך סיום לפי דף המקור: " + escape(date) + "</p>"))
        if evidence["amountOptions"] and not responsive_media:
            details.append(text("<p>סכומי התמיכה שהוצגו בקמפיין המקורי: " +
                                " · ".join(f"₪{amount:,}" for amount in evidence["amountOptions"]) + "</p>"))
        section("נתוני מקור", details)
    rewards = []
    for card in dom.select("#card-inventory-list .card-inventory"):
        headings = card.select(".card-title")
        if len(headings) < 2:
            continue
        price, *names = headings
        amount = re.fullmatch(r"₪\s*([\d,]+(?:\.\d{1,2})?)", price.get_text(" ", strip=True))
        if not amount or not names:
            continue
        caption, stock = card.select_one(".card-text"), card.select_one(".invitory-messege")
        availability = stock.get_text(" ", strip=True) if stock else ""
        description = caption.get_text(" ", strip=True) if caption else ""
        img = card.find("img")
        reward = {"id": key("reward", url, card.get("id")), "name": names[0].get_text(" ", strip=True),
                  "amount": float(amount[1].replace(",", "")), "description": description,
                  "image": (image(img, "reward") or "") if img else ""}
        evidence["rewards"].append({"selector": "#" + card.get("id", ""), "amount": reward["amount"],
                                    "historicalInventory": availability, "id": reward["id"],
                                    "imageSource": urljoin(url, img.get("data-src") or img.get("src", "")) if img else None})
        if availability:
            reward["description"] += " · נתון היסטורי: " + availability
        rewards.append(reward)
    if not sections:
        raise ValueError("No editorial sections found in source")
    content["story"]["blocks"] = [block("sections", sections=sections, displayMode="tabs", mobileDisplayMode="accordion")]
    percentage = dom.select_one("#campaign-intro .progress-bar[aria-valuenow]")
    if percentage:
        evidence["observations"]["displayedPercent"] = percentage["aria-valuenow"]
    visible.update(story=True, stats=True, donors=False, comments=False)
    return {"document": document, "evidence": evidence, "references": references, "rewards": rewards}

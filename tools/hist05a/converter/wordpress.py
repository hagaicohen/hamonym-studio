"""Read a WordPress editorial export, never a database or a transaction export."""
import re
from urllib.parse import parse_qs, urlsplit

from bs4 import BeautifulSoup, NavigableString, Tag

from .common import ACTION, PRIVATE, editorial, text, url

FORBIDDEN = {"script", "style", "form", "object", "embed", "input", "textarea", "button", "template", "noscript"}
MEDIA = {"img", "video", "iframe"}
CONTAINERS = {"p", "blockquote", "div", "section", "article", "figure", "figcaption", "td"}
MARKS = {"strong": "bold", "b": "bold", "em": "italic", "i": "italic", "u": "underline"}


def video_reference(value):
    """Reduce approved origins and exact provider paths to a reference, never HTML."""
    if not isinstance(value, str):
        return None
    try:
        u = urlsplit(value)
        if u.scheme != "https" or u.username or u.password or u.port not in (None, 443):
            return None
    except ValueError:
        return None
    host = u.hostname
    if host in {"www.youtube.com", "youtube.com", "www.youtube-nocookie.com", "youtu.be"}:
        if host == "youtu.be":
            candidate = u.path.removeprefix("/")
        elif u.path == "/watch":
            candidate = parse_qs(u.query).get("v", [""])[0]
        else:
            match = re.fullmatch(r"/(?:embed|shorts)/([^/]+)", u.path)
            candidate = match[1] if match else ""
        if re.fullmatch(r"[A-Za-z0-9_-]{11}", candidate):
            return {"kind": "youtube", "id": candidate}, f"https://www.youtube.com/embed/{candidate}"
    if host in {"vimeo.com", "player.vimeo.com"}:
        match = re.fullmatch(r"/(?:video/)?([0-9]{1,20})", u.path)
        if match:
            return {"kind": "vimeo", "id": match[1]}, f"https://player.vimeo.com/video/{match[1]}"
    return None


def media_reference(raw, kind, attachment=None):
    if kind == "video":
        provider = video_reference(raw)
        if provider:
            return {"type": kind, "sourceUrl": provider[1], "provider": provider[0], "attachmentId": attachment}
    safe = url(raw)
    if not safe or (kind == "video" and not urlsplit(safe).path.lower().endswith((".mp4", ".webm"))):
        return None
    return {"type": kind, "sourceUrl": safe, "provider": None, "attachmentId": attachment}


def parse_content(markup):
    """Extract ordered AST. Inline text is redacted across markup boundaries."""
    if not isinstance(markup, str) or len(markup) > 2_000_000:
        raise ValueError("Invalid editorial markup")
    soup = BeautifulSoup(markup, "html.parser")
    nodes, omitted = [], []
    for tag in list(soup.find_all(FORBIDDEN)):
        if tag.name:
            omitted.append("active-markup")
            tag.decompose()
    if soup.select("[onclick],[onload],[onerror],[style]"):
        omitted.append("unsafe-or-source-style-attributes")

    def inline(node, marks=(), link=None):
        if isinstance(node, NavigableString):
            return [(str(node), marks, link)] if type(node) is NavigableString else []
        if node.name == "br":
            return [(" ", marks, link)]
        marks = tuple(dict.fromkeys((*marks, MARKS[node.name]))) if node.name in MARKS else marks
        link = url(node.get("href")) if node.name == "a" else link
        return [x for child in node.children for x in inline(child, marks, link)]

    def spans(items):
        raw = "".join(x[0] for x in items)
        if not raw.strip():
            return []
        if ACTION.search(" ".join(raw.split())):
            omitted.append("legacy-payment-or-action")
            return []
        # A token split across strong/em tags is redacted as one string.
        if PRIVATE.search(raw):
            omitted.append("private-data-redacted")
            clean = editorial(raw)
            return [{"text": clean, "marks": [], "linkCandidate": None}] if clean else []
        runs = []
        for token, marks, link in items:
            value = editorial(token)
            if value:
                if token[0].isspace() and runs:
                    value = " " + value
                if token[-1].isspace():
                    value += " "
                runs.append({"text": value, "marks": list(marks), "linkCandidate": link})
            elif token.isspace() and runs and not runs[-1]["text"].endswith(" "):
                runs[-1]["text"] += " "
        return runs

    def asset(tag):
        kind = "image" if tag.name == "img" else "video"
        raw = tag.get("src")
        if not raw and tag.name == "video" and (source := tag.find("source")):
            raw = source.get("src")
        match = re.search(r"\bwp-image-(\d+)\b", " ".join(tag.get("class", [])))
        ref = media_reference(raw, kind, match[1] if match else None)
        if ref:
            nodes.append({"type": kind, "media": ref, "caption": None, "alt": editorial(tag.get("alt"), 400) or None})
        else:
            omitted.append("unsupported-or-missing-media")

    def walk(parent, heading=None):
        pending = []
        def flush():
            runs = spans(pending)
            pending.clear()
            if runs:
                if heading:
                    nodes.append({"type": "heading", "level": max(2, heading), "runs": runs})
                else:
                    nodes.append({"type": "paragraph", "runs": runs})
        for child in parent.children:
            if not isinstance(child, Tag):
                pending.extend(inline(child))
            elif child.name in MEDIA:
                flush()
                asset(child)
            elif re.fullmatch(r"h[1-6]", child.name):
                flush()
                walk(child, int(child.name[1]))
            elif child.name in {"ul", "ol"}:
                flush()
                if child.find(list(MEDIA) + ["ol", "ul"]):
                    omitted.append("complex-list-flattened")
                    walk(child)
                else:
                    items = [spans(inline(li)) for li in child.find_all("li", recursive=False)]
                    if any(items):
                        nodes.append({"type": "list", "ordered": child.name == "ol", "items": [x for x in items if x]})
            elif child.name in CONTAINERS or child.find(list(MEDIA) + list(CONTAINERS) + ["ul", "ol"]):
                flush()
                walk(child, heading)
            elif child.name == "br" and parent.name not in {"p", "li"}:
                flush()
            elif child.name != "a" or not ACTION.search(child.get_text(" ", strip=True)):
                pending.extend(inline(child))
            else:
                omitted.append("legacy-payment-or-action")
        flush()
    walk(soup)
    return nodes, sorted(set(omitted))


def extract(export):
    if export.get("format") != "wordpress-editorial-v1":
        raise ValueError("Expected wordpress-editorial-v1")
    # Read the supported editorial keys only. Raw database dumps are outside this interface.
    result = {k: export[k] for k in ("source", "identity", "hero", "sections", "media", "metrics", "rewards", "sponsors", "relationships", "evidence")}
    result["summaryHtml"] = export.get("summaryHtml", "")
    return result

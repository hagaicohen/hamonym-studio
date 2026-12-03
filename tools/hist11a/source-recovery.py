"""Read-only recovery of original WordPress campaign evidence and media."""
import csv
import hashlib
import json
import re
import subprocess
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlencode, urljoin, urlsplit

from bs4 import BeautifulSoup

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent / "hist05a"))
from converter.common import editorial
from converter.wordpress import media_reference

LOCAL = HERE / "local"
RECOVERY = LOCAL / "recovery"
WP = {"hamonym.com", "www.hamonym.com"}
MEDIA_HOSTS = WP | {"i.vimeocdn.com", "i.ytimg.com", "img.youtube.com", "mida.org.il", "s3-us-west-2.amazonaws.com"}
DONOR = ".last-top-contributors,.donor-list,.donation-item,[data-part=donors],.comments-area"


def read(path, fallback=None):
    return json.loads(path.read_text(encoding="utf-8-sig")) if path.exists() else fallback


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".pending")
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    for attempt in range(8):
        try:
            temp.replace(path)
            return
        except PermissionError:
            if attempt == 7:
                raise
            time.sleep(.15 * (attempt + 1))


def safe_url(value, base, hosts):
    result = urlsplit(urljoin(base, value or ""))
    try:
        if result.scheme != "https" or result.hostname not in hosts or result.username or result.password or result.port not in {None, 443}:
            return None
        if result.hostname == "s3-us-west-2.amazonaws.com" and not result.path.startswith("/causematch-static-content/wp-content/uploads/"):
            return None
        if result.hostname == "mida.org.il" and not result.path.startswith("/wp-content/uploads/"):
            return None
    except ValueError:
        return None
    path = quote(unquote(result.path), safe="/:@-._~")
    return result._replace(path=path, fragment="").geturl()


def key(url):
    parts = urlsplit(url)
    return parts.hostname.removeprefix("www."), unquote(parts.path), parts.query


def fetch(url, *, hosts, limit=3_000_000, temporary=None):
    for _ in range(3):
        if not safe_url(url, url, hosts):
            return {"status": "redirect-outside-source"}, b""
        args = ["curl.exe" if sys.platform == "win32" else "curl", "--disable", "--silent", "--max-time", "20",
                "--max-filesize", str(limit), "--proto", "=https", "--write-out", "\n%{http_code}\n%{content_type}\n%{redirect_url}",
                "--output", str(temporary) if temporary else "-", "--url", url]
        try:
            result = subprocess.run(args, capture_output=True, timeout=24, check=False)
            content, code, mime, redirect = result.stdout.rsplit(b"\n", 3)
            status = int(code)
        except (ValueError, subprocess.TimeoutExpired):
            return {"status": "network-error"}, b""
        if status in {301, 302, 303, 307, 308} and redirect:
            url = redirect.decode("utf8", errors="replace")
            continue
        return {"status": status if status else "network-error", "url": url,
                "mime": mime.decode("utf8", errors="replace").split(";")[0], "transport": result.returncode}, content
    return {"status": "redirect-limit"}, b""


def tag_source(element):
    return element.get("data-src") or element.get("src") or element.get("poster")


def editorial_html(node):
    for element in node.select(DONOR + ",form,script,style,object,input,button"):
        if element.name:
            element.decompose()
    return str(node)


def page_record(id, original, draft=False):
    url = original if not draft else f"https://hamonym.com/?p={id}"
    url = safe_url(url, "https://hamonym.com", WP)
    if not url:
        return {"status": "source-url-invalid"}
    result, content = fetch(url, hosts=WP)
    if result.get("status") != 200:
        return result
    dom = BeautifulSoup(content, "html.parser", from_encoding="utf8")
    body = dom.body
    classes = set(body.get("class", [])) if body else set()
    canonical = dom.select_one('link[rel=canonical]')
    actual = safe_url(canonical.get("href"), url, WP) if canonical else None
    identity = f"postid-{id}" in classes or f"post-{id}" in classes
    short = dom.select_one('link[rel=shortlink]')
    identity = identity or bool(short and parse_qs(urlsplit(short.get("href", "")).query).get("p") == [id])
    expected = safe_url(original, url, WP)
    identity = identity or bool(not draft and actual and expected and key(actual)[1].rstrip("/") == key(expected)[1].rstrip("/"))
    if not identity:
        return {**result, "status": "identity-not-confirmed"}
    result.update(status="matched-source", canonical=actual or result["url"])
    for selector in [".campaign-banner-video-wrapper", ".campaign-banner-video", ".campaign-banner-image", ".campaign-banner"]:
        for node in dom.select(selector):
            for media in [node, *node.select("iframe,video,source,img")]:
                role = "video" if media.name in ("iframe", "video", "source") else "image"
                src = tag_source(media)
                if not src and media is node:
                    match = re.search(r"url\([\s'\" ]*([^\s'\")]+)", node.get("style",""))
                    src = match[1] if match else None
                if src and (ref := media_reference(urljoin(url, src), role)):
                    result["hero"] = {"type": role, "url": ref["sourceUrl"], "path": selector}
                    break
            if "hero" in result:
                break
        if "hero" in result:
            break
    logo = dom.select_one(".campaign-logo img")
    if logo and (link := safe_url(tag_source(logo), url, MEDIA_HOSTS)):
        result["logo"] = link
    poster = dom.select_one(".campaign-banner video[poster],.campaign-banner-video-wrapper video[poster]")
    if poster and (link := safe_url(poster.get("poster"), url, MEDIA_HOSTS)):
        result["poster"] = link
    story = []
    for selector, title, role in [("#pills-content,.campaign-main-content", "סיפור הקמפיין", "campaign"),
                                  ("#pills-qa", "שאלות ותשובות", "faq"), ("#pills-updates", "עדכונים", "updates")]:
        section = dom.select_one(selector)
        if section and (section.get_text(" ", strip=True) or section.select_one("img,iframe,video")):
            story.append({"path": selector, "title": title, "role": role, "html": editorial_html(section)})
    if story:
        result["sections"] = story
    for selector in ['meta[property="og:description"]', 'meta[name="description"]']:
        description = dom.select_one(selector)
        raw = description.get("content", "") if description else ""
        summary = editorial(raw, 1800)
        if not summary:
            pieces = (editorial(piece, 500) for piece in re.split(r"(?<=[.!?׃])\s+|\r?\n", raw))
            summary = " ".join(piece for piece in pieces if len(piece) >= 35)
        if len(summary) >= 55 and not re.search(r"^\s*(?:המונים|HAMONYM)\s*[|–-]\s*", summary, re.I):
            result["summary"] = {"value": summary, "path": selector}
            break
    image = dom.select_one('meta[property="og:image"]')
    if image and (link := safe_url(image.get("content"), url, WP)):
        path = unquote(urlsplit(link).path)
        if path.startswith("/wp-content/uploads/") and not re.search(r"logo|default|facebook", path, re.I):
            result["card"] = link
    for field, selector in [("location", ".campaign-location-title,.campaign-location-title-text"),
                            ("manager", ".campaign-manager-name"), ("organizer", ".campaign-organizer-name")]:
        node = dom.select_one(selector)
        if node:
            value = editorial(node.get_text(" ", strip=True), 180)
            if value and not any(char.isdigit() for char in value):
                result[field] = {"value": value, "evidence": selector}
    result["title"] = editorial((dom.select_one(".campaign-title,h1") or dom.title).get_text(" ", strip=True), 300) if dom.title else ""
    return result


def original_files():
    directory = ROOT / "tools/hist10a-release/recovered-originals"
    records = read(directory / "recovery-manifest.json", [])
    return {key(row["source"]): (directory / row["file"], row.get("sha256")) for row in records if row.get("file") and row.get("source")}


def detect(path):
    with path.open("rb") as stream:
        head = stream.read(1024)
    if head.startswith(b"\xff\xd8\xff"): return ("jpg", "image/jpeg")
    if head.startswith(b"\x89PNG\r\n\x1a\n"): return ("png", "image/png")
    if head.startswith((b"GIF87a", b"GIF89a")): return ("gif", "image/gif")
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP": return ("webp", "image/webp")
    if head[4:8] == b"ftyp" and head[8:12] in {b"avif", b"avis"}: return ("avif", "image/avif")
    if head[4:8] == b"ftyp" and head[8:12] not in {b"heic", b"heix", b"hevc", b"mif1"}: return ("mp4", "video/mp4")
    if head.startswith(b"\x1a\x45\xdf\xa3") and b"webm" in head: return ("webm", "video/webm")
    return None


def asset_record(url, known, assets, fallback=None):
    ref = media_reference(url, "video")
    if ref and ref.get("provider"):
        provider = ref["provider"]
        youtube = provider["kind"] == "youtube"
        endpoint = "https://www.youtube.com/oembed?" if youtube else "https://vimeo.com/api/oembed.json?"
        canonical = ("https://www.youtube.com/watch?v=" if youtube else "https://vimeo.com/") + provider["id"]
        answer, raw = fetch(endpoint + urlencode({"url": canonical}), hosts={"www.youtube.com", "vimeo.com"}, limit=150_000)
        try:
            metadata = json.loads(raw) if answer["status"] == 200 else {}
        except ValueError:
            metadata = {}
        poster = safe_url(metadata.get("thumbnail_url"), endpoint, MEDIA_HOSTS) if metadata.get("thumbnail_url") else None
        if not poster and youtube:
            candidate = "https://i.ytimg.com/vi/" + provider["id"] + "/hqdefault.jpg"
            check, _ = fetch(candidate, hosts=MEDIA_HOSTS, limit=250_000)
            if check["status"] == 200 and check.get("transport") == 0 and check.get("mime") == "image/jpeg":
                poster = candidate
        return {**answer, "status": "provider-reference-verified" if metadata.get("provider_name") else "provider-unconfirmed",
                "provider": provider, "poster": poster, "rights": "pending"}
    if not safe_url(url, url, MEDIA_HOSTS):
        result = {"status": "outside-verified-source", "rights": "pending"}
        if fallback:
            original = asset_record(fallback, known, assets)
            if original.get("file"):
                return {**original, "verifiedAttachmentOriginal": fallback, "variantStatus": result["status"]}
        return result
    local = known.get(key(url))
    temp = None
    if local and local[0].is_file() and hashlib.file_digest(local[0].open("rb"), "sha256").hexdigest() == local[1]:
        origin, result = local[0], {"status": "verified-existing"}
    else:
        temp = assets / (hashlib.sha256(url.encode()).hexdigest() + ".part")
        result, _ = fetch(url, hosts=MEDIA_HOSTS, limit=120_000_000, temporary=temp)
        if result["status"] != 200 or result.get("transport") != 0 or not temp.is_file():
            temp.unlink(missing_ok=True)
            if fallback and result["status"] == 404:
                original = asset_record(fallback, known, assets)
                if original.get("file"):
                    return {**original, "verifiedAttachmentOriginal": fallback, "variantStatus": 404}
            return {**result, "rights": "pending"}
        origin = temp
    media = detect(origin)
    if not media:
        if temp:
            temp.unlink(missing_ok=True)
        return {**result, "status": "unsupported-or-invalid-binary", "rights": "pending"}
    with origin.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    size = origin.stat().st_size
    if temp:
        origin = assets / (digest + "." + media[0])
        try:
            temp.replace(origin)
        except PermissionError:
            if not origin.exists():
                raise
            temp.unlink(missing_ok=True)
    return {"status": "staged-local" if temp else "verified-existing", "file": str(origin.relative_to(ROOT)),
            "sha256": digest, "bytes": size, "mime": media[1], "rights": "pending"}


def main():
    catalog = read(HERE / "catalog.json")
    rows = [*catalog["campaigns"], *read(LOCAL / "reviewed-source.json", [])]
    bundles = {row["id"]: read(LOCAL / "drafts" / (row["id"] + ".json")) for row in rows if not row.get("archiveId")}
    if sys.argv[1] == "pages":
        index = read(LOCAL / "conversion.json")
        file = RECOVERY / "page-evidence.json"
        done = read(file, {})
        subset = [(row["id"], row["originalUrl"], False) for row in rows if row["id"] in bundles and bundles[row["id"]] and
                  (row["id"] in done or not bundles[row["id"]]["annex"]["hero"]["assetId"] or
                   not bundles[row["id"]]["annex"]["summary"] or not index[row["id"]]["blocks"])]
        subset.extend((row["id"], "", True) for row in catalog["exclusions"]
                      if row["reason"] == "unpublished-root-review" and row["id"] not in {"4379", "5549", "1199"})
        todo = [item for item in subset if item[0] not in done or done[item[0]]["status"] == "network-error"
                or (done[item[0]]["status"] == "matched-source" and done[item[0]].get("extractorVersion") != 4)]
        if len(sys.argv) > 2:
            requested = set(sys.argv[2:])
            todo = [item for item in subset if item[0] in requested]
        with ThreadPoolExecutor(max_workers=4) as pool:
            for (id, _, _), result in zip(todo, pool.map(lambda item: page_record(*item), todo)):
                done[id] = {**result, "extractorVersion": 4}
                write(file, done)
    else:
        page = read(RECOVERY / "page-evidence.json", {})
        urls = {entry["sourceUrl"] for bundle in bundles.values() if bundle for entry in bundle["mediaManifest"]}
        urls.update(read(RECOVERY / "attachment-candidates.json", []))
        urls.update(record["hero"]["url"] for record in page.values() if record.get("hero"))
        urls.update(record[field] for record in page.values() for field in ("logo", "poster", "card") if record.get(field))
        file = RECOVERY / "media-evidence.json"
        assets = RECOVERY / "assets"
        assets.mkdir(parents=True, exist_ok=True)
        known = original_files()
        done = read(file, {})
        fallbacks = {}
        if len(sys.argv) > 2:
            import runpy
            converter = runpy.run_path(str(HERE / "convert-batch.py"))
            _, _, attachments, _ = converter["load_source"](Path(sys.argv[2]), set())
            for bundle in bundles.values():
                for asset in bundle["mediaManifest"] if bundle else []:
                    url = asset["sourceUrl"]
                    original = attachments.get(asset.get("sourceAttachmentId"))
                    if original and asset["type"] == "image":
                        candidate = converter["UPLOADS"] + quote(original, safe="/")
                        if candidate != url and re.sub(r"-\d+x\d+(?=\.[a-z]+$)", "", unquote(urlsplit(url).path), flags=re.I) == unquote(urlsplit(candidate).path):
                            fallbacks[url] = candidate
        todo = sorted(url for url in urls if url not in done or done[url]["status"] == "network-error"
                      or (done[url]["status"] == "provider-unconfirmed" and done[url].get("checkVersion") != 2)
                      or (done[url]["status"] == "outside-verified-source" and safe_url(url, url, MEDIA_HOSTS))
                      or (url in fallbacks and done[url]["status"] in {404, "outside-verified-source"}
                          and not done[url].get("attachmentFallbackChecked")))
        with ThreadPoolExecutor(max_workers=5) as pool:
            for url, result in zip(todo, pool.map(lambda url: asset_record(url, known, assets, fallbacks.get(url)), todo)):
                done[url] = {**result, "checkVersion": 2, "attachmentFallbackChecked": url in fallbacks}
                write(file, done)
    print(json.dumps(dict(Counter(str(entry["status"]) for entry in done.values()))))


if __name__ == "__main__":
    main()

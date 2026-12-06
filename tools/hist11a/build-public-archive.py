"""Build and validate a staged Angular archive release from approved public exports."""

import argparse
import hashlib
import json
import re
import shutil
import tempfile
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

from PIL import Image, ImageOps


HANDLE = re.compile(r"hamonymmedia:[a-z0-9-]+")
FILE = re.compile(r"[a-z0-9_-]+\.(webp|avif|mp4|webm)")
REFERENCE = re.compile(r"[\w.-]+", re.ASCII)
HEX = re.compile(r"[a-f0-9]{64}")
CARD_FIELDS = {
    "id", "approvalReference", "title", "organizer", "description", "category",
    "accent", "studioAccent", "raised", "target", "comparable", "supporters",
}
PAGE_FIELDS = {"studio", "metrics"}
PUBLIC_ATTRIBUTES = {"location", "manager", "organizationManager"}
STUDIO_FIELDS = {"document", "bindings", "rewards", "historicalSupportAmounts", "partners"}
DOCUMENT_FIELDS = {"template", "theme", "visible", "deviceVisibility", "sectionOrder", "content"}
PRIVATE_FIELDS = {
    "privateAcceptanceMetrics", "historicalDonors", "privateMedia", "donorRecords",
    "reviewedForPrivatePreview", "paymentSettings", "checkout", "management",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read(file):
    return json.loads(file.read_text(encoding="utf-8"))


def write(file, value):
    file.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def approved_file(root, entry):
    require(entry.get("approvedForPublication") is True, "File lacks explicit approval for public distribution")
    file = (root / entry["file"]).resolve(strict=True)
    require(file.is_relative_to(root) and file.is_file(), "Approval references a file outside the source export")
    require(HEX.fullmatch(entry["sha256"]) and digest(file) == entry["sha256"], f"Approval hash mismatch: {file.name}")
    return file


def inspect_public(value):
    """Accept only media handles in rendering fields. Plain story links remain ordinary links."""
    if isinstance(value, list):
        for item in value:
            yield from inspect_public(item)
    elif isinstance(value, dict):
        require(not PRIVATE_FIELDS.intersection(value), "Public export contains private or editing fields")
        for key, item in value.items():
            if key in {"image", "video", "videoPoster", "orgLogo", "logoImage", "poster", "src", "backgroundImage"} and isinstance(item, str) and item:
                require(HANDLE.fullmatch(item), f"Unbound media source: {key}")
            if key == "value" and value.get("type") in {"image", "video"} and item:
                require(isinstance(item, str) and HANDLE.fullmatch(item), "Unbound story media source")
            if key in {"images", "slides"} and isinstance(item, list):
                require(all(isinstance(ref, str) and HANDLE.fullmatch(ref) for ref in item), f"Unbound media list: {key}")
            yield from inspect_public(item)
    elif isinstance(value, str):
        require(not re.search(r"<\s*(?:img|picture|source|video|audio|iframe|embed|object|script|style|link)\b|url\s*\(", value, re.I),
                "Public text contains unmanaged media or executable markup")
        yield from HANDLE.findall(value)


def provider_url(value):
    url = urlsplit(value)
    require(url.scheme == "https" and not url.username and not url.password and not url.port,
            "Invalid approved embed URL")
    if url.hostname == "www.youtube.com":
        match = re.fullmatch(r"/embed/([A-Za-z0-9_-]{11})", url.path)
        require(match and not url.query and not url.fragment, "Expected canonical YouTube embed URL")
    else:
        require(url.hostname == "player.vimeo.com" and re.fullmatch(r"/video/[0-9]{1,20}", url.path)
                and not url.fragment, "Expected canonical Vimeo embed URL")
        query = parse_qs(url.query, keep_blank_values=True)
        require(not url.query or set(query) == {"h"} and len(query["h"]) == 1
                and re.fullmatch(r"[A-Za-z0-9]{6,64}", query["h"][0]), "Invalid Vimeo embed parameters")
    return value


def render_image(source, destination, cover):
    with Image.open(source) as original:
        def frame():
            image = ImageOps.exif_transpose(original)
            image.thumbnail((640, 480) if cover else (1920, 1920), Image.Resampling.LANCZOS)
            return image.convert("RGBA" if image.has_transparency_data else "RGB")

        image = frame()
        if not cover and getattr(original, "is_animated", False):
            frames, durations = [image], [original.info.get("duration", 100)]
            loop = original.info.get("loop", 0)
            for index in range(1, original.n_frames):
                original.seek(index)
                frames.append(frame())
                durations.append(original.info.get("duration", 100))
            image.save(destination, "WEBP", quality=85, method=6, save_all=True,
                       append_images=frames[1:], duration=durations, loop=loop)
        else:
            image.save(destination, "WEBP", quality=85, method=6)
        if cover and destination.stat().st_size >= 120 * 1024:
            image.thumbnail((480, 360), Image.Resampling.LANCZOS)
            image.save(destination, "WEBP", quality=76, method=6)
        require(not cover or destination.stat().st_size < 120 * 1024, "Cover exceeds 120 KiB")
        return image.size


def validate_media(file):
    require(file.is_file() and not file.is_symlink() and FILE.fullmatch(file.name), f"Invalid media file: {file.name}")
    if file.suffix in {".webp", ".avif"}:
        with Image.open(file) as image:
            require(image.format.lower() == file.suffix[1:], f"Image format mismatch: {file.name}")
            image.verify()
    else:
        with file.open("rb") as stream:
            header = stream.read(12)
        valid = header[4:8] == b"ftyp" if file.suffix == ".mp4" else header.startswith(b"\x1a\x45\xdf\xa3")
        require(valid and file.stat().st_size > len(header), f"Invalid video container: {file.name}")


def valid_page_fields(page, generated=()):
    required = PAGE_FIELDS | set(generated)
    require(required <= set(page) <= required | {"attributes"}, "Invalid public page fields")
    attrs = page.get("attributes", {})
    require(isinstance(attrs, dict) and set(attrs) <= PUBLIC_ATTRIBUTES, "Invalid approved public attributes")
    for value in attrs.values():
        require(isinstance(value, str) and 0 < len(value.strip()) <= 300 and not re.search(r"[<>]", value),
                "Invalid approved public attribute content")


def bindings_for(page):
    studio = page["studio"]
    require(set(studio) <= STUDIO_FIELDS and set(studio["document"]) <= DOCUMENT_FIELDS, "Invalid public Studio export")
    refs = set(inspect_public({k: v for k, v in studio.items() if k != "bindings"}))
    list(inspect_public(page["metrics"]))
    bindings = studio["bindings"]
    require(refs <= set(bindings), f"Missing media bindings: {sorted(refs - set(bindings))}")
    slots = []
    for handle, binding in bindings.items():
        require(HANDLE.fullmatch(handle) and set(binding) == {"role", "ordinal", "reviewStatus"}
                and binding["reviewStatus"] == "approved", f"Invalid public media binding: {handle}")
        role, ordinal = binding["role"], binding["ordinal"]
        require(re.fullmatch(r"[a-z][a-z0-9_-]*", role) and type(ordinal) is int and ordinal >= 0, "Invalid media slot")
        slots.append((role, ordinal))
    require(len(set(slots)) == len(slots), "Duplicate media slots")
    return set(slots)


def build_campaign(entry, sources, portal):
    card = entry["card"]
    require(set(card) == CARD_FIELDS and re.fullmatch(r"[0-9]+", card["id"])
            and REFERENCE.fullmatch(card["approvalReference"]), "Invalid approved card")
    list(inspect_public(card))
    page = read(approved_file(sources, entry["page"]))
    valid_page_fields(page)
    slots = bindings_for(page)
    campaign = portal / "archive-pages" / card["id"]
    campaign.mkdir()
    media, manifests = [], []
    for row in entry["media"]:
        require(row.get("approvedForPublication") is True, "Media lacks explicit approval for public distribution")
        require(("embed" in row) != ("file" in row), "Use either a local file or a provider embed for each media binding")
        slot = row["role"], row["ordinal"]
        require(slot in slots, "Media does not match an approved document binding")
        slots.remove(slot)
        if "embed" in row:
            continue
        file = approved_file(sources, row)
        video = file.suffix.lower() in {".mp4", ".webm"}
        name = f"{slot[0]}-{slot[1]}{file.suffix.lower() if video else '.webp'}"
        destination = campaign / name
        if video or file.suffix.lower() == ".webp":
            shutil.copyfile(file, destination)
        else:
            render_image(file, destination, False)
        validate_media(destination)
        media.append({"role": slot[0], "ordinal": slot[1], "file": name})
        manifests.append({"file": name, "sha256": digest(destination), "bytes": destination.stat().st_size})
    require(not slots, f"Approved bindings without files or embeds: {sorted(slots)}")
    embeds = [{"role": row["role"], "ordinal": row["ordinal"], "url": provider_url(row["embed"])}
              for row in entry["media"] if "embed" in row]
    cover = None
    if entry.get("cover"):
        name = f"campaign-{card['id']}.webp"
        destination = campaign / name
        width, height = render_image(approved_file(sources, entry["cover"]), destination, True)
        shutil.copyfile(destination, portal / "archive-covers" / name)
        cover = {"file": name, "width": width, "height": height}
        manifests.append({"file": name, "sha256": digest(destination), "bytes": destination.stat().st_size})
    write(campaign / "page.json", {"version": 1, "approvalReference": card["approvalReference"], **page, "media": media, "embeds": embeds})
    write(campaign / "media-manifest.json", {"version": 1, "id": card["id"], "files": manifests})
    return {**card, "storyPath": f"/archive/{card['id']}", "cover": cover}


def validate(root):
    manifest = read(root / "portal-public-archive.json")
    portal = root / "public" / "portal"
    ids, covers = set(), set()
    for card in manifest["campaigns"]:
        campaign_id = card["id"]
        require(re.fullmatch(r"[0-9]+", campaign_id) and campaign_id not in ids
                and card["storyPath"] == f"/archive/{campaign_id}", "Invalid or duplicate stable campaign ID")
        ids.add(campaign_id)
        folder = portal / "archive-pages" / campaign_id
        page = read(folder / "page.json")
        valid_page_fields(page, ("version", "approvalReference", "media", "embeds"))
        require(page["approvalReference"] == card["approvalReference"] and page["version"] == 1,
                "Card and page approval mismatch")
        slots = bindings_for(page)
        for entry in page["media"] + page["embeds"]:
            slot = entry["role"], entry["ordinal"]
            require(slot in slots, "Invalid or duplicate output media binding")
            slots.remove(slot)
            if "url" in entry:
                provider_url(entry["url"])
        require(not slots, "Output has unresolved media bindings")
        media_manifest = read(folder / "media-manifest.json")
        require(media_manifest["id"] == campaign_id and media_manifest["version"] == 1, "Invalid media manifest")
        listed = set()
        for entry in media_manifest["files"]:
            name = entry["file"]
            require(FILE.fullmatch(name) and name not in listed, "Invalid or duplicate declared file")
            listed.add(name)
            file = folder / name
            validate_media(file)
            require(file.stat().st_size == entry["bytes"] and digest(file) == entry["sha256"], f"Integrity mismatch: {name}")
        expected = {entry["file"] for entry in page["media"]}
        if card["cover"]:
            name = card["cover"]["file"]
            require(FILE.fullmatch(name), "Invalid cover file")
            expected.add(name)
            covers.add(name)
            cover = portal / "archive-covers" / name
            validate_media(cover)
            require(cover.stat().st_size < 120 * 1024 and digest(cover) == digest(folder / name), "Invalid card cover")
        require(expected == listed and {item.name for item in folder.iterdir()} == listed | {"page.json", "media-manifest.json"},
                "Campaign media manifests and files differ")
    require({item.name for item in (portal / "archive-pages").iterdir()} == ids, "Unexpected campaign folders")
    require({item.name for item in (portal / "archive-covers").iterdir()} == covers, "Unexpected card covers")
    return len(ids)


def build(approval, sources, output):
    sources = sources.resolve(strict=True)
    output = output.resolve()
    require(not output.exists(), "Use a new staging directory")
    require(not output.is_relative_to(sources), "Staging must be separate from source files")
    plan = read(approval)
    require(plan.get("scope") == "public-archive-release" and plan.get("version") == 1,
            "Expected an explicit public release approval manifest")
    require(all(row.get("approvedForPublication") is True for row in plan["campaigns"]),
            "Release manifest contains a campaign without approval for publication")
    repository = Path(__file__).resolve().parents[2]
    require(not any(output.is_relative_to(repository / folder) for folder in ("public", "src")),
            "Build only into staging, outside Angular source and served assets")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as scratch:
        candidate = Path(scratch) / "release"
        portal = candidate / "public" / "portal"
        (portal / "archive-pages").mkdir(parents=True)
        (portal / "archive-covers").mkdir()
        cards = [build_campaign(row, sources, portal) for row in plan["campaigns"]]
        write(candidate / "portal-public-archive.json", {
            "version": 1, "historicalVisible": plan["historicalVisible"], "defaultAccent": plan["defaultAccent"],
            "categoryAccents": plan["categoryAccents"], "campaigns": cards,
        })
        count = validate(candidate)
        candidate.rename(output)
    return count


def check_static(output, campaign_id):
    from functools import partial
    from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
    from threading import Thread
    from http.client import HTTPConnection

    validate(output)
    cards = read(output / "portal-public-archive.json")["campaigns"]
    selected = cards if campaign_id == "all" else [row for row in cards if row["id"] == campaign_id]
    require(selected and all(card["approvalReference"] for card in selected), "No approved public release for that campaign")
    root = output / "public"
    paths = set()
    for card in selected:
        id = card["id"]
        directory = root / "portal" / "archive-pages" / id
        manifest = read(directory / "media-manifest.json")
        paths.update(f"portal/archive-pages/{id}/{name}" for name in ("page.json", "media-manifest.json"))
        paths.update(f"portal/archive-pages/{id}/{entry['file']}" for entry in manifest["files"])
        if card["cover"]:
            paths.add("portal/archive-covers/" + card["cover"]["file"])
    class StaticHandler(SimpleHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *_):
            pass

    handler = partial(StaticHandler, directory=str(root))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        connection = HTTPConnection("127.0.0.1", server.server_port, timeout=20)
        try:
            for asset in sorted(paths):
                connection.request("GET", "/" + asset)
                with connection.getresponse() as response:
                    require(response.status == 200, f"Static HTTP {response.status}: {asset}")
                    checksum = hashlib.file_digest(response, "sha256").hexdigest()
                    require(checksum == digest(root / asset), f"Static transport changed {asset}")
        finally:
            connection.close()
            server.shutdown()
            thread.join()
    return len(paths)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    package = commands.add_parser("build")
    for name in ("approval", "sources", "output"):
        package.add_argument(name, type=Path)
    commands.add_parser("check").add_argument("output", type=Path)
    static = commands.add_parser("check-static")
    static.add_argument("output", type=Path)
    static.add_argument("campaign_id")
    args = parser.parse_args()
    try:
        if args.command == "check-static":
            print(f"Verified {check_static(args.output, args.campaign_id)} static files for campaign {args.campaign_id}")
            raise SystemExit(0)
        count = build(args.approval, args.sources, args.output) if args.command == "build" else validate(args.output)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(1, f"{error}\n")
    print(f"Validated {count} campaign(s)")

import hashlib
import json
import re
import unicodedata
from urllib.parse import quote, unquote, urlsplit, urlunsplit

PRIVATE = re.compile(
    r"[\w.+%-]+@[\w.-]+\.[A-Za-z]{2,}|"
    r"(?:\+972[\s.-]?|(?<!\d)0)(?:[2-9]\d?)[\s.-]?\d{3}[\s.-]?\d{4}\b|"
    r"(?<!\d)(?:\d[ -]?){12,19}(?!\d)|"
    r"(?:חשבון(?:\s+(?:ה)?בנק)?|סניף|ת\.?ז\.?|CVV|IBAN|routing number|account(?: number)?|"
    r"card number|id number|טלפון|כתובת)\s*(?:מספר\s*)?[:#־– -]*[A-Z]{0,2}\d[\d -]{2,}",
    re.I,
)
ACTION = re.compile(
    r"פייבוקס|paybox|(?:אפליקציית|באמצעות|דרך|ב)\s*ביט\b|העברה בנקאית|"
    r"פרטי(?: ה)?חשבון|(?:לתשלום|לתרומה|לתמיכה) לחצו|תרמו עכשיו|"
    r"^לבצע תרומה|^לתמיכה בפרויקט|^עכשיו תורכם|^כל שקל שתתרמו|"
    r"לפתוח את הלב ואת הכיס|לבצע (?:את )?התשלום|checkout|cardcom|tranzila|"
    r"donate (?:now|here|via)|credit card|כרטיס אשראי",
    re.I,
)
NOISY_URL = re.compile(
    r"paybox|checkout|cardcom|tranzila|(?:^|[./_-])(?:donat\w*|payment|pay|"
    r"login|account|register|token|secret|key|signature|bit\.ly)(?:[./_-]|$)",
    re.I,
)
URL_TEXT = re.compile(r"(?:https?://|www\.)\S+", re.I)


def canonical_bytes(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def digest(value):
    return hashlib.sha256(canonical_bytes(value)).hexdigest()


def key(namespace, *parts):
    return f"{namespace}-{digest(parts)[:24]}"


def text(value, limit=10000):
    if not isinstance(value, str):
        return ""
    value = unicodedata.normalize("NFC", value)
    value = URL_TEXT.sub("", value)
    value = PRIVATE.sub("[פרט הושמט]", value)
    return " ".join(value.split())[:limit]


def editorial(value, limit=10000):
    value = text(value, limit)
    return "" if ACTION.search(value) else value


def url(value):
    if not isinstance(value, str) or not value or len(value) > 2048 or re.search(r"[\x00-\x20<>\\]", value):
        return None
    decoded = unquote(value)
    if PRIVATE.search(decoded) or NOISY_URL.search(decoded):
        return None
    try:
        u = urlsplit(value)
        if u.scheme.lower() != "https" or not u.hostname or u.username or u.password or u.port not in (None, 443):
            return None
        if u.hostname == "wa.me" or u.hostname == "whatsapp.com" or u.hostname.endswith(".whatsapp.com"):
            return None
    except ValueError:
        return None
    # Preserve public resource identity, never persist query strings or fragments.
    if u.query or u.fragment:
        return None
    path = quote(unicodedata.normalize("NFC", u.path or "/"), safe="/%:@!$&'()*+,;=-._~")
    return urlunsplit(("https", u.hostname.lower(), path, "", ""))

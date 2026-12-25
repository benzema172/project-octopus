"""Offline transform of the official public active-BIP XML export.
No network access. Only institutional names, IDs, commune code, exact
directory parent reference and safe public HTTPS BIP URL are retained.
The source archive includes other columns; never copy them to output."""
import argparse
import hashlib
import json
import re
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

def clean(value, max_length):
    value = " ".join((value or "").split())
    if not value or len(value) > max_length or any(ord(c) < 32 for c in value):
        raise ValueError("Invalid directory metadata")
    return value

def safe_id(value):
    return value if value and re.fullmatch(r"[0-9]{1,15}", value) else None

def public_url(raw):
    try:
        if not raw or len(raw)>1000 or any(c.isspace() for c in raw):
            return None
        u=urlsplit(raw)
        if u.scheme != "https" or not u.hostname or u.username or u.password or u.port or "@" in u.netloc:
            return None
        if not re.fullmatch(r"[A-Za-z0-9.-]+", u.hostname) or "." not in u.hostname:
            return None
        # Public directory URL, not a verified procurement index.
        return raw
    except ValueError:
        return None

def transform(archive, catalog, as_of):
    raw=Path(archive).read_bytes()
    if len(raw)>30_000_000: raise ValueError("Archive too large")
    with zipfile.ZipFile(archive) as z:
        infos=z.infolist()
        if len(infos)!=1 or infos[0].filename!="subjects.xml" or infos[0].file_size>50_000_000:
            raise ValueError("Unexpected archive")
        xml=z.read(infos[0])
    if b"<!DOCTYPE" in xml.upper() or b"<!ENTITY" in xml.upper(): raise ValueError("Unsafe XML")
    root=ET.fromstring(xml)
    if root.tag!="resultset" or len(root)>50_000 or any(r.tag!="row" for r in root):
        raise ValueError("Unexpected XML schema")
    rows={}
    for r in root:
        ident=safe_id(r.findtext("id"))
        code=r.findtext("communeTercCode/code")
        if not ident or not code or not re.fullmatch(r"[0-9]{7}",code) or ident in rows:
            raise ValueError("Missing or repeated directory identity")
        rows[ident]=(clean(r.findtext("name"),500),code,safe_id(r.findtext("parentId")),public_url(r.findtext("url")))
    codes=json.loads(Path(catalog).read_text())["exactBoundary"]["areas"]
    out=[]
    for ident,(name,code,parent,url) in rows.items():
        if code not in codes: continue
        parent_row=rows.get(parent)
        # Exact source parent relation only; not a legal assertion of subordination.
        out.append([ident,name,code,parent,parent_row[0] if parent_row else None,url])
    out.sort(key=lambda r:(r[2],r[1].casefold(),int(r[0])))
    return {"source":"https://aplikacje.gov.pl/app/bip-back/export/subjects/published",
            "sourcePage":"https://www.gov.pl/web/bip/spis","asOf":as_of,
            "sourceSha256":hashlib.sha256(raw).hexdigest(),
            "sourceRows":len(rows),"areaCount":len(codes),
            "units":out}

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("archive")
    p.add_argument("--catalog",default="lib/tenders/local-bip-catalog.json")
    p.add_argument("--as-of",required=True)
    p.add_argument("--output",default="lib/tenders/local-bip-unit-directory.json")
    args=p.parse_args()
    if not re.fullmatch(r"20[0-9]{2}-[0-9]{2}-[0-9]{2}",args.as_of): raise ValueError("Date required")
    result=transform(args.archive,args.catalog,args.as_of)
    Path(args.output).write_text(json.dumps(result,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
    print("Institution records:",len(result["units"]),"official source rows:",result["sourceRows"],"exact geographic communes:",result["areaCount"])

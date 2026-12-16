"""SQLite storage shared by CLI and Web. Legacy JSONL is read once, never changed."""

from __future__ import annotations
from contextlib import contextmanager
from pathlib import Path
import json
import os
import sqlite3
import time
import uuid
from typing import Any, Dict, List, Optional

LEGACY = Path(os.environ.get("APITEST_HISTORY", Path.home() / ".apitest/history.jsonl"))
PING_HISTORY_PATH = Path(os.environ.get("APITEST_PING_HISTORY", LEGACY.parent / "ping_history.jsonl"))
HISTORY_PATH = Path(os.environ.get("APITEST_DB", str(LEGACY) + ".sqlite3"))

SCHEMA = """
CREATE TABLE IF NOT EXISTS records(
 id TEXT PRIMARY KEY, kind TEXT, stamp TEXT, endpoint TEXT, summary TEXT, detail TEXT
);
CREATE INDEX IF NOT EXISTS recent ON records(kind,stamp DESC);
CREATE INDEX IF NOT EXISTS by_endpoint ON records(kind,endpoint,stamp DESC);
CREATE TABLE IF NOT EXISTS imports(path TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY,day TEXT,amount REAL);
CREATE INDEX IF NOT EXISTS by_day ON ledger(day);
CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,config TEXT);
CREATE TABLE IF NOT EXISTS samples(id INTEGER PRIMARY KEY, task TEXT,at REAL,endpoint TEXT,model TEXT,ok INTEGER,ttft REAL,tps REAL,error TEXT,notice TEXT);
CREATE INDEX IF NOT EXISTS monitor_time ON samples(at);
CREATE INDEX IF NOT EXISTS monitor_task ON samples(task,at);
CREATE TABLE IF NOT EXISTS checks(endpoint TEXT,model TEXT,kind TEXT,at REAL,data TEXT,PRIMARY KEY(endpoint,model,kind));
"""
_ready = set()


def encode(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def _insert(db, kind, item):
    r = dict(item)
    detail = r.pop("results", None)
    stamp = (r.get("meta") or {}).get("time") or r.get("time") or ""
    db.execute(
        "INSERT OR IGNORE INTO records VALUES(?,?,?,?,?,?)",
        (r["id"], kind, stamp, r.get("endpoint"), encode(r), encode(detail) if detail else None),
    )


@contextmanager
def database():
    HISTORY_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not HISTORY_PATH.exists():
        HISTORY_PATH.touch(mode=0o600, exist_ok=True)
    db = sqlite3.connect(HISTORY_PATH, timeout=15)
    db.row_factory = sqlite3.Row
    try:
        key = (HISTORY_PATH, HISTORY_PATH.stat().st_ino)
        if key not in _ready:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript(SCHEMA)
            with db:
                db.execute("BEGIN IMMEDIATE")
                for kind, path in (("run", LEGACY), ("ping", PING_HISTORY_PATH)):
                    if not path.exists() or path.resolve() == HISTORY_PATH.resolve():
                        continue
                    if not db.execute("INSERT OR IGNORE INTO imports VALUES(?)", (str(path.resolve()),)).rowcount:
                        continue
                    with path.open(encoding="utf8") as f:
                        for line in f:
                            try:
                                rec = json.loads(line)
                                if isinstance(rec, dict) and rec.get("id"):
                                    _insert(db, kind, rec)
                            except (ValueError, TypeError, AttributeError):
                                continue
            _ready.add(key)
        with db:
            yield db
    finally:
        db.close()


def save_run(meta, summaries, results=None):
    rid = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:10]
    rec = {"id": rid, "meta": meta, "summaries": summaries}
    if results:
        rec["results"] = [
            dict(r, text=(r.get("text") or "")[:400] if meta.get("save_text", True) else "")
            for r in results
            if not r.get("warmup")
        ]
    with database() as db:
        _insert(db, "run", rec)
    return rid


def _decode(row):
    rec = json.loads(row["summary"])
    if "detail" in row.keys() and row["detail"]:
        rec["results"] = json.loads(row["detail"])
    return rec


def load_runs(last=None, *, offset=0, summary=False, filters=None):
    fields = "summary" if summary else "summary,detail"
    sql = "SELECT " + fields + " FROM records WHERE kind='run'"
    args = []
    f = filters or {}
    for k, op in (("from", ">="), ("to", "<=")):
        if f.get(k):
            sql += " AND stamp " + op + " ?"
            args.append(f[k] + (" 23:59:59" if k == "to" else ""))
    if f.get("q"):
        sql += " AND instr(lower(summary),lower(?))>0"
        args.append(f["q"])
    for k in ("preset", "tag", "favorite"):
        if f.get(k):
            sql += " AND json_extract(summary,'$.meta." + k + "')=?"
            args.append(1 if k == "favorite" else f[k])
    keys = [k for k in ("target", "model", "provider") if f.get(k)]
    if keys:
        clauses = ["json_extract(value,'$." + k + "')=?" for k in keys]
        sql += (
            " AND EXISTS(SELECT 1 FROM json_each(records.summary,'$.summaries') WHERE "
            + " AND ".join(clauses)
            + ")"
        )
        args.extend(f[k] for k in keys)
    with database() as db:
        rows = db.execute(sql + " ORDER BY stamp DESC,rowid DESC LIMIT ? OFFSET ?", (*args, last or -1, offset))
        return [_decode(r) for r in rows][::-1]


def find_run(run_id):
    with database() as db:
        row = db.execute("SELECT * FROM records WHERE kind='run' AND id=?", (run_id,)).fetchone()
        if not row and run_id:
            row = db.execute(
                "SELECT * FROM records WHERE kind='run' AND substr(id,1,?)=? ORDER BY stamp DESC",
                (len(run_id), run_id),
            ).fetchone()
        return _decode(row) if row else None


def annotate(rid, changes):
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT summary FROM records WHERE kind='run' AND id=?", (rid,)).fetchone()
        if not row:
            raise ValueError("记录不存在")
        data = _decode(row)
        for key in ("favorite", "note"):
            if key in changes:
                data["meta"][key] = bool(changes[key]) if key == "favorite" else str(changes[key])[:1000]
        if "billed_usd" in changes:
            value = changes["billed_usd"]
            if value is None:
                data["meta"].pop("billed_usd", None)
            elif float(value) >= 0:
                data["meta"]["billed_usd"] = float(value)
            else:
                raise ValueError("费用不能为负")
        db.execute("UPDATE records SET summary=? WHERE id=?", (encode(data), rid))
        return data


def clear():
    with database() as db:
        db.execute("DELETE FROM records WHERE kind='run'")


def delete_run(run_id):
    with database() as db:
        return bool(db.execute("DELETE FROM records WHERE kind='run' AND id=?", (run_id,)).rowcount)


def save_ping(rec):
    with database() as db:
        _insert(db, "ping", rec)
    return rec["id"]


def load_pings(endpoint=None, last=None):
    with database() as db:
        return [
            _decode(r)
            for r in db.execute(
                "SELECT summary FROM records WHERE kind='ping' AND (? IS NULL OR endpoint=?) ORDER BY stamp DESC,rowid DESC LIMIT ?",
                (endpoint, endpoint, last or -1),
            )
        ][::-1]


def delete_ping(ping_id):
    with database() as db:
        return bool(db.execute("DELETE FROM records WHERE kind='ping' AND id=?", (ping_id,)).rowcount)


def clear_pings(endpoint=None):
    with database() as db:
        return db.execute(
            "DELETE FROM records WHERE kind='ping' AND (? IS NULL OR endpoint=?)", (endpoint, endpoint)
        ).rowcount


def retain(days):
    if days <= 0:
        return
    cut = time.time() - 86400 * days
    with database() as db:
        db.execute(
            "DELETE FROM records WHERE stamp<>'' AND stamp<? AND coalesce(json_extract(summary,'$.meta.favorite'),0)=0",
            (time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(cut)),),
        )
        db.execute("DELETE FROM samples WHERE at<?", (cut,))
        db.execute("DELETE FROM checks WHERE at<?", (cut,))
        db.execute("DELETE FROM ledger WHERE day<?", (time.strftime("%Y-%m-%d", time.localtime(cut)),))


def make_ping_record(
    endpoint: str, url: str, rows: List[Dict[str, Any]], source: str = "cli", proxy: Optional[str] = None
) -> Dict[str, Any]:
    oks = [r for r in rows if not r.get("error")]

    def avg(k: str) -> float:
        vals = [r[k] for r in oks if r.get(k, 0) > 0]
        return round(sum(vals) / len(vals), 4) if vals else 0.0

    return {
        "id": time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:4],
        "time": time.strftime("%Y-%m-%d %H:%M:%S"),
        "endpoint": endpoint,
        "url": url,
        "host": rows[0].get("host", "") if rows else "",
        "ip": next((r.get("ip") for r in rows if r.get("ip")), ""),
        "source": source,
        "proxy": "configured" if proxy else None,
        "n": len(rows),
        "ok": len(oks),
        "avg": {k: avg(k) for k in ("dns", "tcp", "tls", "http")},
        "http_max": round(max([r.get("http", 0) for r in oks] or [0]), 4),
        "status": next((r.get("status") for r in oks if r.get("status")), 0),
        "server": next((r.get("server") for r in rows if r.get("server")), ""),
        "error": next((r.get("error") for r in rows if r.get("error")), ""),
        "rows": [{k: r.get(k) for k in ("ip", "dns", "tcp", "tls", "http", "status", "error")} for r in rows],
    }

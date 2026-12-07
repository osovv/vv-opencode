#!/usr/bin/env python3
"""List project-local OpenCode V2 episodes without exporting message or tool payloads."""
import argparse
from datetime import date, datetime, time, timedelta, timezone
from functools import lru_cache
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys


def tracked_files(root):
    p = subprocess.run(["git", "-C", str(root), "ls-files", "-z", "--cached"],
                       capture_output=True, check=True)
    return set(os.fsdecode(p.stdout).rstrip("\0").split("\0")) - {""}


def sessions(db, root, start, end, excluded):
    # A shared project_id alone also matches sibling worktrees. Only follow
    # children from a root launched in the requested directory, in that project.
    @lru_cache(maxsize=1024)
    def canonical_dir(path):
        if isinstance(path, str) and os.path.isabs(path) and "\0" not in path:
            return os.path.realpath(path)
        return None

    db.create_function("canonical_dir", 1, canonical_dir)
    rows = db.execute("""
        WITH RECURSIVE tree(id, parent_id, project_id, directory, updated) AS (
          SELECT id,parent_id,project_id,directory,time_updated FROM session_v2
          WHERE parent_id IS NULL AND time_created<? AND canonical_dir(directory)=?
          UNION
          SELECT s.id,s.parent_id,s.project_id,s.directory,s.time_updated FROM session_v2 s
          JOIN tree t ON s.parent_id=t.id AND
            (s.project_id=t.project_id OR
             (s.project_id IS NULL AND t.project_id IS NULL AND
              canonical_dir(s.directory)=canonical_dir(t.directory)))
          WHERE s.time_created<?
        ) SELECT * FROM tree ORDER BY id
    """, (end, str(root), end)).fetchall()
    parents = {r["id"]: r["parent_id"] for r in rows}

    def eligible(sid):
        while sid in parents and sid not in excluded:
            sid = parents[sid]
        return sid not in excluded

    return [r for r in rows if r["updated"] >= start and eligible(r["id"])]


def user_signal(text):
    # Hints for selecting episodes, never a diagnosis or a reconstructed prompt.
    text = text.casefold()
    labels = []
    for label, pattern in (
        ("possible-correction", r"\binstead\b|\bi meant\b|\bневерно\b|\bимел[аи]? в виду\b|\bне так\b"),
        ("review", r"\breview(?:s|ed|ing)?\b|ревью|аудит"),
        ("repair", r"\bfix(?:es|ed|ing)?\b|\bbugs?\b|исправ|почин"),
        ("documentation", r"\bdocs?\b|инструкци|документаци|agents\.md"),
        ("tests", r"\btest(?:s|ed|ing)?\b|тест"),
    ):
        if re.search(pattern, text):
            labels.append(label)
    return labels


def safe_tool(part, root, cwd, tracked):
    state = part.get("state")
    state = state if isinstance(state, dict) else {}
    name = part.get("name") or part.get("tool")
    tools = ("read", "glob", "grep", "edit", "write", "patch", "apply_patch",
             "shell", "bash", "skill", "execute", "subagent", "question")
    event = {"kind": "tool", "tool": name if name in tools else "other"}
    status = state.get("status", part.get("status"))
    event["status"] = status if status in ("error", "completed", "pending", "running") else "unknown"
    args = state.get("input", part.get("input"))
    if not isinstance(args, dict):
        return event
    if name in ("read", "edit", "write"):
        path = args.get("path") or args.get("filePath")
        if isinstance(path, str) and "\0" not in path:
            # Only display names already present in Git, not arbitrary strings
            # from historical inputs or paths to files outside the checkout.
            absolute = os.path.normpath(os.path.join(cwd, path))
            rel = os.path.relpath(os.path.join(os.path.realpath(os.path.dirname(absolute)),
                                               os.path.basename(absolute)), root)
            if rel in tracked:
                event["file"] = rel
                if name == "read":
                    for k in ("offset", "limit"):
                        if type(args.get(k)) is int:
                            event[k] = args[k]
    if name == "skill":
        skill = args.get("id") or args.get("name")
        if isinstance(skill, str) and re.fullmatch(r"[a-z0-9][a-z0-9-]*", skill) and any(
            path.endswith(f"/{skill}/SKILL.md") for path in tracked
        ):
            event["skill"] = skill
    return event


def events(db, row, root, tracked, start, end, tables):
    sid = row["id"]
    result, seen = [], set()
    missing_identity = 0

    def record(raw):
        if isinstance(raw, (str, bytes)):
            value = json.loads(raw)
            if isinstance(value, dict):
                return value
        raise ValueError("unsupported history record: expected a JSON object")

    def tool(part, when):
        nonlocal missing_identity
        key = part.get("id") or part.get("callID")
        if not isinstance(key, str):
            key = None
        if key and key in seen:
            return
        if key:
            seen.add(key)
        else:
            missing_identity += 1
        result.append((when, safe_tool(part, root, row["directory"] or str(root), tracked)))

    for msg in db.execute("""
        SELECT type,data,time_created FROM session_message
        WHERE session_id=? AND time_created>=? AND time_created<? AND type IN ('user','assistant')
        ORDER BY time_created,seq
    """, (sid, start, end)):
        data = record(msg["data"])
        when = msg["time_created"]
        if msg["type"] == "user":
            text = data.get("text", "")
            text = text if isinstance(text, str) else ""
            mentioned = set(re.findall(r"[\w./-]+", text)) & tracked
            result.append((when, {"kind": "user-turn", "hints": user_signal(text),
                                  "mentioned_files": sorted(mentioned)}))
        else:
            parts = data.get("content") or []
            if not isinstance(parts, list):
                raise ValueError("unsupported assistant content: expected a list of parts")
            for part in parts:
                if isinstance(part, dict) and part.get("type") == "tool":
                    tool(part, when)
    if "session_part" in tables:
        for part in db.execute("""
            SELECT data,time_created FROM session_part
            WHERE session_id=? AND type='tool' AND time_created>=? AND time_created<?
            ORDER BY time_created,message_id,ordinal
        """, (sid, start, end)):
            tool(record(part["data"]), part["time_created"])
    result.sort(key=lambda pair: pair[0])
    return [{"seq": i, "at_ms": t, **e} for i, (t, e) in enumerate(result, 1)], missing_identity


def report(args):
    root = args.project.expanduser().resolve(strict=True)
    tracked = tracked_files(root)
    today = datetime.now(timezone.utc).date()
    until = args.until or today
    since = args.since or until - timedelta(days=6)
    if since > until or args.page_size < 1 or args.offset < 0:
        raise ValueError("invalid interval or pagination")
    def midnight(day):
        return int(datetime.combine(day, time.min, timezone.utc).timestamp() * 1000)
    start = midnight(since)
    cutoff = args.before_ms if args.before_ms is not None else int(datetime.now(timezone.utc).timestamp() * 1000)
    end = min(cutoff, midnight(until + timedelta(days=1)))
    payload = {"project": str(root), "since_utc": str(since), "until_utc": str(until),
               "scope": "exact root session directory plus same-project descendants; events in UTC interval",
               "before_ms": end,
               "source": "OpenCode V2 user turns and tool metadata; automatic context delivery is not observed"}
    excluded = set(args.exclude_session)
    if os.environ.get("OPENCODE_SESSION_ID"):
        excluded.add(os.environ["OPENCODE_SESSION_ID"])
    with sqlite3.connect(args.db.expanduser().resolve().as_uri() + "?mode=ro", uri=True) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA query_only=ON")
        db.execute("BEGIN")
        tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not {"session_v2", "session_message"} <= tables:
            raise ValueError("unsupported schema: session_v2 and session_message required")
        rows = sessions(db, root, start, end, excluded)
        payload.update(sessions_matched=len(rows), excluded_sessions=sorted(excluded),
                       tool_stores=["inline"] + (["session_part"] if "session_part" in tables else []),
                       legacy_tables_not_analyzed=bool(tables & {"part", "session"}))
        if args.session:
            rows = [r for r in rows if r["id"] == args.session]
            if not rows:
                raise ValueError("session outside selected history scope or interval")
            seq, missing = events(db, rows[0], root, tracked, start, end, tables)
            items = seq
            payload.update(session=args.session, missing_call_ids=missing)
        else:
            items = [{"session": r["id"], "parent": r["parent_id"]} for r in rows]
        stop = args.offset + args.page_size
        payload.update(total=len(items), offset=args.offset, next_offset=stop if stop < len(items) else None,
                       items=items[args.offset:stop])
    return payload


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", required=True, type=Path, help="original Git checkout used for history")
    parser.add_argument("--db", required=True, type=Path, help="local OpenCode database")
    parser.add_argument("--since", type=date.fromisoformat)
    parser.add_argument("--until", type=date.fromisoformat)
    parser.add_argument("--before-ms", type=int, help="reuse the index cutoff when paging live history")
    parser.add_argument("--exclude-session", action="append", default=[])
    parser.add_argument("--session", help="show ordered events of one matched session")
    parser.add_argument("--offset", type=int, default=0)
    parser.add_argument("--page-size", type=int, default=100)
    try:
        print(json.dumps(report(parser.parse_args()), ensure_ascii=True))
    except (OSError, sqlite3.Error, ValueError, subprocess.SubprocessError) as error:
        print(f"History unavailable: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

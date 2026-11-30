#!/usr/bin/env python3
"""Generate a maintainable function inventory and a PDF-friendly roff report."""

from __future__ import annotations

import ast
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
OUT_MD = ROOT / "docs" / "Muify_Function_Reference.md"

SOURCE_DIRS = (ROOT / "backend", ROOT / "frontend" / "src", ROOT / "scripts", ROOT / "tests", ROOT / "frontend" / "tests")

MODULE_PURPOSES = {
    "main.py": "Application bootstrap, lifespan management, static assets, SPA fallback, and global error handling.",
    "routes.py": "Authenticated user-facing HTTP API for authentication, library, playback, downloads, playlists, search, and account actions.",
    "admin_api.py": "Administrator HTTP API for settings, analytics, library operations, jobs, storage, users, backups, and diagnostics.",
    "subscription_api.py": "Subscription and membership endpoints for requests, approvals, grants, revocations, notifications, and history.",
    "library.py": "Domain services for tracks, library membership, downloads, playlists, favourites, history, quotas, and storage summaries.",
    "search.py": "Local library search plus normalized, cached external YouTube Music catalogue search.",
    "worker.py": "Background download/conversion worker coordination, claiming, retries, progress, and recovery.",
    "conversions.py": "Audio conversion and media validation using ffmpeg/ffprobe.",
    "youtube.py": "yt-dlp acquisition and metadata/artwork handling for YouTube targets.",
    "security.py": "Password hashing, sessions, CSRF, signed audio URLs, URL validation, and security-related helpers.",
    "admin_auth.py": "Administrator authentication and authorization dependencies.",
    "admin_limits.py": "Database-backed operational limits, admission checks, and rate-limit helpers.",
    "admin_ops.py": "Administrative maintenance operations such as backups, restore guards, storage and worker controls.",
    "admin_settings.py": "Typed admin setting specifications, validation, persistence, and audit records.",
    "admin_models.py": "SQLAlchemy models for administrative configuration, audit, notifications, and operational records.",
    "subscription_models.py": "SQLAlchemy models for memberships, requests, notifications, and membership history.",
    "subscriptions.py": "Membership business rules, state transitions, limits, expiration, and notification behavior.",
    "models.py": "Core SQLAlchemy models for users, sessions, tracks, jobs, playlists, favourites, history, and settings.",
    "db.py": "Database engine/session setup and request-scoped database dependency.",
    "config.py": "Environment-driven paths, limits, secrets, and runtime configuration.",
    "migrate.py": "Legacy library/schema migration and one-time import behavior.",
    "storage_scan.py": "Filesystem scan and reconciliation for audio/artwork storage.",
    "deletion.py": "Safe account and content deletion with related-record cleanup.",
    "bandwidth.py": "Aggregate and per-request bandwidth pacing.",
    "compression.py": "Response compression helpers and content negotiation.",
    "runtime_lock.py": "Process/runtime locking to prevent conflicting maintenance operations.",
    "totp.py": "Time-based one-time-password enrollment, verification, and replay protection.",
    "updates.py": "Application update/revision checks and update-notification support.",
    "worker_health.py": "Worker heartbeat persistence and health/status reporting.",
    "app.js": "Frontend application bootstrap and global client runtime wiring.",
    "api.ts": "Typed-ish browser API client and normalized API errors.",
    "cache.ts": "Client query cache, invalidation, prefetching, and deduplicated requests.",
    "player.ts": "Global audio-player state and playback controls.",
    "offline.ts": "Device-side track persistence and local audio URL management.",
    "session.ts": "Browser session persistence and authentication state helpers.",
    "premium.ts": "Premium/membership client state and access helpers.",
    "useCachedQuery.ts": "React hook adapter for the client query cache.",
    "format.ts": "Display formatting helpers for durations, sizes, dates, and labels.",
    "nav.ts": "Navigation URL and mobile keyboard/layout helpers.",
}


def line_of(node: ast.AST) -> int:
    return int(getattr(node, "lineno", 1))


def py_signature(node: ast.FunctionDef | ast.AsyncFunctionDef) -> str:
    try:
        return ast.unparse(node.args)
    except Exception:
        return "…"


def call_names(node: ast.AST) -> list[str]:
    names: list[str] = []
    for child in ast.walk(node):
        if isinstance(child, ast.Call):
            fn = child.func
            if isinstance(fn, ast.Name):
                names.append(fn.id)
            elif isinstance(fn, ast.Attribute):
                names.append(fn.attr)
    return list(dict.fromkeys(names))[:8]


def py_summary(node: ast.FunctionDef | ast.AsyncFunctionDef) -> str:
    doc = ast.get_docstring(node)
    if doc:
        return " ".join(doc.split())
    calls = call_names(node)
    actions = []
    if any(isinstance(n, (ast.Yield, ast.YieldFrom)) for n in ast.walk(node)):
        actions.append("streams or yields values")
    if any(isinstance(n, ast.Return) and n.value is not None for n in ast.walk(node)):
        actions.append("returns a computed result")
    if any(isinstance(n, ast.Await) for n in ast.walk(node)):
        actions.append("performs asynchronous work")
    if calls:
        actions.append("uses " + ", ".join(calls))
    if not actions:
        actions.append("implements the behavior in its enclosing module")
    return "; ".join(actions).capitalize() + "."


def python_entries(path: Path) -> list[dict[str, str]]:
    try:
        tree = ast.parse(path.read_text(encoding="utf-8"))
    except SyntaxError:
        return []
    entries = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            prefix = "async " if isinstance(node, ast.AsyncFunctionDef) else ""
            entries.append({"name": node.name, "signature": f"{prefix}{node.name}({py_signature(node)})", "line": str(line_of(node)), "summary": py_summary(node), "kind": "Python"})
    return sorted(entries, key=lambda item: int(item["line"]))


FUNCTION_RE = re.compile(r"(?m)^\s*(?:(?:export|default|async|public|private|protected|static|function)\s+)*(?:function\s+)?([A-Za-z_$][\w$]*)\s*(?:=\s*)?(?:async\s*)?\(([^\n()]*)\)\s*(?::[^={\n]+)?\s*=>|(?:function\s+)?([A-Za-z_$][\w$]*)\s*\(([^\n()]*)\)\s*(?::[^ {\n]+)?\s*\{")


def ts_entries(path: Path) -> list[dict[str, str]]:
    text = path.read_text(encoding="utf-8")
    entries = []
    for match in FUNCTION_RE.finditer(text):
        name = match.group(1) or match.group(3)
        args = match.group(2) if match.group(1) else match.group(4)
        line = text.count("\n", 0, match.start()) + 1
        after = text[match.end():]
        snippet = " ".join(after.split("\n", 8)[:8]).strip()
        calls = re.findall(r"\b([A-Za-z_$][\w$]*)\s*\(", snippet)
        calls = [call for call in dict.fromkeys(calls) if call not in {"if", "for", "return", "catch", "switch"}][:6]
        summary = "Implements the component or utility behavior in this module"
        if calls:
            summary += "; invokes " + ", ".join(calls)
        summary += "."
        entries.append({"name": name, "signature": f"{name}({args.strip()})", "line": str(line), "summary": summary, "kind": "TypeScript/React"})
    return sorted(entries, key=lambda item: int(item["line"]))


def files() -> list[Path]:
    found = []
    for directory in SOURCE_DIRS:
        if directory.exists():
            found.extend(path for path in directory.rglob("*") if path.is_file() and path.suffix in {".py", ".ts", ".tsx", ".js", ".mjs", ".sh"} and "__pycache__" not in path.parts)
    return sorted(set(found))


def collect() -> list[tuple[Path, list[dict[str, str]]]]:
    result = []
    for path in files():
        entries = python_entries(path) if path.suffix == ".py" else ts_entries(path) if path.suffix in {".ts", ".tsx", ".js", ".mjs"} else []
        result.append((path, entries))
    return result


def rel(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


def render_markdown(collected: list[tuple[Path, list[dict[str, str]]]]) -> str:
    total = sum(len(entries) for _, entries in collected)
    lines = ["# Muify Function Reference", "", "Generated from the maintained Muify source tree. Generated frontend `dist/` bundles, caches, and binary assets are excluded; source tests are included so the behavior contract is visible.", "", f"**Coverage:** {len(collected)} source files, {total} discovered functions.", "", "## System overview", "", "Muify is a private music streaming application. The FastAPI/SQLAlchemy backend owns authentication, memberships, search, library state, downloads, conversion, storage, and administration. The React/Vite frontend consumes those APIs, manages playback and offline tracks, and exposes user/admin screens. Background workers claim download jobs and convert media while SQLite coordinates operational state.", "", "## Reading this reference", "", "Each entry gives the symbol, source location, and an implementation-oriented summary. Summaries are derived from the function body and neighboring module responsibilities; the source remains authoritative for exact branching and edge cases. Classes and data models are listed as containers, while their methods appear as functions below.", ""]
    for path, entries in collected:
        lines += [f"## `{rel(path)}`", "", MODULE_PURPOSES.get(path.name, "Source module containing application, test, or deployment behavior."), ""]
        if not entries:
            lines += ["No function definitions detected; this file contains declarations, configuration, markup, or shell commands.", ""]
            continue
        for entry in entries:
            lines += [f"### `{entry['name']}` — line {entry['line']}", "", f"**Signature:** `{entry['signature']}`  ", f"**Kind:** {entry['kind']}  ", f"**Work:** {entry['summary']}", ""]
    return "\n".join(lines) + "\n"


def roff_escape(value: str) -> str:
    value = value.replace("\\", "\\e").replace("\u2014", "--").replace("\u2013", "-").replace("\u2019", "'").replace("\u2018", "'").replace("\u201c", '"').replace("\u201d", '"').replace("\u2026", "...")
    return value.replace(".", "\\&.") if value.startswith(".") else value


def render_roff(markdown: str) -> str:
    out = [".TL", "Muify Function Reference", ".AU", "Generated source documentation", ".AB", "This reference inventories functions in the maintained backend, frontend source, deployment scripts, and tests. Generated bundles and binary assets are excluded.", ".AE", ".PP"]
    for raw in markdown.splitlines():
        if raw.startswith("# "):
            out += [".NH 1", roff_escape(raw[2:])]
        elif raw.startswith("## "):
            out += [".NH 2", roff_escape(raw[3:].replace("`", ""))]
        elif raw.startswith("### "):
            out += [".NH 3", roff_escape(raw[4:].replace("`", ""))]
        elif raw.startswith("**Signature:**"):
            out += [".IP", "Signature: " + roff_escape(raw.split("`", 2)[1] if "`" in raw else raw)]
        elif raw.startswith("**Kind:**") or raw.startswith("**Work:**") or raw.startswith("**Coverage:**"):
            out += [".PP", roff_escape(raw.replace("**", "").replace("`", ""))]
        elif raw and not raw.startswith("*") and not raw.startswith("**"):
            out += [".PP", roff_escape(raw.replace("`", ""))]
    return "\n".join(out) + "\n"


def render_pdf(markdown: str) -> bytes:
    """Create a simple searchable PDF using only the Python standard library."""
    lines: list[str] = []
    for raw in markdown.splitlines():
        text = raw.replace("`", "").replace("**", "")
        if text.startswith("# "):
            lines += ["", text[2:].upper(), ""]
        elif text.startswith("## "):
            lines += ["", text[3:], ""]
        elif text.startswith("### "):
            lines += [text[4:]]
        elif text:
            lines.append(text)
        else:
            lines.append("")
    wrapped: list[str] = []
    for line in lines:
        while len(line) > 105:
            cut = line.rfind(" ", 0, 105)
            cut = cut if cut > 20 else 105
            wrapped.append(line[:cut])
            line = line[cut:].lstrip()
        wrapped.append(line)
    page_lines = 52
    pages = [wrapped[index:index + page_lines] for index in range(0, len(wrapped), page_lines)] or [[""]]
    objects: list[bytes] = []

    def add(value: str | bytes) -> int:
        objects.append(value.encode("latin-1") if isinstance(value, str) else value)
        return len(objects)

    catalog = add("<< /Type /Catalog /Pages 2 0 R >>")
    pages_object = add(b"")
    font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    page_ids: list[int] = []
    for page in pages:
        commands = ["BT", "/F1 9 Tf", "42 760 Td", "11 TL"]
        for line in page:
            safe = line.encode("latin-1", "replace").decode("latin-1").replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            commands.append(f"({safe}) Tj T*" if safe else "T*")
        commands.append("ET")
        stream = "\n".join(commands).encode("latin-1")
        stream_id = add(f"<< /Length {len(stream)} >>\nstream\n".encode("latin-1") + stream + b"\nendstream")
        page_id = add(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 {font} 0 R >> >> /Contents {stream_id} 0 R >>")
        page_ids.append(page_id)
    objects[pages_object - 1] = f"<< /Type /Pages /Kids [{' '.join(f'{page_id} 0 R' for page_id in page_ids)}] /Count {len(page_ids)} >>".encode("latin-1")
    output = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for index, obj in enumerate(objects, 1):
        offsets.append(len(output))
        output += f"{index} 0 obj\n".encode("latin-1") + obj + b"\nendobj\n"
    xref = len(output)
    output += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("latin-1")
    for offset in offsets[1:]:
        output += f"{offset:010d} 00000 n \n".encode("latin-1")
    output += f"trailer\n<< /Size {len(objects) + 1} /Root {catalog} 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode("latin-1")
    return bytes(output)


def main() -> None:
    collected = collect()
    markdown = render_markdown(collected)
    OUT_MD.write_text(markdown, encoding="utf-8")
    print(f"Generated {OUT_MD} ({sum(len(e) for _, e in collected)} functions).")


if __name__ == "__main__":
    main()

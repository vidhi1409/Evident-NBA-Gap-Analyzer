"""ERP REST connector: SSRF-safe read-only sync with pagination, incremental mode and logs.

The connector never writes to the ERP. It fetches JSON records with GET requests, validates
the target URL against private/internal network ranges, produces a preview import, and leaves
commit to an authorised administrator.
"""
from __future__ import annotations

import ipaddress
import json
import socket
from urllib.parse import urlparse

import httpx
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import ErpConnection, ErpSyncLog, User, now_iso
from . import log_audit
from .engine import ERP_ENTITIES, auto_map, decrypt_secret, preview_import


class ErpSyncError(Exception):
    pass


def validate_erp_url(url: str, allow_private: bool | None = None) -> tuple[bool, str]:
    """Validate an ERP endpoint URL and restrict internal/private network targets (SSRF protection)."""
    if allow_private is None:
        allow_private = bool(get_settings().erp_allow_private_hosts)
    try:
        parsed = urlparse(url)
    except Exception:
        return False, "URL could not be parsed."
    if parsed.scheme not in ("http", "https"):
        return False, "Only http:// and https:// ERP endpoints are allowed."
    if parsed.username or parsed.password:
        return False, "Credentials in the URL are not allowed. Store the API key separately."
    host = parsed.hostname
    if not host:
        return False, "ERP endpoint URL has no host name."
    try:
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
    except ValueError:
        return False, "ERP endpoint URL has an invalid port."
    try:
        addrinfo = socket.getaddrinfo(host, port, proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        return False, f"Host '{host}' could not be resolved."
    except Exception as exc:
        return False, f"Host '{host}' could not be checked: {exc.__class__.__name__}."
    for info in addrinfo:
        ip_str = info[4][0]
        try:
            ip = ipaddress.ip_address(ip_str.split("%")[0])
        except ValueError:
            continue
        if ip.version == 6 and ip.ipv4_mapped:
            ip = ip.ipv4_mapped
        blocked = (
            ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved
            or ip.is_multicast or ip.is_unspecified
        )
        if blocked and not allow_private:
            return False, (
                f"Target address {ip_str} for host '{host}' is a private/internal network address. "
                "ERP connectors are blocked from internal networks to prevent server-side request forgery. "
                "Only an administrator may explicitly allow private test hosts for an isolated test service."
            )
    return True, ""


def _dig(data, path: str):
    if not path:
        return data
    cur = data
    for part in path.split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


def _stringify_record(rec: dict) -> dict:
    out = {}
    for k, v in rec.items():
        if v is None:
            out[str(k)] = ""
        elif isinstance(v, (dict, list)):
            out[str(k)] = json.dumps(v, ensure_ascii=False)
        else:
            out[str(k)] = str(v).strip()
    return out


def _extract_item_list(payload, items_path: str) -> list:
    if items_path:
        val = _dig(payload, items_path)
    elif isinstance(payload, list):
        val = payload
    elif isinstance(payload, dict):
        val = None
        for key in ("data", "items", "records", "results", "rows"):
            if isinstance(payload.get(key), list):
                val = payload[key]
                break
    else:
        val = None
    if not isinstance(val, list):
        raise ErpSyncError(
            "ERP response did not contain a record list. Configure pagination.itemsPath to point to the array of records."
        )
    return val


def _sync_out(log: ErpSyncLog) -> dict:
    return {
        "id": log.id, "connectionId": log.connection_id, "entity": log.entity, "status": log.status,
        "mode": log.mode, "pagesFetched": log.pages_fetched, "recordsFetched": log.records_fetched,
        "importId": log.import_id, "watermark": log.watermark, "error": log.error, "params": log.params or {},
        "createdBy": log.created_by, "startedAt": log.started_at, "finishedAt": log.finished_at,
    }


def erp_sync_out(log: ErpSyncLog) -> dict:
    return _sync_out(log)


def _fail_sync(db: Session, log: ErpSyncLog, message: str, actor: User | None = None) -> dict:
    log.status = "failed"
    log.error = message[:600]
    log.finished_at = now_iso()
    log_audit(db, actor, "ERP sync failed", "ERP sync", log.id,
              f"{log.entity} from {log.connection_id or 'n/a'}: {message[:300]}", None)
    db.commit()
    return _sync_out(log)


def validate_erp_mapping(mapping: dict, entity: str, headers: list[str] | None) -> None:
    fields = ERP_ENTITIES[entity]["fields"]
    for field_name, column in mapping.items():
        if field_name not in fields:
            raise ValueError(f"Mapping field '{field_name}' is not a valid {entity} field.")
        if headers is not None and column not in headers:
            raise ValueError(f"Mapping column '{column}' was not returned by the ERP endpoint.")


def run_erp_sync(db: Session, sync_id: str, actor: User | None = None) -> dict:
    """Execute an ERP read-only REST sync: paginated fetch -> preview import (never auto-commit)."""
    log = db.get(ErpSyncLog, sync_id)
    if not log:
        raise ValueError("ERP sync job not found.")
    log.status = "running"
    log.started_at = now_iso()
    db.commit()
    try:
        conn = db.get(ErpConnection, log.connection_id) if log.connection_id else None
        if not conn:
            return _fail_sync(db, log, "ERP connection not found.", actor)
        if conn.kind != "rest_api":
            return _fail_sync(db, log, "Only REST API connectors can run synchronisation. Use file import for CSV connectors.", actor)
        if log.entity not in ERP_ENTITIES:
            return _fail_sync(db, log, f"Unknown ERP entity '{log.entity}'.", actor)
        cfg = conn.config or {}
        base_url = str(cfg.get("baseUrl", "")).rstrip("/")
        if not base_url:
            return _fail_sync(db, log, "Connection has no baseUrl configured.", actor)
        ok, reason = validate_erp_url(base_url)
        if not ok:
            return _fail_sync(db, log, f"Blocked endpoint: {reason}", actor)
        entity_paths = cfg.get("entityPaths") or {}
        path = str(entity_paths.get(log.entity) or cfg.get("path") or f"/{log.entity}")
        url = base_url + "/" + path.lstrip("/")
        ok, reason = validate_erp_url(url)
        if not ok:
            return _fail_sync(db, log, f"Blocked endpoint: {reason}", actor)
        pag = cfg.get("pagination") or {}
        ptype = str(pag.get("type", "none")).lower()
        if ptype not in ("none", "page", "offset", "cursor"):
            return _fail_sync(db, log, f"Unsupported pagination type '{ptype}'.", actor)
        page_param = str(pag.get("pageParam", "page"))
        size_param = str(pag.get("sizeParam", "page_size"))
        cursor_param = str(pag.get("cursorParam", "cursor"))
        next_cursor_path = str(pag.get("nextCursorPath", "next_cursor"))
        items_path = str(pag.get("itemsPath", cfg.get("itemsPath", "")) or "")
        try:
            page_size = max(1, min(500, int(pag.get("size", 100) or 100)))
            max_pages = max(1, min(100, int(pag.get("maxPages", 20) or 20)))
            max_records = max(1, min(5000, int(pag.get("maxRecords", 3000) or 3000)))
            timeout = max(1, min(60, float(cfg.get("timeoutSeconds", 10) or 10)))
            start_page = max(1, int(pag.get("startPage", 1) or 1))
        except (TypeError, ValueError):
            return _fail_sync(db, log, "Pagination configuration has non-numeric values.", actor)
        inc = cfg.get("incremental") or {}
        params: dict = {}
        if log.mode == "incremental":
            prev = (
                db.query(ErpSyncLog)
                .filter(ErpSyncLog.connection_id == conn.id, ErpSyncLog.entity == log.entity,
                        ErpSyncLog.status == "success", ErpSyncLog.watermark.isnot(None))
                .order_by(ErpSyncLog.finished_at.desc()).first()
            )
            if prev and prev.watermark:
                params[str(inc.get("param", "updated_since"))] = prev.watermark
        headers_req = {"Accept": "application/json"}
        key = decrypt_secret(conn.secret_enc)
        if key:
            headers_req["Authorization"] = f"Bearer {key}"
        mapping = (log.params or {}).get("mapping") or {}
        if mapping:
            try:
                validate_erp_mapping(mapping, log.entity, None)
            except ValueError as exc:
                return _fail_sync(db, log, str(exc), actor)
        raw_records: list[dict] = []
        pages = 0
        cursor = None
        offset = 0
        page = start_page
        watermark = None
        inc_field = str(inc.get("field", "updated_at") or "")
        while pages < max_pages:
            # Cancellation can be requested from another request while this loop runs.
            db.expire_all()
            fresh = db.get(ErpSyncLog, sync_id)
            if fresh is not None and fresh.status == "cancelled":
                log = fresh
                log.finished_at = now_iso()
                log.pages_fetched = pages
                log.records_fetched = len(raw_records)
                log.error = "Cancelled by administrator."
                log_audit(db, actor, "ERP sync cancelled", "ERP sync", log.id,
                          f"Cancelled after {pages} page(s); no import preview was created.", None)
                db.commit()
                return _sync_out(log)
            q = dict(params)
            if ptype == "page":
                q[page_param] = page
                q[size_param] = page_size
            elif ptype == "offset":
                q["offset"] = offset
                q[size_param] = page_size
            elif ptype == "cursor":
                q[size_param] = page_size
                if cursor:
                    q[cursor_param] = cursor
            ok_url, reason = validate_erp_url(url)
            if not ok_url:
                return _fail_sync(db, log, f"Blocked endpoint: {reason}", actor)
            try:
                with httpx.Client(timeout=timeout, follow_redirects=False) as client:
                    resp = client.get(url, params=q, headers=headers_req)
            except Exception as exc:
                return _fail_sync(db, log, f"Request failed on page {pages + 1}: {exc.__class__.__name__}: {str(exc)[:180]}", actor)
            if resp.status_code in (301, 302, 303, 307, 308):
                return _fail_sync(db, log, "ERP endpoint returned a redirect. Redirects are not followed by the connector; update the base URL.", actor)
            if not (200 <= resp.status_code < 300):
                return _fail_sync(db, log, f"ERP endpoint replied HTTP {resp.status_code} on page {pages + 1}.", actor)
            try:
                payload = resp.json()
            except Exception:
                return _fail_sync(db, log, f"ERP endpoint did not return valid JSON on page {pages + 1}.", actor)
            try:
                items = _extract_item_list(payload, items_path)
            except ErpSyncError as exc:
                return _fail_sync(db, log, str(exc), actor)
            pages += 1
            log.pages_fetched = pages
            for item in items:
                if not isinstance(item, dict):
                    continue
                raw_records.append(item)
                if inc_field:
                    val = item.get(inc_field)
                    if val is not None and (watermark is None or str(val) > watermark):
                        watermark = str(val)
            if len(raw_records) > max_records:
                return _fail_sync(db, log, f"Sync exceeded the maximum of {max_records} records. Narrow the entity or pagination scope.", actor)
            if ptype == "none":
                break
            if len(items) < page_size:
                break
            if ptype == "page":
                if page - start_page + 1 >= max_pages:
                    break
                page += 1
            elif ptype == "offset":
                offset += len(items)
            elif ptype == "cursor":
                nxt = _dig(payload, next_cursor_path)
                if not nxt or nxt == cursor:
                    break
                cursor = str(nxt)
        log.pages_fetched = pages
        log.records_fetched = len(raw_records)
        if not raw_records:
            log.status = "success"
            log.finished_at = now_iso()
            log.watermark = watermark
            log_audit(db, actor, "ERP sync completed", "ERP sync", log.id,
                      f"{ERP_ENTITIES[log.entity]['label']}: 0 records returned. No import preview created.", None)
            db.commit()
            return _sync_out(log)
        headers: list[str] = []
        seen_h: set[str] = set()
        for rec in raw_records:
            for k in rec.keys():
                if k not in seen_h:
                    seen_h.add(k)
                    headers.append(k)
        if not mapping:
            mapping = auto_map(headers, log.entity)
            if not mapping:
                return _fail_sync(db, log, f"None of the returned columns could be mapped to {log.entity} fields. Provide an explicit field mapping.", actor)
        try:
            validate_erp_mapping(mapping, log.entity, headers)
        except ValueError as exc:
            return _fail_sync(db, log, str(exc), actor)
        rows = [_stringify_record(r) for r in raw_records]
        try:
            imp = preview_import(db, log.entity, f"{conn.name} REST sync ({log.mode})", headers, rows, mapping, conn.id, log.created_by)
        except ValueError as exc:
            return _fail_sync(db, log, str(exc), actor)
        log.status = "success"
        log.finished_at = now_iso()
        log.import_id = imp.id
        log.watermark = watermark
        log.params = {**(log.params or {}), "mappingUsed": mapping}
        log.error = None
        log_audit(db, actor, "ERP sync completed", "ERP sync", log.id,
                  f"{ERP_ENTITIES[log.entity]['label']}: fetched {len(raw_records)} record(s) over {pages} page(s). "
                  f"Preview {imp.id} created with {imp.valid_rows} valid, {imp.duplicate_rows} duplicate, {imp.error_rows} invalid row(s). Not committed.", None)
        db.commit()
        return _sync_out(log)
    except Exception as exc:
        db.rollback()
        log = db.get(ErpSyncLog, sync_id)
        if log:
            return _fail_sync(db, log, f"Unexpected sync error: {exc.__class__.__name__}: {str(exc)[:200]}", actor)
        raise

"""Private Supabase Storage for deployments with an ephemeral filesystem."""
from __future__ import annotations

import os
import tempfile
from pathlib import Path, PurePosixPath
from urllib.parse import quote, urlsplit

import httpx

from ..config import get_settings

_client = httpx.Client(timeout=httpx.Timeout(120.0, connect=10.0))


class StorageError(RuntimeError):
    pass


def enabled() -> bool:
    return bool(get_settings().supabase_url)


def safe_key(value: str) -> str:
    path = PurePosixPath(value)
    if not path.parts or path.is_absolute() or ".." in path.parts or "\\" in value or ":" in value:
        raise StorageError("Invalid storage object key.")
    return path.as_posix()


def _target(path: str) -> tuple[str, dict[str, str]]:
    settings = get_settings()
    url = urlsplit(settings.supabase_url)
    if url.scheme != "https" or not url.hostname or not url.hostname.endswith(".supabase.co") or url.username or url.password or url.path not in ("", "/") or url.query or url.fragment:
        raise StorageError("Set the HTTPS project URL from the Supabase dashboard.")
    secret = settings.supabase_storage_key
    if not secret:
        raise StorageError("Set the server-side Supabase Storage secret.")
    if secret.startswith("edge_"):
        return f"{settings.supabase_url.rstrip('/')}/functions/v1/evident-storage/{path}", {"x-evident-token": secret}
    headers = {"apikey": secret}
    if not secret.startswith("sb_secret_"):
        headers["Authorization"] = f"Bearer {secret}"
    return f"{settings.supabase_url.rstrip('/')}/storage/v1/{path}", headers


def _check(response: httpx.Response, action: str) -> None:
    if not response.is_success:
        raise StorageError(f"Supabase Storage could not {action} (HTTP {response.status_code}). Check the bucket, credentials, and project limits.")


def ensure_private_bucket() -> None:
    if not enabled():
        return
    bucket = get_settings().supabase_storage_bucket
    url, headers = _target(f"bucket/{quote(bucket, safe='')}")
    try:
        response = _client.get(url, headers=headers)
        if response.status_code == 404:
            base, _ = _target("bucket")
            created = _client.post(base, headers=headers, json={"id": bucket, "name": bucket, "public": False})
            if not created.is_success:
                response = _client.get(url, headers=headers)
                _check(response, "open the private bucket")
            else:
                return
        _check(response, "open the private bucket")
        if response.json().get("public") is not False:
            raise StorageError("The Evident Storage bucket must be private.")
    except httpx.RequestError as exc:
        raise StorageError("Cannot reach Supabase Storage.") from exc


def _object_path(prefix: str, key: str) -> str:
    bucket = quote(get_settings().supabase_storage_bucket, safe="")
    return f"{prefix}/{bucket}/{quote(safe_key(key), safe='/')}"


def upload(key: str, contents: bytes | Path, *, replace: bool = False) -> None:
    url, headers = _target(_object_path("object", key))
    headers["Content-Type"] = "application/octet-stream"
    headers["x-upsert"] = "true" if replace else "false"
    try:
        if isinstance(contents, Path):
            headers["Content-Length"] = str(contents.stat().st_size)
            with contents.open("rb") as stream:
                response = _client.post(url, headers=headers, content=iter(lambda: stream.read(65536), b""))
        else:
            response = _client.post(url, headers=headers, content=contents)
        _check(response, "store the file")
    except httpx.RequestError as exc:
        raise StorageError("Cannot reach Supabase Storage while saving the file.") from exc


def materialize(key: str, path: Path) -> Path | None:
    """Download an object into an atomic local cache entry used for file streaming."""
    if path.is_file():
        return path
    if not enabled():
        return None
    url, headers = _target(_object_path("object/authenticated", key))
    try:
        with _client.stream("GET", url, headers=headers) as response:
            if response.status_code in (400, 404):
                if response.status_code == 404 or response.read().find(b"not_found") >= 0:
                    return None
            _check(response, "read the file")
            path.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as target:
                tmp = Path(target.name)
                try:
                    for chunk in response.iter_bytes():
                        target.write(chunk)
                    target.close()
                    os.replace(tmp, path)
                finally:
                    target.close()
                    tmp.unlink(missing_ok=True)
        return path
    except httpx.RequestError as exc:
        raise StorageError("Cannot reach Supabase Storage while reading the file.") from exc


def remove(key: str) -> None:
    bucket = quote(get_settings().supabase_storage_bucket, safe="")
    url, headers = _target(f"object/{bucket}")
    try:
        response = _client.request("DELETE", url, headers=headers, json={"prefixes": [safe_key(key)]})
        _check(response, "remove the file")
    except httpx.RequestError as exc:
        raise StorageError("Cannot reach Supabase Storage while removing the file.") from exc

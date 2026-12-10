
from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.data_processing.core.settings import Settings
from app.main import create_app


VALID_CSV = (
    b"tanggal,sku,jenis,qty,keterangan\n"
    b"2026-12-01,UREA50KG,restok,10,Restok gudang\n"
)


def _client(tmp_path: Path, **settings_overrides) -> TestClient:
    config = Settings(
        data_processing_api_key="test-internal-key",
        data_processing_work_dir=tmp_path / "stock-import-work",
        **settings_overrides,
    )

    return TestClient(create_app(config))


def test_stock_import_preview_requires_internal_api_key(tmp_path: Path):
    with _client(tmp_path) as client:
        response = client.post(
            "/api/v1/stock-imports/preview",
            files={
                "file": (
                    "stock.csv",
                    VALID_CSV,
                    "text/csv",
                )
            },
        )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "INVALID_INTERNAL_API_KEY"


def test_stock_import_preview_returns_normalized_rows(tmp_path: Path):
    with _client(tmp_path) as client:
        response = client.post(
            "/api/v1/stock-imports/preview",
            headers={"X-Internal-API-Key": "test-internal-key"},
            files={
                "file": (
                    "stock.csv",
                    VALID_CSV,
                    "text/csv",
                )
            },
        )

    assert response.status_code == 200, response.text

    body = response.json()

    assert body["fileName"] == "stock.csv"
    assert body["summary"]["totalRows"] == 1
    assert body["summary"]["rowsWithErrors"] == 0

    assert body["rows"][0]["values"]["sku"] == "UREA50KG"
    assert body["rows"][0]["values"]["tanggal"] == "2026-12-01"
    assert body["rows"][0]["values"]["qty"] == 10


def test_stock_import_rejects_missing_required_columns(tmp_path: Path):
    content = (
        b"tanggal,sku,qty\n"
        b"2026-12-01,UREA50KG,10\n"
    )

    with _client(tmp_path) as client:
        response = client.post(
            "/api/v1/stock-imports/preview",
            headers={"X-Internal-API-Key": "test-internal-key"},
            files={"file": ("incomplete.csv", content, "text/csv")},
        )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "MISSING_REQUIRED_COLUMNS"


def test_stock_import_rejects_unsupported_extension(tmp_path: Path):
    with _client(tmp_path) as client:
        response = client.post(
            "/api/v1/stock-imports/preview",
            headers={"X-Internal-API-Key": "test-internal-key"},
            files={"file": ("stock.txt", b"some data", "text/plain")},
        )

    assert response.status_code == 415
    assert response.json()["error"]["code"] == "UNSUPPORTED_FILE_TYPE"


def test_stock_import_enforces_upload_size_limit(tmp_path: Path):
    with _client(tmp_path, upload_max_bytes=10) as client:
        response = client.post(
            "/api/v1/stock-imports/preview",
            headers={"X-Internal-API-Key": "test-internal-key"},
            files={"file": ("large.csv", b"x" * 30, "text/csv")},
        )

    assert response.status_code == 413
    assert response.json()["error"]["code"] == "UPLOAD_TOO_LARGE"


def test_stock_import_rejects_empty_file(tmp_path: Path):
    with _client(tmp_path) as client:
        response = client.post(
            "/api/v1/stock-imports/preview",
            headers={"X-Internal-API-Key": "test-internal-key"},
            files={"file": ("empty.csv", b"", "text/csv")},
        )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "EMPTY_FILE"

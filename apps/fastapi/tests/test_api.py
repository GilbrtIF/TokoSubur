from __future__ import annotations

from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from fastapi.testclient import TestClient

from app.data_processing.core.settings import Settings
from app.main import create_app


def _client(tmp_path: Path, **settings_overrides) -> TestClient:
    config = Settings(
        data_processing_api_key="test-internal-key",
        data_processing_work_dir=tmp_path / "processing-work",
        **settings_overrides,
    )
    return TestClient(create_app(config))


def test_health_and_readiness_are_available_without_internal_key(tmp_path: Path):
    with _client(tmp_path) as client:
        health = client.get("/health")
        ready = client.get("/ready")

    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert ready.status_code == 200
    assert ready.json()["checks"]["api_key_configured"] is True


def test_processing_requires_internal_api_key(tmp_path: Path, source_bundle_zip: bytes):
    with _client(tmp_path) as client:
        response = client.post(
            "/api/v1/processing/runs",
            files={"file": ("source.zip", source_bundle_zip, "application/zip")},
        )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "INVALID_INTERNAL_API_KEY"


def test_processing_run_returns_summary_and_csv_artifacts(
    tmp_path: Path, source_bundle_zip: bytes
):
    with _client(tmp_path) as client:
        response = client.post(
            "/api/v1/processing/runs",
            headers={"X-Internal-API-Key": "test-internal-key"},
            files={"file": ("tokosubur-raw.zip", source_bundle_zip, "application/zip")},
        )
        assert response.status_code == 201, response.text
        body = response.json()

        assert body["run_id"]
        assert body["summary"]["validation"] == {"total": 27, "passed": 27, "failed": 0}
        assert len(body["tables"]) == 17
        assert "transactions" in body["tables"]

        run_detail = client.get(
            f"/api/v1/processing/runs/{body['run_id']}",
            headers={"X-Internal-API-Key": "test-internal-key"},
        )
        assert run_detail.status_code == 200

        table = client.get(
            body["tables"]["transactions"]["download_url"],
            headers={"X-Internal-API-Key": "test-internal-key"},
        )
        assert table.status_code == 200
        assert table.headers["content-type"].startswith("text/csv")
        assert b"transaction_id" in table.content or b"id_transaksi" in table.content

        artifacts = client.get(
            body["artifacts"]["archive"],
            headers={"X-Internal-API-Key": "test-internal-key"},
        )
        assert artifacts.status_code == 200
        with ZipFile(BytesIO(artifacts.content)) as archive:
            names = set(archive.namelist())
        assert "transactions.csv" in names
        assert "pipeline_summary.json" in names


def test_invalid_zip_is_rejected(tmp_path: Path):
    with _client(tmp_path) as client:
        response = client.post(
            "/api/v1/processing/runs",
            headers={"X-Internal-API-Key": "test-internal-key"},
            files={"file": ("not-a-zip.zip", b"not a zip", "application/zip")},
        )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_ARCHIVE"


def test_archive_path_traversal_is_rejected(tmp_path: Path):
    content = BytesIO()
    with ZipFile(content, "w", compression=ZIP_DEFLATED) as archive:
        archive.writestr("raw/../outside.txt", "should not be extracted")

    with _client(tmp_path) as client:
        response = client.post(
            "/api/v1/processing/runs",
            headers={"X-Internal-API-Key": "test-internal-key"},
            files={"file": ("malicious.zip", content.getvalue(), "application/zip")},
        )

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "UNSAFE_ARCHIVE_PATH"


def test_archive_size_limit_returns_413(tmp_path: Path):
    with _client(tmp_path, upload_max_bytes=10) as client:
        response = client.post(
            "/api/v1/processing/runs",
            headers={"X-Internal-API-Key": "test-internal-key"},
            files={"file": ("large.zip", b"x" * 30, "application/zip")},
        )

    assert response.status_code == 413
    assert response.json()["error"]["code"] == "UPLOAD_TOO_LARGE"


def test_readiness_is_not_ready_without_api_key(tmp_path: Path):
    config = Settings(
        data_processing_api_key="",
        data_processing_work_dir=tmp_path / "processing-work-no-key",
    )
    with TestClient(create_app(config)) as client:
        response = client.get("/ready")

    assert response.status_code == 503
    assert response.json()["checks"]["api_key_configured"] is False


def test_incomplete_source_bundle_returns_actionable_422(tmp_path: Path):
    content = BytesIO()
    with ZipFile(content, "w", compression=ZIP_DEFLATED) as archive:
        archive.writestr("raw/master_produk/master_kategori.csv", "sku,nama\nSKU1,Produk\n")

    with _client(tmp_path) as client:
        response = client.post(
            "/api/v1/processing/runs",
            headers={"X-Internal-API-Key": "test-internal-key"},
            files={"file": ("incomplete.zip", content.getvalue(), "application/zip")},
        )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "SOURCE_LAYOUT_INCOMPLETE"

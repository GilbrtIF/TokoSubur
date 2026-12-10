from __future__ import annotations

import re
from typing import Any
import httpx

from app.config import Settings, get_settings
from app.models.forecast_schema import BackendForecastPayloadItem

MISSING_SKU_PATTERN = re.compile(r"SKU tidak ditemukan:\s*(.+)$", re.IGNORECASE)


class BackendIntegrationError(RuntimeError):
    """Error komunikasi HTTP antara ML Service dan Backend API Express."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class BackendApiClient:
    """
    Klien HTTP asinkron untuk komunikasi ML Service -> Backend Express (apps/api)
    sesuai kontrak bagian 11.b di apps/api/docs/api-contract.md:
    - GET  /api/forecasts/training-dataset
    - POST /api/forecasts/runs
    - POST /api/forecasts/runs/{runId}/items
    - PUT  /api/forecasts/models/{runId}/activate

    Mendukung 3 mode autentikasi ke Backend Express:
    1) Header `X-Service-Key` (dari request header atau `SERVICE_API_KEY` di .env)
    2) Header `Authorization: Bearer <token>` (jika diteruskan dari pemanggil)
    3) Login otomatis ke `POST /api/authentications` memakai `admin_username` & `admin_password`
       (berguna bila rekan Backend belum mengatur `SERVICE_API_KEY` di server).
    """

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    async def resolve_auth_headers(
        self,
        *,
        service_key_override: str | None = None,
        bearer_token: str | None = None,
        admin_username: str | None = None,
        admin_password: str | None = None,
        force_jwt: bool = False,
    ) -> tuple[dict[str, str], str]:
        if bearer_token and bearer_token.strip():
            raw = bearer_token.strip()
            auth_val = raw if raw.lower().startswith("bearer ") else f"Bearer {raw}"
            return (
                {"Authorization": auth_val, "Accept": "application/json, text/csv"},
                "bearer_token",
            )

        if not force_jwt:
            key = (service_key_override or self.settings.service_api_key or "").strip()
            if key:
                return (
                    {"X-Service-Key": key, "Accept": "application/json, text/csv"},
                    "service_key",
                )

        if admin_username and admin_password:
            token = await self._login_admin(admin_username, admin_password)
            return (
                {"Authorization": f"Bearer {token}", "Accept": "application/json, text/csv"},
                "admin_login_jwt",
            )

        raise BackendIntegrationError(
            "Autentikasi ke Backend belum tersedia: atur SERVICE_API_KEY di .env "
            "(sama dengan apps/api/.env), atau kirim header Authorization Bearer token admin, "
            "atau isi admin_username & admin_password pada body request.",
            status_code=401,
        )

    async def _login_admin(self, username: str, password: str) -> str:
        url = f"{self.settings.backend_api_url}/api/authentications"
        try:
            async with httpx.AsyncClient(timeout=self.settings.backend_timeout_seconds) as client:
                resp = await client.post(
                    url,
                    json={"username": username.strip(), "password": password},
                )
        except httpx.RequestError as exc:
            raise BackendIntegrationError(
                f"Tidak dapat menghubungi Backend API di {self.settings.backend_api_url}.",
                status_code=503,
            ) from exc

        if resp.status_code not in (200, 201):
            detail = self._extract_error_message(resp)
            raise BackendIntegrationError(
                f"Login admin fallback ke Backend gagal (HTTP {resp.status_code}): {detail}",
                status_code=401 if resp.status_code == 401 else 502,
            )

        body = resp.json()
        token = (body.get("data") or {}).get("accessToken")
        if not token:
            raise BackendIntegrationError(
                "Backend tidak mengembalikan accessToken saat login admin.",
                status_code=502,
            )
        return str(token)

    async def _fetch_registered_skus_via_jwt(self, auth_headers: dict[str, str]) -> set[str] | None:
        """
        Jika memakai JWT Bearer, ambil daftar seluruh SKU terdaftar di tabel products Backend
        agar SKU model yang belum ada di DB dapat dilewati secara proaktif.
        """
        if "Authorization" not in auth_headers:
            return None

        base_url = self.settings.backend_api_url
        skus: set[str] = set()
        offset = 0
        limit = 200
        try:
            async with httpx.AsyncClient(timeout=self.settings.backend_timeout_seconds) as client:
                while True:
                    resp = await client.get(
                        f"{base_url}/api/products",
                        headers=auth_headers,
                        params={"status": "all", "limit": limit, "offset": offset},
                    )
                    if resp.status_code != 200:
                        return None
                    payload = resp.json()
                    rows = payload.get("data") or []
                    for row in rows:
                        if row.get("sku"):
                            skus.add(str(row["sku"]).upper())
                    total = int((payload.get("meta") or {}).get("total") or len(rows))
                    offset += len(rows)
                    if not rows or offset >= total:
                        break
            return skus if skus else None
        except httpx.RequestError:
            return None

    async def fetch_training_dataset_csv(
        self,
        *,
        dataset_from: str | None = None,
        dataset_to: str | None = None,
        service_key_override: str | None = None,
        bearer_token: str | None = None,
        admin_username: str | None = None,
        admin_password: str | None = None,
    ) -> tuple[str, dict[str, str], str]:
        headers, auth_mode = await self.resolve_auth_headers(
            service_key_override=service_key_override,
            bearer_token=bearer_token,
            admin_username=admin_username,
            admin_password=admin_password,
        )
        params: dict[str, str] = {}
        if dataset_from:
            params["from"] = dataset_from
        if dataset_to:
            params["to"] = dataset_to

        url = f"{self.settings.backend_api_url}/api/forecasts/training-dataset"
        try:
            async with httpx.AsyncClient(timeout=self.settings.backend_timeout_seconds) as client:
                resp = await client.get(url, headers=headers, params=params)

                # Jika X-Service-Key ditolak (mis. SERVICE_API_KEY belum diatur di Backend)
                # dan kredensial admin diberikan, fallback otomatis memakai JWT admin!
                if (
                    resp.status_code == 401
                    and auth_mode == "service_key"
                    and admin_username
                    and admin_password
                ):
                    headers, auth_mode = await self.resolve_auth_headers(
                        admin_username=admin_username,
                        admin_password=admin_password,
                        force_jwt=True,
                    )
                    resp = await client.get(url, headers=headers, params=params)

        except httpx.TimeoutException as exc:
            raise BackendIntegrationError(
                f"Backend API tidak merespons saat mengambil training-dataset ({url}).",
                status_code=504,
            ) from exc
        except httpx.RequestError as exc:
            raise BackendIntegrationError(
                f"Tidak dapat menghubungi Backend API di {self.settings.backend_api_url}. "
                "Pastikan server apps/api sudah berjalan.",
                status_code=503,
            ) from exc

        if resp.status_code != 200:
            detail = self._extract_error_message(resp)
            mapped_status = 401 if resp.status_code in (401, 403) else 502
            raise BackendIntegrationError(
                f"Gagal mengambil training-dataset dari Backend (HTTP {resp.status_code}): {detail}",
                status_code=mapped_status,
            )

        return resp.text, headers, auth_mode

    @staticmethod
    def _parse_missing_skus_from_error(message: str) -> set[str]:
        match = MISSING_SKU_PATTERN.search(message)
        if not match:
            return set()
        raw_part = match.group(1)
        tokens = [tok.strip().upper() for tok in raw_part.split(",")]
        return {tok for tok in tokens if tok and tok != "..."}

    async def push_forecast_run(
        self,
        *,
        run_metadata: dict[str, Any],
        items: list[BackendForecastPayloadItem],
        auth_headers: dict[str, str],
        aktifkan: bool = True,
    ) -> tuple[int, int, bool, list[str]]:
        """
        Kirim metadata model_runs + seluruh item forecasts secara bertahap (chunk <= 3.500 baris).
        Jika ada SKU di artefak model yang belum terdaftar di tabel `products` Backend,
        otomatis menyaring SKU tersebut dan mengulang pengiriman agar sinkronisasi tetap sukses.

        Mengembalikan: (run_id, batches_sent, is_activated, skipped_unregistered_skus)
        """
        headers = {**auth_headers, "Content-Type": "application/json"}
        skipped_skus: set[str] = set()

        # Pre-filter proaktif bila memakai JWT Bearer
        registered_skus = await self._fetch_registered_skus_via_jwt(auth_headers)
        filtered_items = list(items)
        if registered_skus is not None:
            next_items: list[BackendForecastPayloadItem] = []
            for item in filtered_items:
                if item.sku.upper() in registered_skus:
                    next_items.append(item)
                else:
                    skipped_skus.add(item.sku.upper())
            filtered_items = next_items

        batch_size = self.settings.forecast_batch_size
        base_url = self.settings.backend_api_url

        try:
            async with httpx.AsyncClient(timeout=self.settings.backend_timeout_seconds) as client:
                # Buat run kosong terlebih dahulu (forecasts=[]), lalu kirim seluruh chunk via /items
                # sambil menyaring otomatis bila ada SKU yang belum terdaftar di DB!
                resp_run = await client.post(
                    f"{base_url}/api/forecasts/runs",
                    headers=headers,
                    json={
                        **run_metadata,
                        "aktifkan": False,
                        "forecasts": [],
                    },
                )
                if resp_run.status_code not in (200, 201):
                    detail = self._extract_error_message(resp_run)
                    raise BackendIntegrationError(
                        f"Backend menolak pembuatan run forecast (HTTP {resp_run.status_code}): {detail}",
                        status_code=400 if resp_run.status_code == 400 else 502,
                    )

                run_id = int(resp_run.json()["data"]["model"]["runId"])
                batches_sent = 1

                for start_idx in range(0, len(filtered_items), batch_size):
                    chunk_models = filtered_items[start_idx : start_idx + batch_size]

                    # Maksimal 5 kali retry per chunk bila terdapat >10 SKU tidak terdaftar
                    for _ in range(5):
                        chunk_models = [
                            m for m in chunk_models if m.sku.upper() not in skipped_skus
                        ]
                        if not chunk_models:
                            break

                        resp_items = await client.post(
                            f"{base_url}/api/forecasts/runs/{run_id}/items",
                            headers=headers,
                            json={"forecasts": [m.model_dump() for m in chunk_models]},
                        )
                        if resp_items.status_code in (200, 201):
                            batches_sent += 1
                            break

                        detail = self._extract_error_message(resp_items)
                        newly_missing = self._parse_missing_skus_from_error(detail)
                        if resp_items.status_code == 400 and newly_missing:
                            skipped_skus.update(newly_missing)
                            continue

                        raise BackendIntegrationError(
                            f"Gagal mengirim batch prediksi untuk runId={run_id} "
                            f"(HTTP {resp_items.status_code}): {detail}",
                            status_code=502,
                        )

                activated = False
                if aktifkan:
                    resp_act = await client.put(
                        f"{base_url}/api/forecasts/models/{run_id}/activate",
                        headers=headers,
                    )
                    if resp_act.status_code != 200:
                        detail = self._extract_error_message(resp_act)
                        raise BackendIntegrationError(
                            f"Prediksi tersimpan (runId={run_id}), tetapi gagal mengaktifkan model "
                            f"(HTTP {resp_act.status_code}): {detail}",
                            status_code=502,
                        )
                    activated = True

                return run_id, batches_sent, activated, sorted(skipped_skus)

        except httpx.TimeoutException as exc:
            raise BackendIntegrationError(
                "Waktu tunggu habis saat mengirim hasil prediksi ke Backend API.",
                status_code=504,
            ) from exc
        except httpx.RequestError as exc:
            raise BackendIntegrationError(
                f"Koneksi ke Backend API ({base_url}) terputus saat sinkronisasi forecast.",
                status_code=503,
            ) from exc

    @staticmethod
    def _extract_error_message(resp: httpx.Response) -> str:
        try:
            payload = resp.json()
            if isinstance(payload, dict) and payload.get("message"):
                return str(payload["message"])
        except ValueError:
            pass
        return resp.text[:300] or "Tanpa pesan detail"


backend_client = BackendApiClient()

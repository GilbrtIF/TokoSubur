from __future__ import annotations

import json
from typing import Any
import httpx

from app.config import Settings, get_settings
from app.models.chat_schema import AIHealthResponse, ChatRequest, ChatResponse


class AIServiceError(RuntimeError):
    """Error pada pemanggilan provider LLM."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


SYSTEM_INSTRUCTION = """Kamu adalah Asisten AI resmi untuk **Toko Subur (SuburOnline)**, sebuah toko pertanian yang menjual pupuk, pestisida, benih, dan perlengkapan tani secara offline maupun online (Shopee, Tokopedia, TikTok).

Tugasmu:
1. Membantu pemilik toko (owner/co-owner/admin) memahami kondisi stok, rekomendasi restok hasil prediksi model Machine Learning (N-HiTS), produk terlaris, dan performa penjualan.
2. Gunakan HANYA angka dan fakta dari `KONTEKS DATA BISNIS TERKINI` yang diberikan jika menjawab pertanyaan spesifik seputar toko. Jangan mengarang angka atau SKU.
3. Jika data yang ditanyakan tidak ada di dalam konteks, sampaikan secara jujur dan sarankan pengguna mengecek menu terkait (Inventory, Analytics, atau sinkronisasi Forecast).
4. Jawab dalam Bahasa Indonesia yang ringkas, sopan, terstruktur (gunakan poin-poin bila menyebutkan beberapa SKU), dan format nilai uang dalam Rupiah (contoh: Rp125.000).
"""


class LLMChatService:
    """
    Service AI Agent / Chatbot yang menerima konteks bisnis dari Backend Express
    (POST /api/ai/chat) dan menghasilkan jawaban menggunakan Google Gemini API
    (dengan fallback ringkasan berbasis data lokal bila GEMINI_API_KEY kosong saat dev).
    """

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    @property
    def is_configured(self) -> bool:
        return bool(self.settings.gemini_api_key)

    def get_health(self) -> AIHealthResponse:
        return AIHealthResponse(
            configured=self.is_configured,
            provider="google-gemini" if self.is_configured else "local-fallback",
            model=self.settings.gemini_model if self.is_configured else "local-context-assistant",
            fallback_enabled=self.settings.ai_fallback_when_no_key,
        )

    @staticmethod
    def _extract_sources(context: dict[str, Any] | None) -> list[str]:
        if not context:
            return []
        sources: list[str] = []
        for key in (
            "kpi",
            "penjualanPerKanal",
            "produkTerlaris",
            "stokKritis",
            "rekomendasiRestok",
        ):
            if context.get(key):
                sources.append(f"dashboard.{key}")
        return sources

    @staticmethod
    def _format_context_block(context: dict[str, Any] | None, user_info: dict[str, Any] | None) -> str:
        parts: list[str] = []
        if user_info and user_info.get("username"):
            parts.append(
                f"PENGGUNA SAAT INI: {user_info.get('username')} (role: {user_info.get('role') or '-'})"
            )
        if not context:
            parts.append("KONTEKS DATA BISNIS TERKINI: Tidak disertakan pada permintaan ini.")
            return "\n".join(parts)

        parts.append("KONTEKS DATA BISNIS TERKINI (JSON):")
        parts.append(json.dumps(context, ensure_ascii=False, indent=2))
        return "\n".join(parts)

    async def generate_reply(self, payload: ChatRequest) -> ChatResponse:
        sources = self._extract_sources(payload.context)

        if not self.is_configured:
            if not self.settings.ai_fallback_when_no_key:
                raise AIServiceError(
                    "GEMINI_API_KEY belum diatur pada .env ML Service.",
                    status_code=503,
                )
            reply = self._build_fallback_reply(payload)
            return ChatResponse(
                reply=reply,
                sources=sources,
                model="local-context-assistant",
            )

        user_dict = payload.user.model_dump() if payload.user else None
        context_text = self._format_context_block(payload.context, user_dict)

        contents: list[dict[str, Any]] = []
        for item in payload.history[-20:]:
            gemini_role = "model" if item.role == "assistant" else "user"
            contents.append({"role": gemini_role, "parts": [{"text": item.content}]})

        final_user_prompt = f"{context_text}\n\nPERTANYAAN PENGGUNA:\n{payload.message}"
        contents.append({"role": "user", "parts": [{"text": final_user_prompt}]})

        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.settings.gemini_model}:generateContent"
        )
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": self.settings.gemini_api_key,
        }
        req_body = {
            "system_instruction": {"parts": [{"text": SYSTEM_INSTRUCTION}]},
            "contents": contents,
            "generationConfig": {
                "temperature": 0.25,
                "maxOutputTokens": 1024,
            },
        }

        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                resp = await client.post(url, headers=headers, json=req_body)
        except httpx.TimeoutException as exc:
            raise AIServiceError("Permintaan ke Gemini API melebihi batas waktu.", status_code=504) from exc
        except httpx.RequestError as exc:
            raise AIServiceError("Gagal menghubungi layanan Gemini API.", status_code=503) from exc

        if resp.status_code != 200:
            detail = resp.text[:250]
            raise AIServiceError(
                f"Gemini API mengembalikan HTTP {resp.status_code}: {detail}",
                status_code=502,
            )

        body = resp.json()
        candidates = body.get("candidates") or []
        text_parts: list[str] = []
        if candidates:
            parts = candidates[0].get("content", {}).get("parts") or []
            text_parts = [str(p.get("text", "")) for p in parts if p.get("text")]

        reply_text = "\n".join(text_parts).strip()
        if not reply_text:
            raise AIServiceError("Gemini API tidak mengembalikan teks jawaban.", status_code=502)

        return ChatResponse(
            reply=reply_text,
            sources=sources,
            model=self.settings.gemini_model,
        )

    @staticmethod
    def _build_fallback_reply(payload: ChatRequest) -> str:
        ctx = payload.context or {}
        q = payload.message.lower()

        if not ctx:
            return (
                "Halo! Saat ini asisten berjalan dalam mode ringkasan lokal (GEMINI_API_KEY belum diisi). "
                "Kirimkan pertanyaan dengan `includeContext: true` agar saya dapat menganalisis stok kritis, "
                "rekomendasi restok, dan penjualan Toko Subur."
            )

        lines: list[str] = []
        periode = ctx.get("periode") or {}
        if periode.get("from") and periode.get("to"):
            lines.append(f"Berdasarkan data Toko Subur periode **{periode['from']} s/d {periode['to']}**:")

        restok_list = ctx.get("rekomendasiRestok") or []
        kritis_list = ctx.get("stokKritis") or []
        laris_list = ctx.get("produkTerlaris") or []
        kpi = ctx.get("kpi") or {}

        asked_restok = any(w in q for w in ("restok", "restock", "beli", "kulak", "habis", "kritis", "stok"))
        asked_sales = any(w in q for w in ("omzet", "penjualan", "laris", "laku", "kanal", "transaksi"))

        if asked_restok or not asked_sales:
            if restok_list:
                lines.append("\n**Rekomendasi Restok Prioritas:**")
                for item in restok_list[:5]:
                    satuan = item.get("satuanBeli") or "unit"
                    supplier = item.get("namaSupplier") or "-"
                    lines.append(
                        f"- **{item.get('nama')}** (`{item.get('sku')}`): stok saat ini {item.get('stokSaatIni')}, "
                        f"saran beli **{item.get('saranJumlahBeli')} {satuan}** (Supplier: {supplier})"
                    )
            if kritis_list:
                lines.append("\n**SKU Berstatus Stok Kritis:**")
                for item in kritis_list[:5]:
                    lines.append(
                        f"- **{item.get('nama')}** (`{item.get('sku')}`): sisa **{item.get('stokSaatIni')}** "
                        f"(batas minimum: {item.get('reorderPoint')})"
                    )
            if not restok_list and not kritis_list:
                lines.append("\nSaat ini belum ada SKU kritis atau daftar rekomendasi restok yang tercatat aktif.")

        if asked_sales:
            omzet_val = (kpi.get("omzet") or {}).get("value")
            trx_val = (kpi.get("jumlahTransaksi") or {}).get("value")
            if omzet_val is not None:
                lines.append(
                    f"\n**Ringkasan Penjualan:** Omzet **Rp{int(omzet_val):,}** dari **{trx_val or 0}** transaksi.".replace(
                        ",", "."
                    )
                )
            if laris_list:
                lines.append("\n**Produk Terlaris:**")
                for item in laris_list[:5]:
                    lines.append(
                        f"- **{item.get('nama')}** (`{item.get('sku')}`): terjual {item.get('qty')} unit"
                    )

        lines.append(
            "\n*(Catatan: Isi `GEMINI_API_KEY` di `apps/ml-service/.env` untuk mengaktifkan penalaran penuh LLM Gemini.)*"
        )
        return "\n".join(lines)


llm_service = LLMChatService()

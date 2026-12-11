from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


class ChatHistoryItem(BaseModel):
    role: Literal["user", "assistant"] = Field(
        ...,
        description="Peran pengirim pesan pada riwayat percakapan",
    )
    content: str = Field(
        ...,
        min_length=1,
        max_length=8000,
        description="Isi pesan percakapan",
    )


class ChatUserInfo(BaseModel):
    username: str | None = Field(default=None, examples=["fauzi"])
    role: str | None = Field(default=None, examples=["owner"])


class ChatRequest(BaseModel):
    message: str = Field(
        ...,
        min_length=1,
        max_length=2000,
        description="Pertanyaan pengguna untuk asisten AI Toko Subur",
        examples=["Produk apa saja yang stoknya kritis dan perlu direstok minggu ini?"],
    )
    history: list[ChatHistoryItem] = Field(
        default_factory=list,
        max_length=20,
        description="Maksimal 20 pesan riwayat percakapan sebelumnya",
    )
    user: ChatUserInfo | None = Field(
        default=None,
        description="Identitas pengguna yang diteruskan oleh Backend Express",
    )
    context: dict[str, Any] | None = Field(
        default=None,
        description=(
            "Ringkasan konteks bisnis terkini dari Backend (periode, kpi, "
            "penjualanPerKanal, produkTerlaris, stokKritis, rekomendasiRestok)"
        ),
    )


class ChatResponse(BaseModel):
    reply: str = Field(..., description="Jawaban teks asisten AI dalam Bahasa Indonesia")
    sources: list[Any] = Field(
        default_factory=list,
        description="Daftar sumber konteks data yang dirujuk",
    )
    model: str = Field(..., description="Nama model LLM atau engine yang menjawab")


class AIHealthResponse(BaseModel):
    configured: bool
    provider: str
    model: str
    fallback_enabled: bool
    rag_ready: bool = False
    rag_source: str | None = None
    sku_count: int = 0
    forecast_month: str | None = None

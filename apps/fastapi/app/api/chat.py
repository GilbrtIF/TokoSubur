from __future__ import annotations

from fastapi import APIRouter, HTTPException

from app.models.chat_schema import AIHealthResponse, ChatRequest, ChatResponse
from app.services.llm_service import AIServiceError, llm_service
from app.services.rag_service import rag_store

router = APIRouter(prefix="/api/ai", tags=["AI Agent (Chat & RAG)"])


@router.get(
    "/health",
    response_model=AIHealthResponse,
    summary="Status kesiapan layanan AI Agent, RAG, & LLM",
)
def get_ai_health() -> AIHealthResponse:
    return llm_service.get_health()


@router.post(
    "/rag/refresh",
    summary="Muat ulang cache katalog RAG & inventori dari PostgreSQL",
)
def refresh_rag_cache() -> dict[str, object]:
    rag_store.get_bundle(force_refresh=True)
    return {"status": "ok", "rag": rag_store.get_status()}


@router.post(
    "/chat",
    response_model=ChatResponse,
    summary="Endpoint utama asisten AI & RAG Toko Subur (dipanggil oleh Backend Express)",
)
async def chat_with_assistant(payload: ChatRequest) -> ChatResponse:
    try:
        return await llm_service.generate_reply(payload)
    except AIServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

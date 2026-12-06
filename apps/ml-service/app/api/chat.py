from __future__ import annotations

from fastapi import APIRouter, HTTPException

from app.models.chat_schema import AIHealthResponse, ChatRequest, ChatResponse
from app.services.llm_service import AIServiceError, llm_service

router = APIRouter(prefix="/api/ai", tags=["AI Agent (Chat)"])


@router.get(
    "/health",
    response_model=AIHealthResponse,
    summary="Status kesiapan layanan AI Agent / Gemini",
)
def get_ai_health() -> AIHealthResponse:
    return llm_service.get_health()


@router.post(
    "/chat",
    response_model=ChatResponse,
    summary="Endpoint utama asisten AI Toko Subur (dipanggil oleh Backend Express)",
)
async def chat_with_assistant(payload: ChatRequest) -> ChatResponse:
    try:
        return await llm_service.generate_reply(payload)
    except AIServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

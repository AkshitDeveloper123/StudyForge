from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel
from app.core.security import verify_internal_token
from app.export.generators import build_export_file
from app.voice.provider import get_voice_architecture_status

router = APIRouter(tags=["export-and-voice"])


class ExportRenderRequest(BaseModel):
    target_type: str
    export_format: str
    payload: dict


@router.get("/voice/capabilities")
def voice_capabilities() -> dict:
    return get_voice_architecture_status()


@router.post("/internal/export/render", dependencies=[Depends(verify_internal_token)])
def render_export(req: ExportRenderRequest) -> Response:
    fmt = req.export_format.lower().strip()
    if fmt not in ("pdf", "docx", "csv", "json"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Supported export formats are pdf, docx, csv, and json.",
        )

    data, media_type, ext = build_export_file(
        target_type=req.target_type,
        export_format=fmt,
        payload=req.payload,
    )
    safe_name = f"studyforge-{req.target_type}.{ext}"
    return Response(
        content=data,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
    )

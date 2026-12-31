"""Evidence-driven recommendations and grounded natural-language Q&A API."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import models
from ..database import get_db
from ..security import get_current_user
from ..services.advisories import answer_question, build_recommendations, suggested_questions

router = APIRouter(prefix="/api", tags=["advisories"])


def _lang(value: str | None) -> str:
    v = (value or "en").lower()[:2]
    return v if v in ("en", "hi", "mr") else "en"


class AskIn(BaseModel):
    question: str = Field(min_length=1, max_length=600)
    language: str | None = None


@router.get("/recommendations")
def recommendations(lang: str | None = Query(default=None), db: Session = Depends(get_db),
                    user: models.User = Depends(get_current_user)):
    return build_recommendations(db, user, _lang(lang))


@router.get("/assistant/suggestions")
def assistant_suggestions(lang: str | None = Query(default=None), user: models.User = Depends(get_current_user)):
    language = _lang(lang)
    return {"language": language, "suggestions": suggested_questions(language)}


@router.post("/assistant/ask")
def assistant_ask(payload: AskIn, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    language = _lang(payload.language)
    return answer_question(db, user, payload.question, language)

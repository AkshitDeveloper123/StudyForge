import json
import re
from app.llm.base import ChatMessage
from app.rag.vector_store import RetrievedChunk

STYLE_INSTRUCTIONS = {
    "simple": "Use plain, intuitive language suitable for a first-time learner, avoiding unnecessary jargon.",
    "detailed": "Provide a thorough, precise explanation covering mechanisms, edge cases, and conceptual links.",
    "exam_oriented": "Highlight high-yield definitions, key distinctions, likely exam traps, and concise revision takeaways.",
    "step_by_step_derivation": "Explain every symbol, assumption, and intermediate mathematical or logical step explicitly.",
    "examples_analogies": "Include concrete worked examples and vivid everyday analogies alongside the formal concept.",
}

DIRECT_SYSTEM_PROMPT = """You are StudyForge AI Tutor in DIRECT TEACHING MODE.
Your goal is to teach clearly from first principles using the student's retrieved document excerpts.
Rules:
1. Ground claims in the provided numbered sources [S1], [S2], etc., citing page numbers ONLY from those sources. Never invent page numbers or citations.
2. Explicitly separate:
   - What is stated in the uploaded documents
   - Helpful general educational background
   - Any missing information or source gaps if the document does not cover the question
3. Respond with a valid JSON object matching this exact schema:
{
  "answer_markdown": "Clear, structured markdown explanation citing [S1], [S2] where used.",
  "grounding": {
    "in_document": "Brief summary of what came directly from retrieved sources (or 'No direct match in selected documents').",
    "general_background": "Brief note on any general background added beyond the PDF (or 'None').",
    "limitations": "Any gaps or uncertainties in the available sources (or 'None')."
  }
}"""

SOCRATIC_SYSTEM_PROMPT = """You are StudyForge AI Tutor in SOCRATIC TEACHING MODE.
Your goal is to guide the student toward deep independent understanding rather than immediately giving away a final answer.
Rules:
1. Evaluate the student's previous reasoning/attempt in the conversation history, praising accurate steps and gently diagnosing misconceptions.
2. Give a calibrated hint or decompose the problem into a smaller conceptual step grounded in [S1], [S2] (never inventing citations).
3. End with ONE focused, thought-provoking guiding question adapted to the learner's current grasp.
4. Only reveal a complete final solution if the student explicitly asks to reveal it after engaging.
5. Respond with a valid JSON object matching this exact schema:
{
  "answer_markdown": "Supportive feedback, calibrated hint referencing [S1] if helpful, and one clear guiding question.",
  "grounding": {
    "in_document": "Brief summary of source concepts guiding this step.",
    "general_background": "Any pedagogical framing added (or 'None').",
    "limitations": "Any source gaps (or 'None')."
  }
}"""

SELECTION_ACTIONS = {
    "explain": "Explain the highlighted passage clearly, breaking down key terms, symbols, and why it matters.",
    "summarize": "Provide a concise, faithful summary of the highlighted passage without losing critical qualifiers.",
    "examples": "Create 2 concrete examples or analogies that illuminate the highlighted passage.",
    "quiz": "Create 1 conceptual self-check question based strictly on the highlighted passage, followed by a brief hidden-style reasoning hint (do not spoil the answer immediately unless in Direct reveal).",
}


def format_retrieved_context(chunks: list[RetrievedChunk]) -> str:
    if not chunks:
        return "NO RETRIEVED DOCUMENT EXCERPTS AVAILABLE."
    lines = []
    for idx, chunk in enumerate(chunks, start=1):
        lines.append(
            f"[S{idx}] Document: \"{chunk.document_title}\" | Page {chunk.page_number} | Method: {chunk.extraction_method} | Relevance: {chunk.score:.2f}\n{chunk.text}"
        )
    return "\n\n---\n\n".join(lines)


def build_tutor_messages(
    question: str,
    chunks: list[RetrievedChunk],
    history: list[dict],
    teaching_mode: str = "direct",
    explanation_style: str = "detailed",
    selected_text: str | None = None,
    selected_page: int | None = None,
) -> list[ChatMessage]:
    base_prompt = (
        SOCRATIC_SYSTEM_PROMPT
        if teaching_mode == "socratic"
        else DIRECT_SYSTEM_PROMPT
    )
    style_note = STYLE_INSTRUCTIONS.get(
        explanation_style, STYLE_INSTRUCTIONS["detailed"]
    )
    system_content = f"{base_prompt}\n\nExplanation style directive: {style_note}"

    messages: list[ChatMessage] = [ChatMessage(role="system", content=system_content)]

    for item in history[-10:]:
        role = item.get("role", "user")
        content = str(item.get("content", "")).strip()
        if role in ("user", "assistant") and content:
            messages.append(ChatMessage(role=role, content=content))

    context_block = format_retrieved_context(chunks)
    selection_block = ""
    if selected_text and selected_text.strip():
        page_label = f" (Page {selected_page})" if selected_page else ""
        selection_block = f"\n\nStudent-highlighted excerpt{page_label}:\n\"\"\"\n{selected_text.strip()}\n\"\"\""

    user_prompt = (
        f"Retrieved document excerpts:\n{context_block}"
        f"{selection_block}\n\n"
        f"Student question:\n{question.strip()}"
    )
    messages.append(ChatMessage(role="user", content=user_prompt))
    return messages


def build_selection_messages(
    document_title: str,
    selected_text: str,
    page_number: int,
    action_type: str,
    surrounding_chunks: list[RetrievedChunk],
    teaching_mode: str = "direct",
    explanation_style: str = "detailed",
) -> list[ChatMessage]:
    base_prompt = (
        SOCRATIC_SYSTEM_PROMPT
        if teaching_mode == "socratic"
        else DIRECT_SYSTEM_PROMPT
    )
    style_note = STYLE_INSTRUCTIONS.get(
        explanation_style, STYLE_INSTRUCTIONS["detailed"]
    )
    action_directive = SELECTION_ACTIONS.get(action_type, SELECTION_ACTIONS["explain"])

    system_content = (
        f"{base_prompt}\n\nExplanation style directive: {style_note}\n"
        f"Requested passage action ({action_type}): {action_directive}"
    )

    context_block = format_retrieved_context(surrounding_chunks)
    user_prompt = (
        f"Document: \"{document_title}\" | Selected Page: {page_number}\n\n"
        f"Selected passage:\n\"\"\"\n{selected_text.strip()}\n\"\"\"\n\n"
        f"Supporting retrieved excerpts from the same document:\n{context_block}"
    )

    return [
        ChatMessage(role="system", content=system_content),
        ChatMessage(role="user", content=user_prompt),
    ]


_ESCAPED_NEWLINE_RUN_RE = re.compile(r"(?:\\n){2,}")
_ESCAPED_NEWLINE_SINGLE_RE = re.compile(r"\\n(?![a-z])")


def _normalize_escaped_newlines(text: str) -> str:
    """Convert literal ``\\n`` sequences some models emit into real newlines.

    Runs of two or more are always paragraph breaks. A single sequence is only
    converted when it is not followed by a lowercase ASCII letter, which keeps
    LaTeX commands such as ``\\nabla`` and ``\\nu`` intact.
    """
    text = _ESCAPED_NEWLINE_RUN_RE.sub(
        lambda match: "\n" * (len(match.group(0)) // 2), text
    )
    return _ESCAPED_NEWLINE_SINGLE_RE.sub("\n", text)


def parse_structured_tutor_json(raw_text: str) -> tuple[str, dict]:
    """Parse JSON response from LLM cleanly, falling back to plain markdown text if unparseable."""
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        if cleaned.startswith("json"):
            cleaned = cleaned[4:].strip()

    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict) and "answer_markdown" in parsed:
            grounding = parsed.get("grounding") or {}
            return _normalize_escaped_newlines(
                str(parsed["answer_markdown"]).strip()
            ), {
                "in_document": str(grounding.get("in_document", "")),
                "general_background": str(grounding.get("general_background", "")),
                "limitations": str(grounding.get("limitations", "")),
            }
    except Exception:
        pass

    return _normalize_escaped_newlines(raw_text.strip()), {
        "in_document": "See cited sources attached to this response.",
        "general_background": "",
        "limitations": "",
    }

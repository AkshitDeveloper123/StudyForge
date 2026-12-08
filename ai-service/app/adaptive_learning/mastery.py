from dataclasses import dataclass
import math
from datetime import datetime, timezone

DIFFICULTY_WEIGHTS = {
    "easy": 0.8,
    "medium": 1.0,
    "hard": 1.25,
}


@dataclass
class TopicEvidence:
    topic_name: str
    quiz_attempts: list[dict]  # {"is_correct": bool, "difficulty": str}
    flashcard_reviews: list[dict]  # {"rating": int}
    due_flashcards_count: int
    last_practiced_at: datetime | None = None
    prerequisite_of: list[str] | None = None


@dataclass
class TopicMasteryEstimate:
    topic_name: str
    mastery_score: float
    confidence: str  # "low" | "medium" | "high"
    attempts_count: int
    correct_count: int
    repeated_mistakes: int
    flashcard_recall_rate: float
    algorithm_source: str


def estimate_topic_mastery(
    evidence: TopicEvidence,
    now: datetime | None = None,
) -> TopicMasteryEstimate:
    """Explainable heuristic mastery estimator grounded strictly in observed learner history."""
    current_time = now or datetime.now(timezone.utc)
    attempts = evidence.quiz_attempts or []
    reviews = evidence.flashcard_reviews or []

    weighted_total = 0.0
    weighted_correct = 0.0
    correct_count = 0
    repeated_mistakes = 0
    consecutive_wrong = 0

    for item in attempts:
        diff = str(item.get("difficulty", "medium")).lower()
        weight = DIFFICULTY_WEIGHTS.get(diff, 1.0)
        is_correct = bool(item.get("is_correct"))
        weighted_total += weight
        if is_correct:
            weighted_correct += weight
            correct_count += 1
            consecutive_wrong = 0
        else:
            consecutive_wrong += 1
            if consecutive_wrong >= 2:
                repeated_mistakes += 1

    quiz_component = (weighted_correct / weighted_total) if weighted_total > 0 else None

    if reviews:
        recall_scores = [max(0.0, min(1.0, float(r.get("rating", 0)) / 5.0)) for r in reviews]
        flashcard_recall_rate = sum(recall_scores) / len(recall_scores)
    else:
        flashcard_recall_rate = 0.0

    if quiz_component is not None and reviews:
        raw_score = 0.7 * quiz_component + 0.3 * flashcard_recall_rate
    elif quiz_component is not None:
        raw_score = quiz_component
    elif reviews:
        raw_score = flashcard_recall_rate
    else:
        raw_score = 0.0

    # Apply gentle penalty for repeated consecutive mistakes
    mistake_penalty = min(0.25, repeated_mistakes * 0.06)

    # Exponential recency decay after 3 days without practice
    decay_factor = 1.0
    if evidence.last_practiced_at is not None:
        last_dt = evidence.last_practiced_at
        if last_dt.tzinfo is None:
            last_dt = last_dt.replace(tzinfo=timezone.utc)
        days_since = max(0.0, (current_time - last_dt).total_seconds() / 86400.0)
        if days_since > 3.0:
            decay_factor = math.exp(-(days_since - 3.0) / 30.0)

    final_score = max(0.0, min(1.0, (raw_score - mistake_penalty) * decay_factor))

    total_signals = len(attempts) + len(reviews)
    if total_signals < 3:
        confidence = "low"
    elif total_signals < 8:
        confidence = "medium"
    else:
        confidence = "high"

    return TopicMasteryEstimate(
        topic_name=evidence.topic_name,
        mastery_score=round(final_score, 4),
        confidence=confidence,
        attempts_count=len(attempts),
        correct_count=correct_count,
        repeated_mistakes=repeated_mistakes,
        flashcard_recall_rate=round(flashcard_recall_rate, 4),
        algorithm_source="heuristic_explainable_v1",
    )


def build_explainable_recommendations(
    evidences: list[TopicEvidence],
    estimates: list[TopicMasteryEstimate],
    now: datetime | None = None,
) -> list[dict]:
    """Produce transparent, evidence-backed next study actions."""
    current_time = now or datetime.now(timezone.utc)
    est_by_topic = {e.topic_name: e for e in estimates}
    recommendations: list[dict] = []

    for ev in evidences:
        est = est_by_topic.get(ev.topic_name)
        if not est:
            continue
        reasons: list[str] = []
        priority = 0.0

        if ev.due_flashcards_count > 0:
            reasons.append(
                f"{ev.due_flashcards_count} spaced-repetition flashcard(s) are due or overdue."
            )
            priority += 2.0 + min(2.0, ev.due_flashcards_count * 0.25)

        if est.attempts_count > 0 and est.mastery_score < 0.65:
            pct = round(est.mastery_score * 100)
            reasons.append(
                f"Estimated mastery is {pct}% ({est.correct_count}/{est.attempts_count} quiz items correct; confidence: {est.confidence})."
            )
            priority += (1.0 - est.mastery_score) * 4.0

        if est.repeated_mistakes > 0:
            reasons.append(
                f"Detected {est.repeated_mistakes} repeated mistake streak(s) on this topic."
            )
            priority += est.repeated_mistakes * 1.2

        if ev.last_practiced_at is not None:
            last_dt = (
                ev.last_practiced_at.replace(tzinfo=timezone.utc)
                if ev.last_practiced_at.tzinfo is None
                else ev.last_practiced_at
            )
            days_ago = int(max(0, (current_time - last_dt).total_seconds() // 86400))
            if days_ago >= 5:
                reasons.append(f"Not practiced in {days_ago} days (retention decay risk).")
                priority += min(2.0, days_ago * 0.15)

        if reasons:
            action_type = (
                "review_flashcards"
                if ev.due_flashcards_count >= 3
                else "take_topic_quiz"
                if est.mastery_score < 0.55
                else "revise_weak_topic"
            )
            recommendations.append(
                {
                    "topic_name": ev.topic_name,
                    "action_type": action_type,
                    "priority": round(priority, 2),
                    "mastery_score": est.mastery_score,
                    "confidence": est.confidence,
                    "algorithm_source": est.algorithm_source,
                    "reasons": reasons,
                }
            )

    recommendations.sort(key=lambda r: r["priority"], reverse=True)
    return recommendations[:8]

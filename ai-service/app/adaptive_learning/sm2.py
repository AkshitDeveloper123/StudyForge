from dataclasses import dataclass
from datetime import datetime, timedelta, timezone


@dataclass
class SM2Update:
    repetitions: int
    interval_days: int
    ease_factor: float
    lapses: int
    status: str  # "needs_revision" | "uncertain" | "known"
    due_at: datetime


def compute_sm2_update(
    rating: int,
    repetitions: int = 0,
    interval_days: int = 0,
    ease_factor: float = 2.5,
    lapses: int = 0,
    now: datetime | None = None,
) -> SM2Update:
    """Transparent SM-2 spaced repetition scheduler for recall ratings 0..5."""
    if rating < 0 or rating > 5:
        raise ValueError("Recall rating must be between 0 and 5.")

    current_time = now or datetime.now(timezone.utc)
    ef = max(
        1.3,
        ease_factor + (0.1 - (5 - rating) * (0.08 + (5 - rating) * 0.02)),
    )

    if rating < 3:
        new_reps = 0
        new_interval = 1
        new_lapses = lapses + 1
        status = "needs_revision"
    else:
        new_reps = repetitions + 1
        new_lapses = lapses
        if new_reps == 1:
            new_interval = 1
        elif new_reps == 2:
            new_interval = 6
        else:
            new_interval = max(1, round(interval_days * ef))
        status = "known" if (rating >= 4 and new_reps >= 2) else "uncertain"

    return SM2Update(
        repetitions=new_reps,
        interval_days=new_interval,
        ease_factor=round(ef, 4),
        lapses=new_lapses,
        status=status,
        due_at=current_time + timedelta(days=new_interval),
    )

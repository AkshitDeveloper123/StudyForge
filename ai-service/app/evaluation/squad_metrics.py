from collections import Counter
import re
import string


def normalize_squad_answer(text: str) -> str:
    """Lower text and remove punctuation, articles and extra whitespace (official SQuAD norm)."""
    def remove_articles(s: str) -> str:
        return re.sub(r"\b(a|an|the)\b", " ", s)

    def white_space_fix(s: str) -> str:
        return " ".join(s.split())

    def remove_punc(s: str) -> str:
        exclude = set(string.punctuation)
        return "".join(ch for ch in s if ch not in exclude)

    return white_space_fix(remove_articles(remove_punc(text.lower())))


def compute_exact_match(prediction: str, ground_truths: list[str]) -> float:
    norm_pred = normalize_squad_answer(prediction)
    return max((1.0 if norm_pred == normalize_squad_answer(gt) else 0.0) for gt in ground_truths)


def compute_f1(prediction: str, ground_truths: list[str]) -> float:
    pred_tokens = normalize_squad_answer(prediction).split()
    best = 0.0
    for gt in ground_truths:
        gt_tokens = normalize_squad_answer(gt).split()
        if not pred_tokens and not gt_tokens:
            best = max(best, 1.0)
            continue
        if not pred_tokens or not gt_tokens:
            continue
        common = Counter(pred_tokens) & Counter(gt_tokens)
        num_same = sum(common.values())
        if num_same == 0:
            continue
        precision = num_same / len(pred_tokens)
        recall = num_same / len(gt_tokens)
        best = max(best, (2 * precision * recall) / (precision + recall))
    return best


def evaluate_squad_predictions(
    predictions: dict[str, str],
    references: dict[str, list[str]],
) -> dict:
    total = len(references)
    if total == 0:
        return {"exact_match": 0.0, "f1": 0.0, "num_examples": 0}

    em_sum = 0.0
    f1_sum = 0.0
    for qid, gts in references.items():
        pred = predictions.get(qid, "")
        em_sum += compute_exact_match(pred, gts)
        f1_sum += compute_f1(pred, gts)

    return {
        "exact_match": round((em_sum / total) * 100.0, 2),
        "f1": round((f1_sum / total) * 100.0, 2),
        "num_examples": total,
    }

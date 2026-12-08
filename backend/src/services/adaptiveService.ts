import { Flashcard } from "../models/Flashcard.js";
import { FlashcardReview } from "../models/FlashcardReview.js";
import { QuizAttempt } from "../models/QuizAttempt.js";
import { TopicMastery } from "../models/TopicMastery.js";

const DIFFICULTY_WEIGHT: Record<string, number> = {
  easy: 0.8,
  medium: 1.0,
  hard: 1.25,
};

export interface Sm2Result {
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  lapses: number;
  status: "needs_revision" | "uncertain" | "known";
  dueAt: Date;
}

export function computeSm2(
  rating: number,
  repetitions: number,
  intervalDays: number,
  easeFactor: number,
  lapses: number,
  now = new Date()
): Sm2Result {
  const ef = Math.max(
    1.3,
    easeFactor + (0.1 - (5 - rating) * (0.08 + (5 - rating) * 0.02))
  );

  let newReps: number;
  let newInterval: number;
  let newLapses = lapses;
  let status: Sm2Result["status"];

  if (rating < 3) {
    newReps = 0;
    newInterval = 1;
    newLapses += 1;
    status = "needs_revision";
  } else {
    newReps = repetitions + 1;
    if (newReps === 1) {
      newInterval = 1;
    } else if (newReps === 2) {
      newInterval = 6;
    } else {
      newInterval = Math.max(1, Math.round(intervalDays * ef));
    }
    status = rating >= 4 && newReps >= 2 ? "known" : "uncertain";
  }

  const dueAt = new Date(now.getTime() + newInterval * 86400 * 1000);
  return {
    repetitions: newReps,
    intervalDays: newInterval,
    easeFactor: Number(ef.toFixed(4)),
    lapses: newLapses,
    status,
    dueAt,
  };
}

/**
 * Recomputes explainable topic mastery for one or more topics directly from real recorded
 * QuizAttempts and FlashcardReviews in MongoDB.
 */
export async function refreshTopicMasteriesForUser(
  userId: string,
  topicNames: string[]
): Promise<void> {
  const uniqueTopics = Array.from(
    new Set(topicNames.map((t) => t.trim()).filter(Boolean))
  );
  if (uniqueTopics.length === 0) return;

  const [attempts, reviews] = await Promise.all([
    QuizAttempt.find({ userId }).sort({ completedAt: 1 }).lean(),
    FlashcardReview.find({ userId }).sort({ reviewedAt: 1 }).lean(),
  ]);

  const now = Date.now();

  for (const topicName of uniqueTopics) {
    const lowerTopic = topicName.toLowerCase();

    const topicQuizAnswers = attempts.flatMap((a) =>
      a.answers
        .filter((ans) => ans.topicName.trim().toLowerCase() === lowerTopic)
        .map((ans) => ({ ...ans, at: a.completedAt }))
    );

    const topicReviews = reviews.filter(
      (r) => r.topicName.trim().toLowerCase() === lowerTopic
    );

    let weightedTotal = 0;
    let weightedCorrect = 0;
    let correctCount = 0;
    let repeatedMistakes = 0;
    let consecutiveWrong = 0;
    let latestDate: Date | undefined;

    for (const ans of topicQuizAnswers) {
      const w = DIFFICULTY_WEIGHT[ans.difficulty] ?? 1.0;
      weightedTotal += w;
      if (ans.isCorrect) {
        weightedCorrect += w;
        correctCount += 1;
        consecutiveWrong = 0;
      } else {
        consecutiveWrong += 1;
        if (consecutiveWrong >= 2) repeatedMistakes += 1;
      }
      if (!latestDate || new Date(ans.at) > latestDate) {
        latestDate = new Date(ans.at);
      }
    }

    let recallRate = 0;
    if (topicReviews.length > 0) {
      const sum = topicReviews.reduce(
        (acc, r) => acc + Math.max(0, Math.min(1, r.rating / 5)),
        0
      );
      recallRate = sum / topicReviews.length;
      const lastRev = new Date(topicReviews[topicReviews.length - 1].reviewedAt);
      if (!latestDate || lastRev > latestDate) latestDate = lastRev;
    }

    const quizComp = weightedTotal > 0 ? weightedCorrect / weightedTotal : null;
    let raw = 0;
    if (quizComp !== null && topicReviews.length > 0) {
      raw = 0.7 * quizComp + 0.3 * recallRate;
    } else if (quizComp !== null) {
      raw = quizComp;
    } else if (topicReviews.length > 0) {
      raw = recallRate;
    }

    const mistakePenalty = Math.min(0.25, repeatedMistakes * 0.06);
    let decay = 1.0;
    if (latestDate) {
      const daysSince = Math.max(0, (now - latestDate.getTime()) / (86400 * 1000));
      if (daysSince > 3) {
        decay = Math.exp(-(daysSince - 3) / 30);
      }
    }

    const masteryScore = Number(
      Math.max(0, Math.min(1, (raw - mistakePenalty) * decay)).toFixed(4)
    );
    const totalSignals = topicQuizAnswers.length + topicReviews.length;
    const confidence =
      totalSignals < 3 ? "low" : totalSignals < 8 ? "medium" : "high";

    await TopicMastery.findOneAndUpdate(
      { userId, topicName },
      {
        $set: {
          masteryScore,
          confidence,
          attemptsCount: topicQuizAnswers.length,
          correctCount,
          repeatedMistakes,
          flashcardRecallRate: Number(recallRate.toFixed(4)),
          lastPracticedAt: latestDate,
          algorithmSource: "heuristic_explainable_v1",
        },
      },
      { upsert: true, new: true }
    );
  }
}

export async function generateExplainableRecommendations(userId: string) {
  const [masteries, dueCards] = await Promise.all([
    TopicMastery.find({ userId }).lean(),
    Flashcard.find({ userId, dueAt: { $lte: new Date() } }).lean(),
  ]);

  const dueByTopic = new Map<string, number>();
  for (const card of dueCards) {
    const key = card.topicName.trim() || "General";
    dueByTopic.set(key, (dueByTopic.get(key) ?? 0) + 1);
  }

  const allTopics = new Set<string>([
    ...masteries.map((m) => m.topicName),
    ...dueByTopic.keys(),
  ]);

  const now = Date.now();
  const recommendations: Array<{
    topicName: string;
    actionType: "review_flashcards" | "take_topic_quiz" | "revise_weak_topic";
    priority: number;
    masteryScore: number;
    confidence: string;
    algorithmSource: string;
    reasons: string[];
  }> = [];

  for (const topicName of allTopics) {
    const m = masteries.find((x) => x.topicName === topicName);
    const dueCount = dueByTopic.get(topicName) ?? 0;
    const reasons: string[] = [];
    let priority = 0;

    if (dueCount > 0) {
      reasons.push(`${dueCount} spaced-repetition flashcard(s) are due or overdue.`);
      priority += 2 + Math.min(2, dueCount * 0.25);
    }

    if (m && m.attemptsCount > 0 && m.masteryScore < 0.65) {
      reasons.push(
        `Estimated mastery is ${Math.round(m.masteryScore * 100)}% (${m.correctCount}/${m.attemptsCount} quiz items correct; confidence: ${m.confidence}).`
      );
      priority += (1 - m.masteryScore) * 4;
    }

    if (m && m.repeatedMistakes > 0) {
      reasons.push(
        `Detected ${m.repeatedMistakes} repeated mistake streak(s) on this topic.`
      );
      priority += m.repeatedMistakes * 1.2;
    }

    if (m?.lastPracticedAt) {
      const days = Math.floor((now - new Date(m.lastPracticedAt).getTime()) / 86400000);
      if (days >= 5) {
        reasons.push(`Not practiced in ${days} days (retention decay risk).`);
        priority += Math.min(2, days * 0.15);
      }
    }

    if (reasons.length > 0) {
      recommendations.push({
        topicName,
        actionType:
          dueCount >= 3
            ? "review_flashcards"
            : (m?.masteryScore ?? 0) < 0.55
              ? "take_topic_quiz"
              : "revise_weak_topic",
        priority: Number(priority.toFixed(2)),
        masteryScore: m?.masteryScore ?? 0,
        confidence: m?.confidence ?? "low",
        algorithmSource: m?.algorithmSource ?? "heuristic_explainable_v1",
        reasons,
      });
    }
  }

  recommendations.sort((a, b) => b.priority - a.priority);
  return recommendations.slice(0, 8);
}

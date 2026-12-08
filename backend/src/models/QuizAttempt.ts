import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface IQuizAttempt extends Document {
  userId: Types.ObjectId;
  quizId: Types.ObjectId;
  answers: Array<{
    questionId: Types.ObjectId;
    topicName: string;
    difficulty: "easy" | "medium" | "hard";
    userResponse: string | string[];
    isCorrect: boolean;
    scoreAwarded: number;
  }>;
  totalScore: number;
  maxScore: number;
  accuracyPercent: number;
  durationSeconds: number;
  completedAt: Date;
  createdAt: Date;
}

const quizAttemptSchema = new Schema<IQuizAttempt>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    quizId: { type: Schema.Types.ObjectId, ref: "Quiz", required: true, index: true },
    answers: {
      type: [
        {
          questionId: { type: Schema.Types.ObjectId, ref: "Question", required: true },
          topicName: { type: String, required: true },
          difficulty: { type: String, enum: ["easy", "medium", "hard"], default: "medium" },
          userResponse: { type: Schema.Types.Mixed },
          isCorrect: { type: Boolean, required: true },
          scoreAwarded: { type: Number, required: true },
        },
      ],
      default: [],
    },
    totalScore: { type: Number, required: true },
    maxScore: { type: Number, required: true },
    accuracyPercent: { type: Number, required: true },
    durationSeconds: { type: Number, default: 0 },
    completedAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true }
);

quizAttemptSchema.index({ userId: 1, quizId: 1, completedAt: -1 });
export const QuizAttempt = mongoose.model<IQuizAttempt>("QuizAttempt", quizAttemptSchema);

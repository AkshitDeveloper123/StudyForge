import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface ITopicMastery extends Document {
  userId: Types.ObjectId;
  topicName: string;
  masteryScore: number;
  confidence: "low" | "medium" | "high";
  attemptsCount: number;
  correctCount: number;
  repeatedMistakes: number;
  flashcardRecallRate: number;
  lastPracticedAt?: Date;
  algorithmSource: string;
  createdAt: Date;
  updatedAt: Date;
}

const topicMasterySchema = new Schema<ITopicMastery>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    topicName: { type: String, required: true, trim: true },
    masteryScore: { type: Number, min: 0, max: 1, default: 0 },
    confidence: { type: String, enum: ["low", "medium", "high"], default: "low" },
    attemptsCount: { type: Number, default: 0 },
    correctCount: { type: Number, default: 0 },
    repeatedMistakes: { type: Number, default: 0 },
    flashcardRecallRate: { type: Number, default: 0 },
    lastPracticedAt: { type: Date },
    algorithmSource: { type: String, default: "heuristic_explainable_v1" },
  },
  { timestamps: true }
);

topicMasterySchema.index({ userId: 1, topicName: 1 }, { unique: true });
export const TopicMastery = mongoose.model<ITopicMastery>(
  "TopicMastery",
  topicMasterySchema
);

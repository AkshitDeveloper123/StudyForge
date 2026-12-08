import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface IFlashcardReview extends Document {
  userId: Types.ObjectId;
  flashcardId: Types.ObjectId;
  collectionId: Types.ObjectId;
  topicName: string;
  rating: number;
  previousIntervalDays: number;
  newIntervalDays: number;
  reviewedAt: Date;
}

const flashcardReviewSchema = new Schema<IFlashcardReview>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    flashcardId: {
      type: Schema.Types.ObjectId,
      ref: "Flashcard",
      required: true,
      index: true,
    },
    collectionId: {
      type: Schema.Types.ObjectId,
      ref: "FlashcardCollection",
      required: true,
    },
    topicName: { type: String, default: "General" },
    rating: { type: Number, required: true, min: 0, max: 5 },
    previousIntervalDays: { type: Number, required: true },
    newIntervalDays: { type: Number, required: true },
    reviewedAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true }
);

flashcardReviewSchema.index({ userId: 1, reviewedAt: -1 });
export const FlashcardReview = mongoose.model<IFlashcardReview>(
  "FlashcardReview",
  flashcardReviewSchema
);

import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface IFlashcard extends Document {
  userId: Types.ObjectId;
  collectionId: Types.ObjectId;
  documentId?: Types.ObjectId;
  topicName: string;
  front: string;
  back: string;
  sourcePages: number[];
  status: "needs_revision" | "uncertain" | "known";
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  dueAt: Date;
  lastReviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const flashcardSchema = new Schema<IFlashcard>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    collectionId: {
      type: Schema.Types.ObjectId,
      ref: "FlashcardCollection",
      required: true,
      index: true,
    },
    documentId: { type: Schema.Types.ObjectId, ref: "Document" },
    topicName: { type: String, default: "General", trim: true },
    front: { type: String, required: true, trim: true },
    back: { type: String, required: true, trim: true },
    sourcePages: { type: [Number], default: [] },
    status: {
      type: String,
      enum: ["needs_revision", "uncertain", "known"],
      default: "needs_revision",
    },
    easeFactor: { type: Number, default: 2.5, min: 1.3 },
    intervalDays: { type: Number, default: 0, min: 0 },
    repetitions: { type: Number, default: 0, min: 0 },
    lapses: { type: Number, default: 0, min: 0 },
    dueAt: { type: Date, default: () => new Date(), index: true },
    lastReviewedAt: { type: Date },
  },
  { timestamps: true }
);

flashcardSchema.index({ userId: 1, dueAt: 1 });
export const Flashcard = mongoose.model<IFlashcard>("Flashcard", flashcardSchema);

import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface IStudySession extends Document {
  userId: Types.ObjectId;
  documentId?: Types.ObjectId;
  module: "reader" | "tutor" | "notes" | "quiz" | "flashcards" | "map";
  topicName?: string;
  durationSeconds: number;
  startedAt: Date;
  endedAt: Date;
}

const studySessionSchema = new Schema<IStudySession>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    documentId: { type: Schema.Types.ObjectId, ref: "Document" },
    module: {
      type: String,
      enum: ["reader", "tutor", "notes", "quiz", "flashcards", "map"],
      required: true,
    },
    topicName: { type: String },
    durationSeconds: { type: Number, min: 1, default: 60 },
    startedAt: { type: Date, default: () => new Date() },
    endedAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true }
);

studySessionSchema.index({ userId: 1, startedAt: -1 });
export const StudySession = mongoose.model<IStudySession>(
  "StudySession",
  studySessionSchema
);

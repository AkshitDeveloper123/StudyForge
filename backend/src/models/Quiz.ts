import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface IQuiz extends Document {
  userId: Types.ObjectId;
  documentIds: Types.ObjectId[];
  topicFocus?: string;
  title: string;
  difficulty: "easy" | "medium" | "hard" | "mixed";
  questionIds: Types.ObjectId[];
  practiceRevealAllowed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const quizSchema = new Schema<IQuiz>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    documentIds: [{ type: Schema.Types.ObjectId, ref: "Document" }],
    topicFocus: { type: String },
    title: { type: String, required: true, trim: true },
    difficulty: {
      type: String,
      enum: ["easy", "medium", "hard", "mixed"],
      default: "mixed",
    },
    questionIds: [{ type: Schema.Types.ObjectId, ref: "Question" }],
    practiceRevealAllowed: { type: Boolean, default: false },
  },
  { timestamps: true }
);

quizSchema.index({ userId: 1, createdAt: -1 });
export const Quiz = mongoose.model<IQuiz>("Quiz", quizSchema);

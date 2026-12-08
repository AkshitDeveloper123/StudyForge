import mongoose, { Schema, type Document, type Types } from "mongoose";

export type QuestionType =
  | "mcq_single"
  | "mcq_multi"
  | "true_false"
  | "fill_blank"
  | "short_answer"
  | "conceptual"
  | "application";

export interface IQuestion extends Document {
  userId: Types.ObjectId;
  quizId: Types.ObjectId;
  documentId?: Types.ObjectId;
  topicName: string;
  questionType: QuestionType;
  difficulty: "easy" | "medium" | "hard";
  prompt: string;
  options: string[];
  correctAnswer: string | string[];
  explanation: string;
  sourcePages: number[];
  createdAt: Date;
}

const questionSchema = new Schema<IQuestion>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    quizId: { type: Schema.Types.ObjectId, ref: "Quiz", required: true, index: true },
    documentId: { type: Schema.Types.ObjectId, ref: "Document" },
    topicName: { type: String, required: true, trim: true },
    questionType: {
      type: String,
      enum: [
        "mcq_single",
        "mcq_multi",
        "true_false",
        "fill_blank",
        "short_answer",
        "conceptual",
        "application",
      ],
      required: true,
    },
    difficulty: { type: String, enum: ["easy", "medium", "hard"], default: "medium" },
    prompt: { type: String, required: true },
    options: { type: [String], default: [] },
    correctAnswer: { type: Schema.Types.Mixed, required: true },
    explanation: { type: String, default: "" },
    sourcePages: { type: [Number], default: [] },
  },
  { timestamps: true }
);

questionSchema.index({ userId: 1, topicName: 1 });
export const Question = mongoose.model<IQuestion>("Question", questionSchema);

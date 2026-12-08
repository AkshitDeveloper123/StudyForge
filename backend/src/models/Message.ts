import mongoose, { Schema, type Document, type Types } from "mongoose";
import type { ExplanationStyle, TeachingMode } from "./UserLearningPreferences.js";

export interface IMessageCitation {
  sourceTag?: string;
  documentId: string;
  documentTitle: string;
  pageNumber: number;
  chunkIndex: number;
  score: number;
  snippet: string;
}

export interface IMessage extends Document {
  userId: Types.ObjectId;
  conversationId: Types.ObjectId;
  role: "user" | "assistant" | "system";
  content: string;
  teachingMode?: TeachingMode;
  explanationStyle?: ExplanationStyle;
  selectedTextContext?: string;
  selectedPage?: number;
  citations: IMessageCitation[];
  groundingSummary?: {
    inDocument: string;
    generalBackground: string;
    limitations: string;
  };
  providerUsed?: string;
  modelUsed?: string;
  createdAt: Date;
  updatedAt: Date;
}

const citationSchema = new Schema<IMessageCitation>(
  {
    sourceTag: String,
    documentId: { type: String, required: true },
    documentTitle: { type: String, required: true },
    pageNumber: { type: Number, required: true },
    chunkIndex: { type: Number, default: 0 },
    score: { type: Number, default: 0 },
    snippet: { type: String, default: "" },
  },
  { _id: false }
);

const messageSchema = new Schema<IMessage>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ["user", "assistant", "system"],
      required: true,
    },
    content: {
      type: String,
      required: true,
    },
    teachingMode: {
      type: String,
      enum: ["direct", "socratic"],
    },
    explanationStyle: {
      type: String,
      enum: [
        "simple",
        "detailed",
        "exam_oriented",
        "step_by_step_derivation",
        "examples_analogies",
      ],
    },
    selectedTextContext: { type: String },
    selectedPage: { type: Number },
    citations: {
      type: [citationSchema],
      default: [],
    },
    groundingSummary: {
      inDocument: String,
      generalBackground: String,
      limitations: String,
    },
    providerUsed: String,
    modelUsed: String,
  },
  { timestamps: true }
);

messageSchema.index({ conversationId: 1, createdAt: 1 });

export const Message = mongoose.model<IMessage>("Message", messageSchema);

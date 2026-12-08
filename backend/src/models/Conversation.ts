import mongoose, { Schema, type Document, type Types } from "mongoose";
import type { ExplanationStyle, TeachingMode } from "./UserLearningPreferences.js";

export interface IConversation extends Document {
  userId: Types.ObjectId;
  title: string;
  documentIds: Types.ObjectId[];
  teachingMode: TeachingMode;
  explanationStyle: ExplanationStyle;
  lastMessageAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const conversationSchema = new Schema<IConversation>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    documentIds: [
      {
        type: Schema.Types.ObjectId,
        ref: "Document",
      },
    ],
    teachingMode: {
      type: String,
      enum: ["direct", "socratic"],
      default: "direct",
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
      default: "detailed",
    },
    lastMessageAt: {
      type: Date,
      default: () => new Date(),
    },
  },
  { timestamps: true }
);

conversationSchema.index({ userId: 1, lastMessageAt: -1 });

export const Conversation = mongoose.model<IConversation>(
  "Conversation",
  conversationSchema
);

import mongoose, { Schema, type Document, type Types } from "mongoose";

export type TeachingMode = "direct" | "socratic";
export type ExplanationStyle =
  | "simple"
  | "detailed"
  | "exam_oriented"
  | "step_by_step_derivation"
  | "examples_analogies";
export type PreferredLlmProvider = "gemini" | "openai_compatible" | "ollama" | "local_only";

export interface IUserLearningPreferences extends Document {
  userId: Types.ObjectId;
  defaultTeachingMode: TeachingMode;
  defaultExplanationStyle: ExplanationStyle;
  preferredLlmProvider: PreferredLlmProvider;
  allowHostedAiProcessing: boolean;
  voiceEnabled: boolean;
  ttsRate: number;
  dailyReviewGoal: number;
  createdAt: Date;
  updatedAt: Date;
}

const preferencesSchema = new Schema<IUserLearningPreferences>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      index: true,
    },
    defaultTeachingMode: {
      type: String,
      enum: ["direct", "socratic"],
      default: "direct",
    },
    defaultExplanationStyle: {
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
    preferredLlmProvider: {
      type: String,
      enum: ["gemini", "openai_compatible", "ollama", "local_only"],
      default: "gemini",
    },
    allowHostedAiProcessing: {
      type: Boolean,
      default: true,
    },
    voiceEnabled: {
      type: Boolean,
      default: true,
    },
    ttsRate: {
      type: Number,
      min: 0.5,
      max: 2.0,
      default: 1.0,
    },
    dailyReviewGoal: {
      type: Number,
      min: 5,
      max: 200,
      default: 20,
    },
  },
  { timestamps: true }
);

export const UserLearningPreferences = mongoose.model<IUserLearningPreferences>(
  "UserLearningPreferences",
  preferencesSchema
);

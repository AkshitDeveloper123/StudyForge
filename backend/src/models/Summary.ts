import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface ISummary extends Document {
  userId: Types.ObjectId;
  documentId: Types.ObjectId;
  documentTitle: string;
  summaryType:
    | "quick"
    | "detailed"
    | "chapter"
    | "exam"
    | "bullets"
    | "concepts"
    | "definitions"
    | "formulas";
  contentMarkdown: string;
  sectionSummaries: Array<{
    sectionTitle: string;
    summaryMarkdown: string;
    sourcePages: number[];
  }>;
  sourcePages: number[];
  coverageNotice: string;
  createdAt: Date;
  updatedAt: Date;
}

const summarySchema = new Schema<ISummary>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    documentId: { type: Schema.Types.ObjectId, ref: "Document", required: true, index: true },
    documentTitle: { type: String, required: true },
    summaryType: {
      type: String,
      enum: [
        "quick",
        "detailed",
        "chapter",
        "exam",
        "bullets",
        "concepts",
        "definitions",
        "formulas",
      ],
      default: "detailed",
    },
    contentMarkdown: { type: String, required: true },
    sectionSummaries: {
      type: [
        {
          sectionTitle: String,
          summaryMarkdown: String,
          sourcePages: [Number],
        },
      ],
      default: [],
    },
    sourcePages: { type: [Number], default: [] },
    coverageNotice: { type: String, default: "" },
  },
  { timestamps: true }
);

summarySchema.index({ userId: 1, documentId: 1, createdAt: -1 });
export const Summary = mongoose.model<ISummary>("Summary", summarySchema);

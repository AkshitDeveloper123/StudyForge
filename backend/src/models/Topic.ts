import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface ITopic extends Document {
  userId: Types.ObjectId;
  documentId: Types.ObjectId;
  name: string;
  slug: string;
  parentSlug?: string | null;
  description: string;
  sourcePages: number[];
  isInferred: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const topicSchema = new Schema<ITopic>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    documentId: { type: Schema.Types.ObjectId, ref: "Document", required: true, index: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true },
    parentSlug: { type: String, default: null },
    description: { type: String, default: "" },
    sourcePages: { type: [Number], default: [] },
    isInferred: { type: Boolean, default: false },
  },
  { timestamps: true }
);

topicSchema.index({ userId: 1, documentId: 1, slug: 1 });
export const Topic = mongoose.model<ITopic>("Topic", topicSchema);

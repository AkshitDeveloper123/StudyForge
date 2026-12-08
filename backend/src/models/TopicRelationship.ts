import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface ITopicRelationship extends Document {
  userId: Types.ObjectId;
  documentId: Types.ObjectId;
  sourceSlug: string;
  targetSlug: string;
  relationType: "prerequisite" | "subtopic" | "related" | "contrasts";
  isInferred: boolean;
  evidenceSnippet: string;
  sourcePages: number[];
  createdAt: Date;
}

const topicRelationshipSchema = new Schema<ITopicRelationship>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    documentId: { type: Schema.Types.ObjectId, ref: "Document", required: true, index: true },
    sourceSlug: { type: String, required: true },
    targetSlug: { type: String, required: true },
    relationType: {
      type: String,
      enum: ["prerequisite", "subtopic", "related", "contrasts"],
      default: "related",
    },
    isInferred: { type: Boolean, default: false },
    evidenceSnippet: { type: String, default: "" },
    sourcePages: { type: [Number], default: [] },
  },
  { timestamps: true }
);

topicRelationshipSchema.index({ userId: 1, documentId: 1 });
export const TopicRelationship = mongoose.model<ITopicRelationship>(
  "TopicRelationship",
  topicRelationshipSchema
);

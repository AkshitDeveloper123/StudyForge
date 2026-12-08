import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface INoteSection {
  id: string;
  heading: string;
  contentMarkdown: string;
  sourcePages: number[];
}

export interface INote extends Document {
  userId: Types.ObjectId;
  documentIds: Types.ObjectId[];
  title: string;
  noteType:
    | "comprehensive"
    | "quick_revision"
    | "chapter"
    | "formula_sheet"
    | "definitions"
    | "comparison"
    | "exam";
  depth: "concise" | "standard" | "deep";
  sections: INoteSection[];
  tags: string[];
  isEdited: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const sectionSchema = new Schema<INoteSection>(
  {
    id: { type: String, required: true },
    heading: { type: String, required: true },
    contentMarkdown: { type: String, required: true },
    sourcePages: { type: [Number], default: [] },
  },
  { _id: false }
);

const noteSchema = new Schema<INote>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    documentIds: [{ type: Schema.Types.ObjectId, ref: "Document" }],
    title: { type: String, required: true, trim: true },
    noteType: {
      type: String,
      enum: [
        "comprehensive",
        "quick_revision",
        "chapter",
        "formula_sheet",
        "definitions",
        "comparison",
        "exam",
      ],
      default: "comprehensive",
    },
    depth: { type: String, enum: ["concise", "standard", "deep"], default: "standard" },
    sections: { type: [sectionSchema], default: [] },
    tags: { type: [String], default: [] },
    isEdited: { type: Boolean, default: false },
  },
  { timestamps: true }
);

noteSchema.index({ userId: 1, updatedAt: -1 });
export const Note = mongoose.model<INote>("Note", noteSchema);

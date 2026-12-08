import mongoose, { Schema, type Document, type Types } from "mongoose";

export interface IFlashcardCollection extends Document {
  userId: Types.ObjectId;
  documentId?: Types.ObjectId;
  name: string;
  description?: string;
  cardCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const flashcardCollectionSchema = new Schema<IFlashcardCollection>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    documentId: { type: Schema.Types.ObjectId, ref: "Document" },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, default: "" },
    cardCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

flashcardCollectionSchema.index({ userId: 1, updatedAt: -1 });
export const FlashcardCollection = mongoose.model<IFlashcardCollection>(
  "FlashcardCollection",
  flashcardCollectionSchema
);

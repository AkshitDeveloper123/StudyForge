import mongoose, { Schema, type Document as MongoDoc, type Types } from "mongoose";

export interface IDocumentChunk extends MongoDoc {
  userId: Types.ObjectId;
  documentId: Types.ObjectId;
  chromaId: string;
  pageNumber: number;
  chunkIndex: number;
  charStart: number;
  charEnd: number;
  tokenEstimate: number;
  extractionMethod: "pymupdf" | "ocr";
  previewText: string;
  createdAt: Date;
  updatedAt: Date;
}

const documentChunkSchema = new Schema<IDocumentChunk>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    documentId: {
      type: Schema.Types.ObjectId,
      ref: "Document",
      required: true,
      index: true,
    },
    chromaId: {
      type: String,
      required: true,
    },
    pageNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    chunkIndex: {
      type: Number,
      required: true,
      min: 0,
    },
    charStart: {
      type: Number,
      required: true,
      min: 0,
    },
    charEnd: {
      type: Number,
      required: true,
      min: 0,
    },
    tokenEstimate: {
      type: Number,
      required: true,
      min: 1,
    },
    extractionMethod: {
      type: String,
      enum: ["pymupdf", "ocr"],
      required: true,
    },
    previewText: {
      type: String,
      required: true,
    },
  },
  { timestamps: true }
);

documentChunkSchema.index({ documentId: 1, pageNumber: 1, chunkIndex: 1 });
documentChunkSchema.index({ userId: 1, documentId: 1 });

export const DocumentChunk = mongoose.model<IDocumentChunk>(
  "DocumentChunk",
  documentChunkSchema
);

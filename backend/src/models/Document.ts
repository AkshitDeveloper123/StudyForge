import mongoose, { Schema, type Document as MongoDoc, type Types } from "mongoose";

export type DocumentStatus = "queued" | "processing" | "ready" | "failed";

export interface IDocument extends MongoDoc {
  userId: Types.ObjectId;
  title: string;
  author?: string;
  originalFilename: string;
  storageKey: string;
  mimeType: string;
  fileSizeBytes: number;
  pageCount: number;
  ocrPagesCount: number;
  chunkCount: number;
  status: DocumentStatus;
  errorMessage?: string;
  isDemoData: boolean;
  lastOpenedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const documentSchema = new Schema<IDocument>(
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
      maxlength: 250,
    },
    author: {
      type: String,
      trim: true,
      default: "",
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
    },
    storageKey: {
      type: String,
      required: true,
    },
    mimeType: {
      type: String,
      required: true,
      default: "application/pdf",
    },
    fileSizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
    pageCount: {
      type: Number,
      default: 0,
    },
    ocrPagesCount: {
      type: Number,
      default: 0,
    },
    chunkCount: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ["queued", "processing", "ready", "failed"],
      default: "queued",
      index: true,
    },
    errorMessage: {
      type: String,
    },
    isDemoData: {
      type: Boolean,
      default: false,
    },
    lastOpenedAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

documentSchema.index({ userId: 1, createdAt: -1 });

export const StudyDocument = mongoose.model<IDocument>("Document", documentSchema);

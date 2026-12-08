import mongoose, { Schema, type Document as MongoDoc, type Types } from "mongoose";

export interface IProcessingJob extends MongoDoc {
  userId: Types.ObjectId;
  documentId: Types.ObjectId;
  jobType: "ingest" | "reprocess";
  status: "queued" | "processing" | "ready" | "failed";
  progressPercent: number;
  currentStep: string;
  startedAt?: Date;
  completedAt?: Date;
  errorMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}

const processingJobSchema = new Schema<IProcessingJob>(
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
    jobType: {
      type: String,
      enum: ["ingest", "reprocess"],
      default: "ingest",
    },
    status: {
      type: String,
      enum: ["queued", "processing", "ready", "failed"],
      default: "queued",
      index: true,
    },
    progressPercent: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    currentStep: {
      type: String,
      default: "Queued for extraction",
    },
    startedAt: { type: Date },
    completedAt: { type: Date },
    errorMessage: { type: String },
  },
  { timestamps: true }
);

processingJobSchema.index({ documentId: 1, createdAt: -1 });

export const ProcessingJob = mongoose.model<IProcessingJob>(
  "ProcessingJob",
  processingJobSchema
);

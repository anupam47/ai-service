import { Schema, model } from 'mongoose';

interface GeminiQuota {
  _id: string;
  requests: number;
  tokens: number;
  expiresAt: Date;
}

/* eslint-disable @typescript-eslint/no-unsafe-class-instance-assignment -- Mongoose supports plain object schema definitions. */
const geminiQuotaSchema = new Schema<GeminiQuota>(
  {
    _id: {
      type: String,
      required: true,
    },
    requests: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    tokens: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    collection: 'gemini_quotas',
    versionKey: false,
  },
);
/* eslint-enable @typescript-eslint/no-unsafe-class-instance-assignment */

geminiQuotaSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GeminiQuotaModel = model<GeminiQuota>('GeminiQuota', geminiQuotaSchema);

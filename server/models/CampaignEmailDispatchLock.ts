import mongoose, { Schema, Document } from 'mongoose';

export interface CampaignEmailDispatchLockDocument extends Document {
  key: string;
  owner: string;
  leaseUntil?: Date;
  nextAllowedAt?: Date;
  dispatchDay: string;
  dispatchesToday: number;
}

const CampaignEmailDispatchLockSchema = new Schema<CampaignEmailDispatchLockDocument>({
  key: { type: String, required: true, trim: true, maxlength: 40 },
  owner: { type: String, default: '' },
  leaseUntil: { type: Date, default: null },
  nextAllowedAt: { type: Date, default: null },
  dispatchDay: { type: String, default: '' },
  dispatchesToday: { type: Number, default: 0, min: 0 },
}, { timestamps: true, versionKey: false });

CampaignEmailDispatchLockSchema.index({ key: 1 }, { unique: true, name: 'campaign_email_dispatch_lock_key_unique' });

export const CampaignEmailDispatchLock = mongoose.models.CampaignEmailDispatchLock
  || mongoose.model<CampaignEmailDispatchLockDocument>('CampaignEmailDispatchLock', CampaignEmailDispatchLockSchema);

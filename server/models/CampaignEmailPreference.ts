import mongoose, { Schema, Document } from 'mongoose';

export interface CampaignEmailPreferenceDocument extends Document {
  partnerId: string;
  optedOutAt?: Date;
  source: string;
}

const CampaignEmailPreferenceSchema = new Schema<CampaignEmailPreferenceDocument>({
  partnerId: { type: String, required: true, uppercase: true, trim: true },
  optedOutAt: { type: Date, default: null },
  source: { type: String, default: 'UNSUBSCRIBE_LINK', maxlength: 40 },
}, { timestamps: true, versionKey: false });

CampaignEmailPreferenceSchema.index({ partnerId: 1 }, { unique: true, name: 'campaign_email_preference_partner_unique' });

export const CampaignEmailPreference = mongoose.models.CampaignEmailPreference
  || mongoose.model<CampaignEmailPreferenceDocument>('CampaignEmailPreference', CampaignEmailPreferenceSchema);

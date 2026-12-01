import mongoose, { Schema, Document } from 'mongoose';

export interface CampaignShortLinkDocument extends Document {
  token: string;
  campaignId: string;
  campaignSlug: string;
  partnerId: string;
  referralCode: string;
  subTeamTrackingId: string;
}

const CampaignShortLinkSchema = new Schema<CampaignShortLinkDocument>({
  token: { type: String, required: true, trim: true, minlength: 16, maxlength: 32 },
  campaignId: { type: String, required: true, trim: true },
  campaignSlug: { type: String, required: true, trim: true, maxlength: 120 },
  partnerId: { type: String, required: true, uppercase: true, trim: true },
  referralCode: { type: String, required: true, uppercase: true, trim: true },
  // Empty string is the canonical no-sub-team value so the unique context index is complete.
  subTeamTrackingId: { type: String, required: true, default: '', trim: true, maxlength: 120 },
}, { timestamps: true, versionKey: false });

CampaignShortLinkSchema.index({ token: 1 }, { unique: true, name: 'campaign_short_token_unique' });
CampaignShortLinkSchema.index(
  { campaignId: 1, partnerId: 1, referralCode: 1, subTeamTrackingId: 1 },
  { unique: true, name: 'campaign_short_context_unique' },
);

export const CampaignShortLink = mongoose.models.CampaignShortLink
  || mongoose.model<CampaignShortLinkDocument>('CampaignShortLink', CampaignShortLinkSchema);

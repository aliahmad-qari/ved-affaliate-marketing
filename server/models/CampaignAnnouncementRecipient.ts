import mongoose, { Schema, Document } from 'mongoose';

export type CampaignAnnouncementRecipientState = 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED' | 'SKIPPED' | 'UNKNOWN';

export interface CampaignAnnouncementRecipientDocument extends Document {
  eventId: string;
  partnerId: string;
  state: CampaignAnnouncementRecipientState;
  reason: string;
  attemptCount: number;
  manualRetryCount: number;
  nextAttemptAt?: Date;
  leaseUntil?: Date;
  unsubscribeTokenHash?: string;
  sentAt?: Date;
  lastErrorCode?: string;
}

const CampaignAnnouncementRecipientSchema = new Schema<CampaignAnnouncementRecipientDocument>({
  eventId: { type: String, required: true, trim: true },
  partnerId: { type: String, required: true, uppercase: true, trim: true },
  state: { type: String, enum: ['PENDING', 'PROCESSING', 'SENT', 'FAILED', 'SKIPPED', 'UNKNOWN'], default: 'PENDING', required: true },
  reason: { type: String, default: '', maxlength: 80 },
  attemptCount: { type: Number, default: 0, min: 0 },
  manualRetryCount: { type: Number, default: 0, min: 0, max: 2 },
  nextAttemptAt: { type: Date, default: null },
  leaseUntil: { type: Date, default: null },
  unsubscribeTokenHash: { type: String, select: false },
  sentAt: { type: Date, default: null },
  lastErrorCode: { type: String, default: '', maxlength: 60 },
}, { timestamps: true, versionKey: false });

CampaignAnnouncementRecipientSchema.index(
  { eventId: 1, partnerId: 1 },
  { unique: true, name: 'campaign_email_recipient_event_partner_unique' },
);
CampaignAnnouncementRecipientSchema.index(
  { eventId: 1, state: 1, nextAttemptAt: 1, leaseUntil: 1, createdAt: 1 },
  { name: 'campaign_email_recipient_worker' },
);
CampaignAnnouncementRecipientSchema.index(
  { unsubscribeTokenHash: 1 },
  { unique: true, sparse: true, name: 'campaign_email_unsubscribe_token_unique' },
);

export const CampaignAnnouncementRecipient = mongoose.models.CampaignAnnouncementRecipient
  || mongoose.model<CampaignAnnouncementRecipientDocument>('CampaignAnnouncementRecipient', CampaignAnnouncementRecipientSchema);

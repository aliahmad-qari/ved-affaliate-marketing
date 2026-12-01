import mongoose, { Schema, Document } from 'mongoose';

export type CampaignAnnouncementState = 'PREPARING' | 'SENDING' | 'COMPLETE' | 'BLOCKED';

export interface CampaignAnnouncementEventDocument extends Document {
  campaignId?: string;
  announcementKey: string;
  kind: 'INITIAL_COMBINED' | 'FIRST_PUBLICATION';
  idempotencyKey: string;
  campaignSnapshot: Record<string, unknown> | Array<Record<string, unknown>>;
  recipientCutoffId: string;
  state: CampaignAnnouncementState;
  recipientCursor: string;
  leaseOwner: string;
  leaseUntil?: Date;
  nextAttemptAt?: Date;
  requestedBy: string;
  source: 'AUTO_LIVE' | 'ADMIN_CONFIRMED';
  createdAt: Date;
  updatedAt: Date;
}

const CampaignAnnouncementEventSchema = new Schema<CampaignAnnouncementEventDocument>({
  campaignId: { type: String, trim: true, default: undefined },
  announcementKey: { type: String, required: true, trim: true },
  kind: { type: String, enum: ['INITIAL_COMBINED', 'FIRST_PUBLICATION'], required: true },
  idempotencyKey: { type: String, required: true, trim: true },
  campaignSnapshot: { type: Schema.Types.Mixed, required: true },
  recipientCutoffId: { type: String, default: '' },
  state: { type: String, enum: ['PREPARING', 'SENDING', 'COMPLETE', 'BLOCKED'], default: 'PREPARING', required: true },
  recipientCursor: { type: String, default: '' },
  leaseOwner: { type: String, default: '' },
  leaseUntil: { type: Date, default: null },
  nextAttemptAt: { type: Date, default: null },
  requestedBy: { type: String, default: '' },
  source: { type: String, enum: ['AUTO_LIVE', 'ADMIN_CONFIRMED'], required: true },
}, { timestamps: true, versionKey: false });

CampaignAnnouncementEventSchema.index({ announcementKey: 1 }, { unique: true, name: 'campaign_email_event_announcement_unique' });
CampaignAnnouncementEventSchema.index(
  { state: 1, nextAttemptAt: 1, leaseUntil: 1, createdAt: 1 },
  { name: 'campaign_email_event_worker' },
);

export const CampaignAnnouncementEvent = mongoose.models.CampaignAnnouncementEvent
  || mongoose.model<CampaignAnnouncementEventDocument>('CampaignAnnouncementEvent', CampaignAnnouncementEventSchema);

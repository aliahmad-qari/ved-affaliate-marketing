import mongoose, { Schema, Document } from 'mongoose';
import { ICampaign } from '../types/index.ts';

export interface CampaignDocument extends ICampaign, Document {}

const CampaignSchema: Schema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Campaign name is required'],
      trim: true,
    },
    slug: {
      type: String,
      required: [true, 'Slug is required'],
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    companyName: {
      type: String,
      required: [true, 'Company / Brand name is required'],
      trim: true,
    },
    campaignType: {
      type: String,
      required: [true, 'Campaign category is required'],
      maxlength: 60,
      default: 'Demat & Trading',
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
      trim: true,
    },
    requiredAction: {
      type: String,
      required: [true, 'Required partner action is required'],
      trim: true,
    },
    payout: {
      type: Number,
      default: null, // Admin-configured, null by default in milestone 1
    },
    payoutType: { type: String, enum: ['FIXED', 'PERCENTAGE'], default: 'FIXED' },
    payoutBasis: { type: String, enum: ['LOAN_DISBURSED_AMOUNT', 'INSURANCE_ELIGIBLE_PREMIUM'] },
    payoutPercentage: { type: Number, min: 0, max: 100 },
    currency: {
      type: String,
      default: 'INR',
    },
    payoutTerms: {
      type: String,
      default: 'Subject to Admin manual lead verification',
    },
    rules: {
      type: [String],
      default: [],
    },
    terms: {
      eligibility: { type: String, trim: true, maxlength: 2000, default: '' },
      validationRejection: { type: String, trim: true, maxlength: 2000, default: '' },
      payoutTimeline: { type: String, trim: true, maxlength: 2000, default: '' },
      duplicateFraudRules: { type: String, trim: true, maxlength: 2000, default: '' },
    },
    status: {
      type: String,
      enum: ['LIVE', 'PAUSED', 'DRAFT', 'ENDED'],
      default: 'LIVE',
      index: true,
    },
    // Durable, first-publication notification intent. Only a genuine first
    // publication while the feature is enabled is queued; old LIVE campaigns
    // and later pause/resume cycles never acquire a pending intent.
    firstPublicationAnnouncementState: { type: String, enum: ['NEVER_PUBLISHED', 'PENDING', 'ENQUEUED', 'DISABLED'], default: undefined },
    firstPublicationAnnouncementEventId: { type: String, default: undefined },
    logoUrl: {
      type: String,
      default: '',
    },
    logoImage: {
      type: new Schema({
        data: { type: Buffer, required: true },
        contentType: { type: String, enum: ['image/png', 'image/jpeg', 'image/webp'], required: true },
        version: { type: String, required: true },
      }, { _id: false }),
      select: false,
    },
    baseTrackingUrl: {
      type: String,
      default: '',
      select: false, // Never exposed publicly by default
    },
    startDate: {
      type: Date,
      default: Date.now,
    },
    endDate: {
      type: Date,
      default: null,
    },
    isFeatured: {
      type: Boolean,
      default: false,
      index: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: function (_doc, ret: Record<string, any>) {
        // Strip sensitive internal fields from output
        delete ret.baseTrackingUrl;
        delete ret.logoImage;
        delete ret.firstPublicationAnnouncementState;
        delete ret.firstPublicationAnnouncementEventId;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Prevent model overwrite in development HMR / reload
export const Campaign = mongoose.models.Campaign || mongoose.model<CampaignDocument>('Campaign', CampaignSchema);

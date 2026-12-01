import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { v2 as cloudinary } from 'cloudinary';
import { fileTypeFromBuffer } from 'file-type';
import crypto from 'node:crypto';
import { Campaign } from '../models/Campaign.ts';
import { Partner } from '../models/Partner.ts';
import { SupportTicket } from '../models/SupportTicket.ts';
import { AppSetting } from '../models/AppSetting.ts';
import { Notification } from '../models/Notification.ts';
import { AuditLog } from '../models/AuditLog.ts';
import { Lead } from '../models/Lead.ts';
import { WalletTransaction } from '../models/WalletTransaction.ts';
import { notifyPartners, writeAudit } from '../services/adminServices.ts';
import { campaignCategories, DEFAULT_TICKER_MESSAGE } from '../../shared/campaignCategories.ts';
import { validateKyc } from '../utils/kyc.ts';
import { isValidPayoutAmount } from '../services/partnerPayout.ts';
import { adminApprovedReferralLeadCriteria } from '../services/referralReward.ts';
import { REFERRAL_REWARD_AMOUNT_INR, REFERRAL_REWARD_REQUIRED_LEADS } from '../../shared/referralReward.ts';
import { isEligiblePercentageCampaign, isValidPercentageRate } from '../services/percentagePayout.ts';
import { announcementStateForCampaignCreate, announcementStateForFirstPublication, campaignEmailNotificationsEnabled } from '../services/campaignEmailNotifications.ts';

const campaignFields = ['name', 'slug', 'companyName', 'campaignType', 'description', 'requiredAction', 'payout', 'payoutType', 'payoutBasis', 'payoutPercentage', 'currency', 'payoutTerms', 'rules', 'terms', 'status', 'logoUrl', 'baseTrackingUrl', 'startDate', 'endDate', 'isFeatured', 'sortOrder'];
const termFields = ['eligibility', 'validationRejection', 'payoutTimeline', 'duplicateFraudRules'] as const;
const cleanCampaignInput = (body: Record<string, any>) => {
  const input: Record<string, any> = Object.fromEntries(
    campaignFields.filter((field) => body[field] !== undefined).map((field) => [field, body[field]]),
  );
  if (input.terms !== undefined) {
    const source = input.terms && typeof input.terms === 'object' ? input.terms : {};
    input.terms = Object.fromEntries(
      termFields.map((field) => [field, typeof source[field] === 'string' ? source[field].trim().slice(0, 2000) : '']),
    );
  }
  // The form sends '' for unset dates, which Mongoose cannot cast.
  if (input.startDate === '') delete input.startDate;
  if (input.endDate === '') input.endDate = null;
  return input;
};

const validPayoutAmount = (payout: number): boolean =>
  Number.isFinite(payout) && payout >= 0 && Math.abs(payout * 100 - Math.round(payout * 100)) < 1e-6;

const pageOptions = (req: Request) => {
  const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || '50'), 10) || 50));
  return { page, limit, skip: (page - 1) * limit };
};

const validHttpUrl = (value: string): boolean => {
  try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
};

// Seeded campaigns store site-relative logo paths such as /logos/angelone.svg.
const validLogoUrl = (value: string): boolean => /^\/(?!\/)[\w./-]*$/.test(value) || validHttpUrl(value);

function validateCampaignPayout(input: Record<string, any>, fallback?: any): string | null {
  const type = input.payoutType ?? fallback?.payoutType ?? 'FIXED';
  if (type === 'FIXED') {
    if (input.payoutPercentage != null && input.payoutPercentage !== '' || input.payoutBasis) return 'Fixed campaigns cannot include percentage payout settings.';
    return null;
  }
  if (type !== 'PERCENTAGE') return 'Choose a supported payout type.';
  const config = { ...fallback, ...input, payoutType: type };
  if (!isEligiblePercentageCampaign(config)) return 'Percentage payouts are supported only for matching Loan or Insurance campaigns and their verified basis.';
  if (!isValidPercentageRate(Number(config.payoutPercentage))) return 'Enter a percentage greater than 0 and no greater than 100, with up to four decimal places.';
  if (input.payout !== undefined && input.payout !== null && Number(input.payout) !== 0) return 'Percentage campaigns do not use a fixed rupee payout.';
  input.payout = null;
  input.payoutPercentage = Number(config.payoutPercentage);
  return null;
}

const serializeAdminCampaign = (campaign: any) => {
  const serialized = campaign.toObject({ transform: false });
  delete serialized.__v;
  delete serialized.logoImage;
  return serialized;
};

export const getAdminCampaigns = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const campaigns = await Campaign.find().select('+baseTrackingUrl').sort({ sortOrder: 1, createdAt: -1 }).exec();
    res.json({ success: true, data: campaigns.map(serializeAdminCampaign) });
  } catch (error) { next(error); }
};

const validCategory = async (value: unknown) => {
  if (typeof value !== 'string' || value.length > 60) return false;
  const settings: any = await AppSetting.findOne({ key: 'business' }).select('campaignCategories').lean().exec();
  return campaignCategories(settings?.campaignCategories).includes(value.trim());
};

export const createAdminCampaign = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const input = cleanCampaignInput(req.body);
    const payoutError = validateCampaignPayout(input);
    if (payoutError) { res.status(400).json({ success: false, message: payoutError }); return; }
    if (input.payout !== undefined && input.payout !== null) {
      const payout = Number(input.payout);
      if (!validPayoutAmount(payout)) {
        res.status(400).json({ success: false, message: 'Payout must be a non-negative amount with at most two decimals.' });
        return;
      }
      input.payout = Math.round(payout * 100) / 100;
    }
    if (input.logoUrl && !validLogoUrl(input.logoUrl)) {
      res.status(400).json({ success: false, message: 'Campaign logo URL must be HTTP, HTTPS, or a site path starting with /.' });
      return;
    }
    if (input.baseTrackingUrl && !validHttpUrl(input.baseTrackingUrl)) {
      res.status(400).json({ success: false, message: 'Base tracking URL must be HTTP or HTTPS.' });
      return;
    }
    if (input.campaignType !== undefined && !(await validCategory(input.campaignType))) {
      res.status(400).json({ success: false, message: 'Choose a configured campaign category from Settings.' }); return;
    }
    input.firstPublicationAnnouncementState = announcementStateForCampaignCreate(input.status ?? 'LIVE', campaignEmailNotificationsEnabled());
    const campaign = await Campaign.create(input);
    await writeAudit(req, 'CAMPAIGN_CREATED', 'Campaign', String(campaign._id), undefined, { name: campaign.name, payout: campaign.payout });
    if (campaign.status === 'LIVE') {
      const partners = await Partner.find({ accountStatus: 'ACTIVE' }).select('partnerId').lean().exec();
      await notifyPartners(partners.map((partner) => partner.partnerId), 'NEW_CAMPAIGN', 'New campaign available', `${campaign.name} is now available.` , 'CAMPAIGN', String(campaign._id));
      // The intent is stored with the campaign itself; the worker recovers it
      // asynchronously, even if audit or unrelated follow-up work fails.
    }
    res.status(201).json({ success: true, data: serializeAdminCampaign(campaign) });
  } catch (error) { next(error); }
};

export const updateAdminCampaign = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const updates = cleanCampaignInput(req.body);
    if (updates.payout !== undefined && updates.payout !== null) {
      const payout = Number(updates.payout);
      if (!validPayoutAmount(payout)) {
        res.status(400).json({ success: false, message: 'Payout must be a non-negative amount with at most two decimals.' });
        return;
      }
      updates.payout = Math.round(payout * 100) / 100;
    }
    if (updates.logoUrl && !validLogoUrl(updates.logoUrl)) {
      res.status(400).json({ success: false, message: 'Campaign logo URL must be HTTP, HTTPS, or a site path starting with /.' });
      return;
    }
    if (updates.baseTrackingUrl && !validHttpUrl(updates.baseTrackingUrl)) {
      res.status(400).json({ success: false, message: 'Base tracking URL must be HTTP or HTTPS.' });
      return;
    }
    const before: any = await Campaign.findById(req.params.id).select('+baseTrackingUrl').exec();
    if (!before) {
      res.status(404).json({ success: false, message: 'Campaign not found.' });
      return;
    }
    if (updates.campaignType !== undefined && updates.campaignType !== before.campaignType && !(await validCategory(updates.campaignType))) {
      res.status(400).json({ success: false, message: 'Choose a configured campaign category from Settings.' }); return;
    }
    if (updates.payoutType === 'FIXED') { updates.payoutBasis = null; updates.payoutPercentage = null; }
    const payoutError = validateCampaignPayout(updates, before);
    if (payoutError) { res.status(400).json({ success: false, message: payoutError }); return; }
    const oldPayout = before.payout;
    const firstPublicationState = announcementStateForFirstPublication(updates.status, before.firstPublicationAnnouncementState, campaignEmailNotificationsEnabled());
    if (firstPublicationState) updates.firstPublicationAnnouncementState = firstPublicationState;
    const campaign: any = await Campaign.findByIdAndUpdate(req.params.id, { $set: updates }, { new: true, runValidators: true }).select('+baseTrackingUrl').exec();
    await writeAudit(req, 'CAMPAIGN_UPDATED', 'Campaign', String(campaign._id), { name: before.name, payout: oldPayout, status: before.status }, { name: campaign.name, payout: campaign.payout, status: campaign.status });
    if (updates.payout !== undefined && updates.payout !== oldPayout) {
      const partners = await Partner.find({ accountStatus: 'ACTIVE' }).select('partnerId').lean().exec();
      await notifyPartners(partners.map((partner) => partner.partnerId), 'CAMPAIGN_RATE_CHANGE', 'Campaign payout updated', `${campaign.name} payout terms have changed.`, 'CAMPAIGN', String(campaign._id));
    }
    if (updates.status === 'LIVE' && before.status !== 'LIVE') {
      const partners = await Partner.find({ accountStatus: 'ACTIVE' }).select('partnerId').lean().exec();
      await notifyPartners(partners.map((partner) => partner.partnerId), 'NEW_CAMPAIGN', 'Campaign is now live', `${campaign.name} is now available.`, 'CAMPAIGN', String(campaign._id));
    }
    res.json({ success: true, data: serializeAdminCampaign(campaign) });
  } catch (error) { next(error); }
};

export const archiveAdminCampaign = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const campaign: any = await Campaign.findById(req.params.id).select('+baseTrackingUrl').exec();
    if (!campaign) {
      res.status(404).json({ success: false, message: 'Campaign not found.' });
      return;
    }
    const previousStatus = campaign.status;
    campaign.status = 'ENDED';
    await campaign.save();
    await writeAudit(req, 'CAMPAIGN_ARCHIVED', 'Campaign', String(campaign._id), { status: previousStatus }, { status: 'ENDED' });
    res.json({ success: true, data: serializeAdminCampaign(campaign) });
  } catch (error) { next(error); }
};

export const uploadCampaignLogo = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const campaign: any = await Campaign.findById(req.params.id).exec();
    if (!campaign) {
      res.status(404).json({ success: false, message: 'Campaign not found.' });
      return;
    }
    if (!req.file || req.file.size > 3 * 1024 * 1024) {
      res.status(400).json({ success: false, message: 'Provide an image file no larger than 3 MB.' });
      return;
    }
    const fileType = await fileTypeFromBuffer(req.file.buffer);
    if (!fileType || !['image/png', 'image/jpeg', 'image/webp'].includes(fileType.mime)) {
      res.status(400).json({ success: false, message: 'Only verified PNG, JPEG, and WebP images are accepted.' });
      return;
    }
    const oldUrl = campaign.logoUrl;
    if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
      cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });
      const uploaded: any = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({ folder: 'ved-affiliate/campaigns', resource_type: 'image', allowed_formats: ['png', 'jpg', 'jpeg', 'webp'] }, (error, result) => error ? reject(error) : resolve(result));
        stream.end(req.file!.buffer);
      });
      campaign.logoUrl = uploaded.secure_url;
      campaign.set('logoImage', undefined);
    } else {
      // Save bounded image bytes and their public URL atomically in the existing database.
      const version = crypto.randomUUID();
      campaign.set('logoImage', { data: req.file.buffer, contentType: fileType.mime, version });
      const origin = new URL(process.env.RENDER_EXTERNAL_URL || `${req.protocol}://${req.get('host')}`).origin;
      campaign.logoUrl = `${origin}/api/public/campaigns/logos/${campaign._id}/${version}`;
    }
    await campaign.save();
    await writeAudit(req, 'CAMPAIGN_LOGO_UPDATED', 'Campaign', String(campaign._id), { logoUrl: oldUrl }, { logoUrl: campaign.logoUrl });
    res.json({ success: true, data: serializeAdminCampaign(campaign) });
  } catch (error) { next(error); }
};

export const listAdminPartners = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { page, limit, skip } = pageOptions(req);
    const query: Record<string, any> = {};
    if (typeof req.query.status === 'string') query.accountStatus = req.query.status.toUpperCase();
    if (typeof req.query.kycStatus === 'string') query.kycStatus = req.query.kycStatus.toUpperCase();
    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const value = req.query.search.trim().slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [{ fullName: new RegExp(value, 'i') }, { email: new RegExp(value, 'i') }, { partnerId: new RegExp(value, 'i') }, { mobile: new RegExp(value, 'i') }];
    }
    const [docs, total] = await Promise.all([Partner.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).exec(), Partner.countDocuments(query)]);
    const performanceRows = await Lead.aggregate([
      { $match: { partnerId: { $in: docs.map((doc) => doc.partnerId) } } },
      { $group: { _id: '$partnerId', totalLeads: { $sum: 1 }, approvedLeads: { $sum: { $cond: [{ $in: ['$status', ['APPROVED', 'PAID']] }, 1, 0] } }, pendingLeads: { $sum: { $cond: [{ $in: ['$status', ['PENDING', 'VERIFIED']] }, 1, 0] } }, earnings: { $sum: { $cond: [{ $and: [{ $in: ['$status', ['APPROVED', 'PAID']] }, { $or: [{ $ne: ['$payoutTypeSnapshot', 'PERCENTAGE'] }, { $eq: ['$payoutCommission.state', 'AVAILABLE'] }] }] }, '$payoutSnapshot', 0] } } } },
    ]).exec();
    const performance = new Map(performanceRows.map((row: any) => [row._id, row]));
    res.json({ success: true, data: docs.map((doc) => ({ ...doc.toJSON(), performance: performance.get(doc.partnerId) || { totalLeads: 0, approvedLeads: 0, pendingLeads: 0, earnings: 0 } })), total, page, totalPages: Math.ceil(total / limit) || 1 });
  } catch (error) { next(error); }
};

export const getAdminPartnerKyc = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const partner: any = await Partner.findById(req.params.id).select('+pan +bankDetails.accountNumber').exec();
    if (!partner) {
      res.status(404).json({ success: false, message: 'Partner not found.' });
      return;
    }
    await writeAudit(req, 'PARTNER_KYC_VIEWED', 'Partner', String(partner._id));
    res.json({ success: true, data: { partnerId: partner.partnerId, fullName: partner.fullName, pan: partner.pan, bankDetails: partner.bankDetails, upiId: partner.upiId, kycStatus: partner.kycStatus } });
  } catch (error) { next(error); }
};

export const updateAdminPartner = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const allowedStatuses = ['ACTIVE', 'INACTIVE', 'SUSPENDED', 'PENDING'];
    const allowedKyc = ['PENDING', 'VERIFIED', 'REJECTED'];
    const update: Record<string, any> = {};
    if (req.body.accountStatus !== undefined && allowedStatuses.includes(req.body.accountStatus)) update.accountStatus = req.body.accountStatus;
    else if (req.body.accountStatus !== undefined) {
      res.status(400).json({ success: false, message: 'Invalid account status.' });
      return;
    }
    if (req.body.kycStatus !== undefined && allowedKyc.includes(req.body.kycStatus)) {
      update.kycStatus = req.body.kycStatus;
      update.kycRejectionReason = req.body.kycStatus === 'REJECTED' ? String(req.body.kycRejectionReason || '').trim().slice(0, 1000) : '';
      if (req.body.kycStatus === 'REJECTED' && !update.kycRejectionReason) {
        res.status(400).json({ success: false, message: 'A rejection reason is required.' });
        return;
      }
    } else if (req.body.kycStatus !== undefined) {
      res.status(400).json({ success: false, message: 'Invalid KYC status.' });
      return;
    }
    if (!Object.keys(update).length) {
      res.status(400).json({ success: false, message: 'No valid partner status changes were provided.' });
      return;
    }
    const before: any = await Partner.findById(req.params.id).exec();
    if (!before) {
      res.status(404).json({ success: false, message: 'Partner not found.' });
      return;
    }
    if (update.kycStatus === 'VERIFIED' && Object.keys(validateKyc(before)).length) {
      res.status(400).json({ success: false, message: 'The partner must submit complete, valid PAN, bank and UPI details before KYC can be verified.' });
      return;
    }
    const partner: any = update.kycStatus === 'VERIFIED'
      ? await Partner.findOneAndUpdate({ _id: req.params.id, updatedAt: before.updatedAt }, { $set: update }, { new: true, runValidators: true }).exec()
      : await Partner.findByIdAndUpdate(req.params.id, { $set: update }, { new: true, runValidators: true }).exec();
    if (!partner) {
      res.status(409).json({ success: false, message: 'KYC details changed during review. Reload and review the latest details.' });
      return;
    }
    if (before.accountStatus !== partner.accountStatus && partner.accountStatus === 'SUSPENDED') {
      await Partner.updateOne({ _id: partner._id }, { $set: { sessionsInvalidatedAt: new Date() } }).exec();
    }
    await writeAudit(req, 'PARTNER_STATUS_UPDATED', 'Partner', String(partner._id), { accountStatus: before.accountStatus, kycStatus: before.kycStatus }, { accountStatus: partner.accountStatus, kycStatus: partner.kycStatus });
    await notifyPartners([partner.partnerId], 'ACCOUNT_UPDATE', 'Partner account updated', `Your account/KYC status is now ${partner.accountStatus} / ${partner.kycStatus}.`, 'PARTNER', String(partner._id));
    res.json({ success: true, data: partner.toJSON() });
  } catch (error) { next(error); }
};

export const updateAdminPartnerPayoutSettings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const { defaultPayout, campaignOverrides, defaultPayoutPercentage, campaignPercentageOverrides, expectedUpdatedAt } = req.body || {};
  if ((defaultPayout !== null && !isValidPayoutAmount(defaultPayout))
    || !Array.isArray(campaignOverrides)
    || campaignOverrides.length > 100
    || (defaultPayoutPercentage !== undefined && defaultPayoutPercentage !== null && !isValidPercentageRate(defaultPayoutPercentage))
    || (campaignPercentageOverrides !== undefined && (!Array.isArray(campaignPercentageOverrides) || campaignPercentageOverrides.length > 100))
    || typeof expectedUpdatedAt !== 'string'
    || !Number.isFinite(Date.parse(expectedUpdatedAt))) {
    res.status(400).json({ success: false, message: 'Provide valid payout settings and the partner version being edited.' });
    return;
  }

  const ids = new Set<string>();
  const normalizedOverrides: Array<{ campaignId: string; payout: number }> = [];
  for (const entry of campaignOverrides) {
    if (!entry || typeof entry.campaignId !== 'string' || !mongoose.Types.ObjectId.isValid(entry.campaignId)
      || !isValidPayoutAmount(entry.payout) || ids.has(entry.campaignId)) {
      res.status(400).json({ success: false, message: 'Campaign overrides must use unique campaign IDs and valid non-negative amounts with at most two decimals.' });
      return;
    }
    ids.add(entry.campaignId);
    normalizedOverrides.push({ campaignId: entry.campaignId, payout: Math.round(entry.payout * 100) / 100 });
  }

  const percentageIds = new Set<string>();
  const normalizedPercentageOverrides: Array<{ campaignId: string; percentage: number }> = [];
  for (const entry of campaignPercentageOverrides || []) {
    if (!entry || typeof entry.campaignId !== 'string' || !mongoose.Types.ObjectId.isValid(entry.campaignId)
      || !isValidPercentageRate(entry.percentage) || percentageIds.has(entry.campaignId)) {
      res.status(400).json({ success: false, message: 'Percentage overrides must use unique campaign IDs and rates greater than 0 and no greater than 100.' }); return;
    }
    percentageIds.add(entry.campaignId);
    normalizedPercentageOverrides.push({ campaignId: entry.campaignId, percentage: entry.percentage });
  }

  try {
    if (ids.size) {
      const matching = await Campaign.countDocuments({ _id: { $in: [...ids] } }).exec();
      if (matching !== ids.size) {
        res.status(400).json({ success: false, message: 'One or more campaign overrides refer to an unknown campaign.' });
        return;
      }
    }
    if (percentageIds.size) {
      const matches: any[] = await Campaign.find({ _id: { $in: [...percentageIds] } }).select('_id campaignType payoutType payoutBasis').lean().exec();
      if (matches.length !== percentageIds.size || matches.some(campaign => campaign.payoutType !== 'PERCENTAGE' || !isEligiblePercentageCampaign(campaign))) {
        res.status(400).json({ success: false, message: 'Percentage overrides may only target configured eligible Loan or Insurance percentage campaigns.' }); return;
      }
    }

    const payoutSettings = {
      ...(defaultPayout === null ? {} : { defaultPayout: Math.round(defaultPayout * 100) / 100 }),
      campaignOverrides: normalizedOverrides,
      ...(defaultPayoutPercentage === undefined ? {} : defaultPayoutPercentage === null ? {} : { defaultPayoutPercentage }),
      campaignPercentageOverrides: campaignPercentageOverrides === undefined ? undefined : normalizedPercentageOverrides,
    };
    const expectedVersion = new Date(expectedUpdatedAt);
    const session = await mongoose.startSession();
    try {
      let result: any = null;
      await session.withTransaction(async () => {
        const before: any = await Partner.findById(req.params.id).session(session).exec();
        if (!before) throw Object.assign(new Error('Partner not found.'), { status: 404 });
        if (!before.updatedAt || new Date(before.updatedAt).getTime() !== expectedVersion.getTime()) {
          throw Object.assign(new Error('Partner data changed while editing. Reload the partner and try again.'), { status: 409 });
        }
        if (payoutSettings.campaignPercentageOverrides === undefined) delete payoutSettings.campaignPercentageOverrides;
        if (payoutSettings.defaultPayoutPercentage === undefined) {
          if (before.payoutSettings?.defaultPayoutPercentage !== undefined) payoutSettings.defaultPayoutPercentage = before.payoutSettings.defaultPayoutPercentage;
        }
        if (payoutSettings.campaignPercentageOverrides === undefined && before.payoutSettings?.campaignPercentageOverrides) payoutSettings.campaignPercentageOverrides = before.payoutSettings.campaignPercentageOverrides;
        const updated: any = await Partner.findOneAndUpdate(
          { _id: before._id, updatedAt: before.updatedAt },
          { $set: { payoutSettings } },
          { new: true, runValidators: true, session },
        ).exec();
        if (!updated) throw Object.assign(new Error('Partner data changed while editing. Reload the partner and try again.'), { status: 409 });
        await AuditLog.create([{
          adminId: String(req.user._id), adminEmail: req.user.email, action: 'PARTNER_PAYOUT_SETTINGS_UPDATED',
          entityType: 'Partner', entityId: String(before._id),
          before: { payoutSettings: before.payoutSettings || null }, after: { payoutSettings }, ipAddress: req.ip,
        }], { session });
        result = { partnerId: updated.partnerId, payoutSettings: updated.payoutSettings || null, updatedAt: updated.updatedAt };
      });
      res.json({ success: true, data: result });
    } finally { await session.endSession(); }
  } catch (error) { next(error); }
};

export const getBusinessSettings = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const settings: any = await AppSetting.findOne({ key: 'business' }).lean().exec();
    res.json({ success: true, data: { ...settings, minimumWithdrawalAmount: settings?.minimumWithdrawalAmount ?? 200, tickerMessage: settings?.tickerMessage ?? DEFAULT_TICKER_MESSAGE, campaignCategories: campaignCategories(settings?.campaignCategories) } });
  } catch (error) { next(error); }
};

export const updateBusinessSettings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const updates: Record<string, any> = {};
    if (req.body.minimumWithdrawalAmount !== undefined) {
      const amount = Number(req.body.minimumWithdrawalAmount);
      if (!Number.isFinite(amount) || amount < 200 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
        res.status(400).json({ success: false, message: 'Minimum withdrawal must be at least ₹200 with no more than two decimals.' }); return;
      }
      updates.minimumWithdrawalAmount = amount;
    }
    if (req.body.tickerMessage !== undefined) {
      if (typeof req.body.tickerMessage !== 'string' || req.body.tickerMessage.length > 500 || /[\u0000-\u001f]/.test(req.body.tickerMessage)) {
        res.status(400).json({ success: false, message: 'Ticker message must be a single line, up to 500 characters.' }); return;
      }
      updates.tickerMessage = req.body.tickerMessage.trim();
    }
    if (req.body.campaignCategories !== undefined) {
      const values = req.body.campaignCategories;
      if (!Array.isArray(values) || values.length > 30 || values.some(value => typeof value !== 'string' || !value.trim() || value.trim().length > 60 || /[<>\u0000-\u001f]/.test(value))) {
        res.status(400).json({ success: false, message: 'Provide up to 30 categories, each 1–60 characters.' }); return;
      }
      updates.campaignCategories = campaignCategories(values);
      if (updates.campaignCategories.length > 30) { res.status(400).json({ success: false, message: 'A maximum of 30 categories is supported, including the six default categories.' }); return; }
    }
    if (!Object.keys(updates).length) { res.status(400).json({ success: false, message: 'No valid website settings supplied.' }); return; }
    const previous: any = await AppSetting.findOne({ key: 'business' }).lean().exec();
    const settings: any = await AppSetting.findOneAndUpdate({ key: 'business' }, { $set: { ...updates, updatedBy: String(req.user._id) } }, { upsert: true, new: true, runValidators: true }).lean().exec();
    const before = Object.fromEntries(Object.keys(updates).map(key => [key, previous?.[key] ?? null]));
    await writeAudit(req, 'BUSINESS_SETTINGS_UPDATED', 'AppSetting', 'business', before, updates);
    res.json({ success: true, data: { ...settings, tickerMessage: settings.tickerMessage ?? DEFAULT_TICKER_MESSAGE, campaignCategories: campaignCategories(settings.campaignCategories) } });
  } catch (error) { next(error); }
};

export const listAdminSupportTickets = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { page, limit, skip } = pageOptions(req);
    const query: Record<string, any> = {};
    if (typeof req.query.status === 'string' && req.query.status !== 'ALL') query.status = req.query.status;
    const [data, total] = await Promise.all([SupportTicket.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean().exec(), SupportTicket.countDocuments(query)]);
    res.json({ success: true, data, total, page, totalPages: Math.ceil(total / limit) || 1 });
  } catch (error) { next(error); }
};

export const updateAdminSupportTicket = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const statuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
    if (!statuses.includes(req.body.status)) {
      res.status(400).json({ success: false, message: 'Invalid support ticket status.' });
      return;
    }
    const ticket: any = await SupportTicket.findById(req.params.id).exec();
    if (!ticket) {
      res.status(404).json({ success: false, message: 'Support ticket not found.' });
      return;
    }
    const previous = ticket.status;
    ticket.status = req.body.status;
    ticket.adminResponse = typeof req.body.adminResponse === 'string' ? req.body.adminResponse.trim().slice(0, 4000) : ticket.adminResponse;
    ticket.updatedBy = String(req.user._id);
    await ticket.save();
    await writeAudit(req, 'SUPPORT_TICKET_UPDATED', 'SupportTicket', String(ticket._id), { status: previous }, { status: ticket.status });
    res.json({ success: true, data: ticket.toJSON() });
  } catch (error) { next(error); }
};

export const getAuditLogs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { limit } = pageOptions(req);
    const logs = await AuditLog.find().sort({ createdAt: -1 }).limit(limit).lean().exec();
    res.json({ success: true, data: logs });
  } catch (error) { next(error); }
};

export const listAdminReferrals = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { page, limit, skip } = pageOptions(req);
    const referredPartners = await Partner.find({ referredBy: { $exists: true, $nin: ['', null] } })
      .select('partnerId fullName email mobile referralCode referredBy createdAt accountStatus')
      .sort({ createdAt: -1 })
      .lean()
      .exec();
    const referrerIds = [...new Set(referredPartners.map((partner: any) => partner.referredBy))];
    const referredIds = referredPartners.map((partner: any) => partner.partnerId);
    const [referrers, qualificationRows, rewards] = await Promise.all([
      Partner.find({ partnerId: { $in: referrerIds } }).select('partnerId fullName email mobile').lean().exec(),
      Lead.aggregate([
        { $match: { ...adminApprovedReferralLeadCriteria(), partnerId: { $in: referredIds } } },
        { $group: { _id: '$partnerId', qualifiedLeads: { $sum: 1 } } },
      ]).exec(),
      WalletTransaction.find({ type: 'REFERRAL_REWARD', referenceId: { $in: referredIds } })
        .select('referenceId amount status transactionId createdAt')
        .lean()
        .exec(),
    ]);
    const referrerById = new Map(referrers.map((partner: any) => [partner.partnerId, partner]));
    const qualifiedById = new Map(qualificationRows.map((row: any) => [row._id, row.qualifiedLeads]));
    const rewardById = new Map(rewards.map((reward: any) => [reward.referenceId, reward]));
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : 'ALL';
    const data = referredPartners.map((referred: any) => {
      const referrer: any = referrerById.get(referred.referredBy);
      const reward: any = rewardById.get(referred.partnerId);
      const qualifiedLeads = qualifiedById.get(referred.partnerId) || 0;
      return {
        referredPartnerId: referred.partnerId,
        referredName: referred.fullName,
        referredEmail: referred.email,
        referredMobile: referred.mobile,
        referralCode: referred.referralCode,
        joinedAt: referred.createdAt,
        accountStatus: referred.accountStatus,
        referrerPartnerId: referred.referredBy,
        referrerName: referrer?.fullName || 'Referrer unavailable',
        referrerEmail: referrer?.email || '',
        referrerMobile: referrer?.mobile || '',
        qualifiedLeads,
        requiredApprovedLeads: REFERRAL_REWARD_REQUIRED_LEADS,
        qualificationStatus: qualifiedLeads >= REFERRAL_REWARD_REQUIRED_LEADS ? 'THRESHOLD_REACHED' : 'IN_PROGRESS',
        rewardAmount: Number(reward?.amount) || (qualifiedLeads < REFERRAL_REWARD_REQUIRED_LEADS ? REFERRAL_REWARD_AMOUNT_INR : 0),
        rewardStatus: reward?.status || (qualifiedLeads < REFERRAL_REWARD_REQUIRED_LEADS ? 'IN_PROGRESS' : 'REVIEW_REQUIRED'),
        rewardTransactionId: reward?.transactionId || '',
      };
    }).filter((item) => {
      const matchesSearch = !search || [item.referredPartnerId, item.referredName, item.referredEmail, item.referrerPartnerId, item.referrerName, item.referrerEmail, item.referralCode]
        .some((value) => value.toLowerCase().includes(search));
      const matchesStatus = status === 'ALL' || item.qualificationStatus === status || item.rewardStatus === status;
      return matchesSearch && matchesStatus;
    });

    res.json({ success: true, data: data.slice(skip, skip + limit), total: data.length, page, totalPages: Math.ceil(data.length / limit) || 1 });
  } catch (error) { next(error); }
};

import crypto from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { Campaign } from '../models/Campaign.ts';
import { databaseConnectionOptions } from '../config/db.ts';
import { CampaignAnnouncementEvent } from '../models/CampaignAnnouncementEvent.ts';
import { CampaignAnnouncementRecipient } from '../models/CampaignAnnouncementRecipient.ts';
import { CampaignEmailPreference } from '../models/CampaignEmailPreference.ts';
import { CampaignEmailDispatchLock } from '../models/CampaignEmailDispatchLock.ts';
import { Partner } from '../models/Partner.ts';
import { resolvePayoutSnapshot } from './partnerPayout.ts';
import { campaignAnnouncementEmail, campaignAnnouncementDigestEmail, campaignPayoutLabel } from './campaignAnnouncementEmail.ts';
import { recoveryEmailConfig, sendCampaignAnnouncementEmail, CampaignEmailDeliveryError } from './brevoEmail.ts';

const indexPlan = [
  { model: CampaignAnnouncementEvent, name: 'campaign_email_event_announcement_unique', key: { announcementKey: 1 }, unique: true },
  { model: CampaignAnnouncementEvent, name: 'campaign_email_event_worker', key: { state: 1, nextAttemptAt: 1, leaseUntil: 1, createdAt: 1 } },
  { model: CampaignAnnouncementRecipient, name: 'campaign_email_recipient_event_partner_unique', key: { eventId: 1, partnerId: 1 }, unique: true },
  { model: CampaignAnnouncementRecipient, name: 'campaign_email_recipient_worker', key: { eventId: 1, state: 1, nextAttemptAt: 1, leaseUntil: 1, createdAt: 1 } },
  { model: CampaignAnnouncementRecipient, name: 'campaign_email_unsubscribe_token_unique', key: { unsubscribeTokenHash: 1 }, unique: true, sparse: true },
  { model: CampaignEmailPreference, name: 'campaign_email_preference_partner_unique', key: { partnerId: 1 }, unique: true },
  { model: CampaignEmailDispatchLock, name: 'campaign_email_dispatch_lock_key_unique', key: { key: 1 }, unique: true },
];
const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[A-Za-z]{2,}$/;
const PREPARE_BATCH_SIZE = 100;
const AUTOMATIC_MAX_ATTEMPTS = 3;
const RECIPIENT_LEASE_MS = 120_000;
const WORKER_INTERVAL_MS = 1_200;
const DISPATCH_LOCK_KEY = 'campaign-announcements';
const DISPATCH_LEASE_MS = 5 * 60_000;
export const INITIAL_COMBINED_ANNOUNCEMENT_KEY = 'initial-live-campaigns:v1';
export const DAILY_MANUAL_ANNOUNCEMENT_LIMIT = 2;
const MANUAL_ANNOUNCEMENT_LOCK_KEY = 'manual-combined-announcement-limit';

let workerTimer: NodeJS.Timeout | null = null;
let localWorkerRunning = false;
let notificationStorageCache: { ready: boolean; checkedAt: number; connectionId: number } | null = null;

export const campaignEmailNotificationsEnabled = () => process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED === 'true';

export function announcementStateForCampaignCreate(status: unknown, enabled: boolean) {
  if (status === 'LIVE') return enabled ? 'PENDING' as const : 'DISABLED' as const;
  return 'NEVER_PUBLISHED' as const;
}

export function announcementStateForFirstPublication(status: unknown, currentState: unknown, enabled: boolean) {
  if (status === 'LIVE' && currentState === 'NEVER_PUBLISHED') return enabled ? 'PENDING' as const : 'DISABLED' as const;
  return undefined;
}

async function modelIndexesReady(model: any, expected: typeof indexPlan): Promise<boolean> {
  try {
    const db = mongoose.connection.db;
    if (!db) return false;
    const exists = await db.listCollections({ name: model.collection.collectionName }, { nameOnly: true }).hasNext();
    if (!exists) return false;
    const indexes = await model.collection.indexes();
    return expected.filter(item => item.model === model).every(item => indexes.some((index: any) =>
      index.name === item.name && JSON.stringify(index.key) === JSON.stringify(item.key)
      && Boolean(index.unique) === Boolean(item.unique) && Boolean(index.sparse) === Boolean(item.sparse)));
  } catch { return false; }
}

export async function campaignEmailStorageReady(forceCheck = false): Promise<boolean> {
  if (mongoose.connection.readyState !== 1) return false;
  if (databaseConnectionOptions().autoCreate) {
    try {
      await Promise.all([CampaignAnnouncementEvent.init(), CampaignAnnouncementRecipient.init(), CampaignEmailPreference.init(), CampaignEmailDispatchLock.init()]);
      return true;
    } catch { return false; }
  }
  const connectionId = mongoose.connection.id;
  if (!forceCheck && notificationStorageCache?.connectionId === connectionId && Date.now() - notificationStorageCache.checkedAt < 30_000) {
    return notificationStorageCache.ready;
  }
  const [eventReady, recipientReady, preferenceReady, dispatchLockReady] = await Promise.all([
    modelIndexesReady(CampaignAnnouncementEvent, indexPlan),
    modelIndexesReady(CampaignAnnouncementRecipient, indexPlan),
    modelIndexesReady(CampaignEmailPreference, indexPlan),
    modelIndexesReady(CampaignEmailDispatchLock, indexPlan),
  ]);
  const ready = eventReady && recipientReady && preferenceReady && dispatchLockReady;
  notificationStorageCache = { ready, checkedAt: Date.now(), connectionId };
  return ready;
}

export function campaignEmailDispatchConfiguration() {
  const read = (name: string, fallback: number, max: number) => {
    const raw = process.env[name];
    if (raw === undefined) return { value: fallback, valid: true };
    if (!/^(0|[1-9][0-9]*)$/.test(raw)) return { value: 0, valid: false };
    const value = Number(raw);
    return Number.isSafeInteger(value) && value <= max ? { value, valid: true } : { value: 0, valid: false };
  };
  const daily = read('VED_CAMPAIGN_EMAIL_DAILY_LIMIT', 0, 1_000_000);
  const providerQuota = read('VED_BREVO_DAILY_EMAIL_QUOTA', 0, 1_000_000);
  const transactionalReserve = read('VED_CAMPAIGN_EMAIL_TRANSACTIONAL_RESERVE', 0, 1_000_000);
  const interval = read('VED_CAMPAIGN_EMAIL_MIN_INTERVAL_MS', 1500, 60_000);
  const intervalValid = interval.valid && interval.value >= 250;
  const valid = daily.valid && providerQuota.valid && transactionalReserve.valid && intervalValid
    && transactionalReserve.value <= providerQuota.value;
  return {
    valid,
    dailyLimit: valid ? Math.min(daily.value, Math.max(0, providerQuota.value - transactionalReserve.value)) : 0,
    minimumIntervalMs: valid ? interval.value : 1500,
  };
}

export function campaignAnnouncementSnapshot(campaign: any): Record<string, unknown> {
  return {
    _id: String(campaign._id), name: String(campaign.name || '').slice(0, 140),
    slug: String(campaign.slug || '').slice(0, 120), companyName: String(campaign.companyName || '').slice(0, 120),
    campaignType: String(campaign.campaignType || '').slice(0, 80), status: String(campaign.status || ''),
    payoutType: campaign.payoutType === 'PERCENTAGE' ? 'PERCENTAGE' : 'FIXED',
    payout: Number.isFinite(Number(campaign.payout)) ? Number(campaign.payout) : null,
    payoutPercentage: Number.isFinite(Number(campaign.payoutPercentage)) ? Number(campaign.payoutPercentage) : null,
    payoutBasis: String(campaign.payoutBasis || ''), currency: String(campaign.currency || 'INR'),
    payoutTerms: String(campaign.payoutTerms || '').slice(0, 1000),
    terms: {
      eligibility: String(campaign.terms?.eligibility || '').slice(0, 1000),
      validationRejection: String(campaign.terms?.validationRejection || '').slice(0, 1000),
      payoutTimeline: String(campaign.terms?.payoutTimeline || '').slice(0, 1000),
      duplicateFraudRules: String(campaign.terms?.duplicateFraudRules || '').slice(0, 1000),
    },
  };
}

export function manualAnnouncementBusinessDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const dayKey = `${values.year}-${values.month}-${values.day}`;
  const midnightUtc = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)) - (5.5 * 60 * 60 * 1000);
  return { dayKey, start: new Date(midnightUtc), end: new Date(midnightUtc + 24 * 60 * 60 * 1000) };
}

export async function manualCombinedAnnouncementUsage(now = new Date()) {
  const day = manualAnnouncementBusinessDay(now);
  const used = await CampaignAnnouncementEvent.countDocuments({
    kind: 'INITIAL_COMBINED', source: 'ADMIN_CONFIRMED', createdAt: { $gte: day.start, $lt: day.end },
  }).exec();
  return { day: day.dayKey, used, limit: DAILY_MANUAL_ANNOUNCEMENT_LIMIT, remaining: Math.max(0, DAILY_MANUAL_ANNOUNCEMENT_LIMIT - used), start: day.start, end: day.end };
}

/**
 * Creates one durable event on the first LIVE publication only. It never scans
 * old campaigns and never waits for recipient preparation or provider delivery.
 */
export async function enqueueCampaignAnnouncement(campaign: any, source: 'AUTO_LIVE', requestedBy = 'SYSTEM') {
  if (!campaignEmailNotificationsEnabled()) return { queued: false, reason: 'DISABLED' as const };
  if (!campaign || campaign.status !== 'LIVE') return { queued: false, reason: 'CAMPAIGN_NOT_LIVE' as const };
  if (campaign.firstPublicationAnnouncementState !== 'PENDING') return { queued: false, reason: 'NO_FIRST_PUBLICATION_INTENT' as const };
  if (!(await campaignEmailStorageReady())) return { queued: false, reason: 'SCHEMA_NOT_READY' as const };
  const campaignId = String(campaign._id || '');
  if (!campaignId) return { queued: false, reason: 'CAMPAIGN_ID_MISSING' as const };
  try {
    const latestPartner: any = await Partner.findOne({ role: 'PARTNER' }).select('_id').sort({ _id: -1 }).lean().exec();
    const announcementKey = `first-publication:${campaignId}`;
    const prior = await CampaignAnnouncementEvent.findOne({ announcementKey }).select('_id').lean().exec();
    if (prior) return { queued: true, created: false, eventId: String(prior._id), reason: 'ALREADY_EXISTS' as const };
    const event = await CampaignAnnouncementEvent.create({
      campaignId, announcementKey, kind: 'FIRST_PUBLICATION', idempotencyKey: announcementKey,
      campaignSnapshot: campaignAnnouncementSnapshot(campaign), recipientCutoffId: String(latestPartner?._id || ''), state: 'PREPARING',
      recipientCursor: '', leaseOwner: '', leaseUntil: null,
      requestedBy: String(requestedBy || 'SYSTEM').slice(0, 120), source,
    });
    return { queued: true, created: true, eventId: String(event._id), reason: 'OK' as const };
  } catch (error: any) {
    if (error?.code === 11000) {
      const existing = await CampaignAnnouncementEvent.findOne({ announcementKey: `first-publication:${campaignId}` }).select('_id').lean().exec().catch(() => null);
      if (existing) return { queued: true, created: false, eventId: String(existing._id), reason: 'ALREADY_EXISTS' as const };
    }
    // Publication must succeed even if notification persistence is unavailable.
    return { queued: false, reason: 'QUEUE_WRITE_FAILED' as const };
  }
}

export async function enqueueInitialCombinedAnnouncement(campaigns: any[], requestedBy: string, recipientCutoffId: string | undefined, idempotencyKey: string, now = new Date()) {
  if (!campaignEmailNotificationsEnabled()) return { queued: false, created: false, reason: 'DISABLED' as const };
  if (!(await campaignEmailStorageReady())) return { queued: false, created: false, reason: 'SCHEMA_NOT_READY' as const };
  const snapshots = campaigns.filter(campaign => campaign?.status === 'LIVE').map(campaignAnnouncementSnapshot);
  if (!snapshots.length) return { queued: false, created: false, reason: 'NO_LIVE_CAMPAIGNS' as const };
  if (!/^[a-f0-9]{48}$/.test(idempotencyKey)) return { queued: false, created: false, reason: 'INVALID_IDEMPOTENCY_KEY' as const };
  const announcementKey = `manual-combined:${idempotencyKey}`;
  const owner = crypto.randomUUID();
  try {
    const acquired = await CampaignEmailDispatchLock.findOneAndUpdate({
      key: MANUAL_ANNOUNCEMENT_LOCK_KEY,
      $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }],
    }, { $set: { owner, leaseUntil: new Date(now.getTime() + 30_000) }, $setOnInsert: { dispatchDay: '', dispatchesToday: 0 } }, {
      new: true, upsert: true, setDefaultsOnInsert: true,
    }).select('_id').lean().exec();
    if (!acquired) return { queued: false, created: false, reason: 'BUSY' as const };

    const prior = await CampaignAnnouncementEvent.findOne({ announcementKey }).select('_id').lean().exec();
    if (prior) return { queued: true, created: false, eventId: String(prior._id), reason: 'ALREADY_EXISTS' as const };

    const usage = await manualCombinedAnnouncementUsage(now);
    if (usage.used >= DAILY_MANUAL_ANNOUNCEMENT_LIMIT) return { queued: false, created: false, reason: 'DAILY_LIMIT_REACHED' as const, usage: { day: usage.day, used: usage.used, limit: usage.limit } };
    const latestPartner: any = recipientCutoffId === undefined
      ? await Partner.findOne({ role: 'PARTNER' }).select('_id').sort({ _id: -1 }).lean().exec()
      : { _id: recipientCutoffId };
    const event = await CampaignAnnouncementEvent.create({
      campaignId: announcementKey, announcementKey, kind: 'INITIAL_COMBINED', idempotencyKey,
      campaignSnapshot: snapshots, recipientCutoffId: String(latestPartner?._id || ''), state: 'PREPARING', recipientCursor: '', leaseOwner: '', leaseUntil: null,
      requestedBy: String(requestedBy || 'ADMIN').slice(0, 120), source: 'ADMIN_CONFIRMED',
    });
    return { queued: true, created: true, eventId: String(event._id), reason: 'OK' as const, usage: { day: usage.day, used: usage.used + 1, limit: usage.limit } };
  } catch (error: any) {
    if (error?.code === 11000) {
      const prior = await CampaignAnnouncementEvent.findOne({ announcementKey }).select('_id').lean().exec().catch(() => null);
      if (prior) return { queued: true, created: false, eventId: String(prior._id), reason: 'ALREADY_EXISTS' as const };
      return { queued: false, created: false, reason: 'BUSY' as const };
    }
    return { queued: false, created: false, reason: 'QUEUE_WRITE_FAILED' as const };
  } finally {
    await CampaignEmailDispatchLock.updateOne({ key: MANUAL_ANNOUNCEMENT_LOCK_KEY, owner }, { $set: { owner: '', leaseUntil: null } }).exec().catch(() => undefined);
  }
}

export async function recoverFirstPublicationIntents(): Promise<void> {
  const pending: any[] = await Campaign.find({ status: 'LIVE', firstPublicationAnnouncementState: 'PENDING' })
    .select('_id name slug companyName campaignType status payoutType payout payoutPercentage payoutBasis payoutTerms terms firstPublicationAnnouncementState')
    .sort({ _id: 1 }).limit(PREPARE_BATCH_SIZE).lean().exec();
  for (const campaign of pending) {
    const queued = await enqueueCampaignAnnouncement(campaign, 'AUTO_LIVE');
    if (queued.queued && queued.eventId) {
      await Campaign.updateOne({ _id: campaign._id, firstPublicationAnnouncementState: 'PENDING' }, {
        $set: { firstPublicationAnnouncementState: 'ENQUEUED', firstPublicationAnnouncementEventId: queued.eventId },
      }).exec();
    }
  }
}

async function eligiblePartnersPage(afterId = '', cutoffId = ''): Promise<any[]> {
  const filter: Record<string, any> = { role: 'PARTNER', accountStatus: 'ACTIVE' };
  if (!cutoffId || !Types.ObjectId.isValid(cutoffId)) return [];
  filter._id = { $lte: new Types.ObjectId(cutoffId) };
  if (afterId && Types.ObjectId.isValid(afterId)) filter._id.$gt = new Types.ObjectId(afterId);
  return Partner.find(filter).select('_id partnerId email fullName payoutSettings accountStatus').sort({ _id: 1 }).limit(PREPARE_BATCH_SIZE).lean().exec();
}

export async function latestPartnerRecipientCutoffId(): Promise<string> {
  const latest: any = await Partner.findOne({ role: 'PARTNER' }).select('_id').sort({ _id: -1 }).lean().exec();
  return String(latest?._id || '');
}

export async function countEligibleCampaignRecipients(cutoffId?: string): Promise<number> {
  if (!(await campaignEmailStorageReady())) return 0;
  const recipientCutoffId = cutoffId ?? await latestPartnerRecipientCutoffId();
  let count = 0;
  let cursor = '';
  while (true) {
    const page = await eligiblePartnersPage(cursor, recipientCutoffId);
    if (!page.length) break;
    const ids = page.map(partner => String(partner.partnerId || '').toUpperCase()).filter(Boolean);
    const optedOut = new Set((await CampaignEmailPreference.find({ partnerId: { $in: ids }, optedOutAt: { $type: 'date' } }).select('partnerId').lean().exec()).map(row => row.partnerId));
    count += page.filter(partner => partner.accountStatus === 'ACTIVE' && EMAIL_PATTERN.test(String(partner.email || '')) && !optedOut.has(String(partner.partnerId || '').toUpperCase())).length;
    cursor = String(page[page.length - 1]._id);
  }
  return count;
}

export async function campaignAnnouncementCounts(eventId: string) {
  const rows = await CampaignAnnouncementRecipient.aggregate([
    { $match: { eventId } }, { $group: { _id: '$state', count: { $sum: 1 } } },
  ]).exec();
  const counts = { total: 0, pending: 0, processing: 0, sent: 0, failed: 0, skipped: 0, unknown: 0 };
  for (const row of rows) {
    const state = String(row._id || '').toLowerCase() as keyof typeof counts;
    if (state in counts && state !== 'total') counts[state] = Number(row.count) || 0;
    counts.total += Number(row.count) || 0;
  }
  return counts;
}

async function materializeRecipients(event: any): Promise<void> {
  const partners = await eligiblePartnersPage(String(event.recipientCursor || ''), String(event.recipientCutoffId || ''));
  if (!partners.length) {
    await CampaignAnnouncementEvent.updateOne({ _id: event._id, state: 'PREPARING' }, { $set: { state: 'SENDING', leaseOwner: '', leaseUntil: null } }).exec();
    return;
  }
  const partnerIds = partners.map(partner => String(partner.partnerId || '').toUpperCase()).filter(Boolean);
  const optedOut = new Set((await CampaignEmailPreference.find({ partnerId: { $in: partnerIds }, optedOutAt: { $type: 'date' } }).select('partnerId').lean().exec()).map(row => row.partnerId));
  await CampaignAnnouncementRecipient.bulkWrite(partners.filter(partner => partner.partnerId).map(partner => {
    const id = String(partner.partnerId).toUpperCase();
    const valid = partner.accountStatus === 'ACTIVE' && EMAIL_PATTERN.test(String(partner.email || ''));
    const skipReason = !valid ? 'INELIGIBLE_OR_INVALID_EMAIL' : optedOut.has(id) ? 'OPTED_OUT' : '';
    return { updateOne: {
      filter: { eventId: String(event._id), partnerId: id },
      update: { $setOnInsert: { eventId: String(event._id), partnerId: id, state: skipReason ? 'SKIPPED' : 'PENDING', reason: skipReason, attemptCount: 0, manualRetryCount: 0 } },
      upsert: true,
    } };
  }), { ordered: false });
  await CampaignAnnouncementEvent.updateOne({ _id: event._id, state: 'PREPARING' }, {
    $set: { recipientCursor: String(partners[partners.length - 1]._id), leaseOwner: '', leaseUntil: null },
  }).exec();
}

async function markRecipient(recipientId: unknown, state: string, reason = '', safeCode = '') {
  await CampaignAnnouncementRecipient.updateOne({ _id: recipientId, state: 'PROCESSING' }, {
    $set: { state, reason, lastErrorCode: safeCode, leaseUntil: null, ...(state === 'SENT' ? { sentAt: new Date() } : {}) },
  }).exec();
}

async function acquireDispatchLock(owner: string, now: Date): Promise<boolean> {
  try {
    const acquired = await CampaignEmailDispatchLock.findOneAndUpdate({
      key: DISPATCH_LOCK_KEY,
      $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }],
    }, { $set: { owner, leaseUntil: new Date(now.getTime() + DISPATCH_LEASE_MS) }, $setOnInsert: { dispatchDay: '', dispatchesToday: 0 } }, {
      new: true, upsert: true, setDefaultsOnInsert: true,
    }).select('_id').lean().exec();
    return Boolean(acquired);
  } catch (error: any) {
    if (error?.code === 11000) return false;
    throw error;
  }
}

async function releaseDispatchLock(owner: string): Promise<void> {
  await CampaignEmailDispatchLock.updateOne({ key: DISPATCH_LOCK_KEY, owner }, { $set: { owner: '', leaseUntil: null } }).exec();
}

async function reserveDispatchSlot(owner: string, now: Date): Promise<{ allowed: boolean; retryAt: Date }> {
  const lock: any = await CampaignEmailDispatchLock.findOne({ key: DISPATCH_LOCK_KEY, owner, leaseUntil: { $gt: now } }).select('dispatchDay dispatchesToday nextAllowedAt').lean().exec();
  if (!lock) return { allowed: false, retryAt: new Date(now.getTime() + WORKER_INTERVAL_MS) };
  const utcDay = now.toISOString().slice(0, 10);
  const nextMidnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const quotaCount = lock.dispatchDay === utcDay ? Number(lock.dispatchesToday || 0) : 0;
  const config = campaignEmailDispatchConfiguration();
  if (!config.valid || config.dailyLimit === 0 || quotaCount >= config.dailyLimit) return { allowed: false, retryAt: nextMidnight };
  const nextAllowedAt = lock.nextAllowedAt instanceof Date ? lock.nextAllowedAt : null;
  if (nextAllowedAt && nextAllowedAt > now) return { allowed: false, retryAt: nextAllowedAt };
  const update = await CampaignEmailDispatchLock.updateOne({ key: DISPATCH_LOCK_KEY, owner, leaseUntil: { $gt: now } }, {
    $set: { dispatchDay: utcDay, dispatchesToday: quotaCount + 1, nextAllowedAt: new Date(now.getTime() + config.minimumIntervalMs) },
  }).exec();
  return update.modifiedCount ? { allowed: true, retryAt: now } : { allowed: false, retryAt: new Date(now.getTime() + WORKER_INTERVAL_MS) };
}

async function sendOneRecipient(event: any, owner: string, dispatchOwner: string): Promise<boolean> {
  const now = new Date();
  // An expired in-flight send may have been accepted by Brevo before process loss.
  // Mark it ambiguous; never automatically send it a second time.
  await CampaignAnnouncementRecipient.updateMany({ eventId: String(event._id), state: 'PROCESSING', leaseUntil: { $lte: now } }, {
    $set: { state: 'UNKNOWN', reason: 'DELIVERY_RESULT_UNKNOWN', lastErrorCode: 'LEASE_EXPIRED', leaseUntil: null },
  }).exec();
  const recipient: any = await CampaignAnnouncementRecipient.findOneAndUpdate({
    eventId: String(event._id), state: 'PENDING', $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }],
  }, { $set: { state: 'PROCESSING', leaseUntil: new Date(Date.now() + RECIPIENT_LEASE_MS), reason: '', lastErrorCode: '' }, $inc: { attemptCount: 1 } }, { new: true }).lean().exec();
  if (!recipient) {
    const remaining = await CampaignAnnouncementRecipient.countDocuments({ eventId: String(event._id), state: { $in: ['PENDING', 'PROCESSING'] } }).exec();
    if (!remaining) await CampaignAnnouncementEvent.updateOne({ _id: event._id, leaseOwner: owner }, { $set: { state: 'COMPLETE', leaseOwner: '', leaseUntil: null } }).exec();
    else await CampaignAnnouncementEvent.updateOne({ _id: event._id, leaseOwner: owner }, { $set: { leaseOwner: '', leaseUntil: null } }).exec();
    return false;
  }

  let partner: any;
  try {
    partner = await Partner.findOne({ partnerId: recipient.partnerId, role: 'PARTNER', accountStatus: 'ACTIVE' })
      .select('partnerId email fullName payoutSettings').lean().exec();
  } catch {
    await CampaignAnnouncementRecipient.updateOne({ _id: recipient._id, state: 'PROCESSING' }, { $set: { state: 'PENDING', reason: 'RECIPIENT_LOOKUP_RETRY', lastErrorCode: 'RECIPIENT_LOOKUP_FAILED', leaseUntil: null, nextAttemptAt: new Date(Date.now() + 30_000) } }).exec();
    await CampaignAnnouncementEvent.updateOne({ _id: event._id, leaseOwner: owner }, { $set: { leaseOwner: '', leaseUntil: null } }).exec();
    return false;
  }
  if (!partner || !EMAIL_PATTERN.test(String(partner.email || ''))) {
    await markRecipient(recipient._id, 'SKIPPED', 'INELIGIBLE_OR_INVALID_EMAIL');
    await CampaignAnnouncementEvent.updateOne({ _id: event._id, leaseOwner: owner }, { $set: { leaseOwner: '', leaseUntil: null } }).exec();
    return true;
  }
  const preference: any = await CampaignEmailPreference.findOne({ partnerId: recipient.partnerId }).select('optedOutAt').lean().exec();
  if (preference?.optedOutAt) {
    await markRecipient(recipient._id, 'SKIPPED', 'OPTED_OUT');
    await CampaignAnnouncementEvent.updateOne({ _id: event._id, leaseOwner: owner }, { $set: { leaseOwner: '', leaseUntil: null } }).exec();
    return true;
  }

  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  await CampaignAnnouncementRecipient.updateOne({ _id: recipient._id, state: 'PROCESSING' }, { $set: { unsubscribeTokenHash: tokenHash } }).exec();
  let config: ReturnType<typeof recoveryEmailConfig>;
  try { config = recoveryEmailConfig(); }
  catch {
    await markRecipient(recipient._id, 'FAILED', 'EMAIL_CONFIGURATION', 'EMAIL_CONFIG');
    await CampaignAnnouncementEvent.updateOne({ _id: event._id, leaseOwner: owner }, { $set: { leaseOwner: '', leaseUntil: null } }).exec();
    return true;
  }
  const campaignSnapshots: any[] = Array.isArray(event.campaignSnapshot) ? event.campaignSnapshot : [event.campaignSnapshot || {}];
  const campaignsWithPayout = campaignSnapshots.map(campaign => ({
    campaign,
    payoutLabel: campaignPayoutLabel(campaign, resolvePayoutSnapshot(campaign, partner.payoutSettings)),
  }));
  const unsubscribe = new URL('/api/public/campaign-email/unsubscribe', config.origin);
  unsubscribe.searchParams.set('token', rawToken);
  const emailInput = {
    partnerName: partner.fullName,
    dashboardUrl: new URL('/campaigns', config.origin).toString(),
    unsubscribeUrl: unsubscribe.toString(),
  };
  const email = event.kind === 'INITIAL_COMBINED'
    ? campaignAnnouncementDigestEmail({ ...emailInput, campaigns: campaignsWithPayout })
    : campaignAnnouncementEmail({ ...emailInput, campaign: campaignsWithPayout[0].campaign, payoutLabel: campaignsWithPayout[0].payoutLabel });
  if (!campaignEmailNotificationsEnabled()) {
    await markRecipient(recipient._id, 'PENDING', 'FEATURE_DISABLED');
    await CampaignAnnouncementEvent.updateOne({ _id: event._id, leaseOwner: owner }, { $set: { leaseOwner: '', leaseUntil: null } }).exec();
    return false;
  }
  const dispatch = await reserveDispatchSlot(dispatchOwner, new Date());
  if (!dispatch.allowed) {
    await CampaignAnnouncementRecipient.updateOne({ _id: recipient._id, state: 'PROCESSING' }, {
      $set: { state: 'PENDING', reason: 'DISPATCH_LIMITED', lastErrorCode: 'DAILY_OR_RATE_LIMIT', leaseUntil: null, nextAttemptAt: dispatch.retryAt },
    }).exec();
    await CampaignAnnouncementEvent.updateOne({ _id: event._id, leaseOwner: owner }, {
      $set: { nextAttemptAt: dispatch.retryAt, leaseOwner: '', leaseUntil: null },
    }).exec();
    return false;
  }
  try {
    await sendCampaignAnnouncementEmail(partner.email, email);
    await markRecipient(recipient._id, 'SENT');
  } catch (error: any) {
    if (error instanceof CampaignEmailDeliveryError && error.kind === 'RETRYABLE' && Number(recipient.attemptCount) < AUTOMATIC_MAX_ATTEMPTS) {
      const delay = Math.min(60_000, 5_000 * 2 ** Math.max(0, Number(recipient.attemptCount) - 1));
      const retryAt = new Date(Date.now() + delay);
      await CampaignAnnouncementRecipient.updateOne({ _id: recipient._id, state: 'PROCESSING' }, { $set: { state: 'PENDING', reason: 'RATE_LIMITED', lastErrorCode: error.safeCode, nextAttemptAt: retryAt, leaseUntil: null } }).exec();
      await CampaignAnnouncementEvent.updateOne({ _id: event._id, leaseOwner: owner }, { $set: { nextAttemptAt: retryAt } }).exec();
    } else if (error instanceof CampaignEmailDeliveryError && error.kind === 'UNKNOWN') {
      await markRecipient(recipient._id, 'UNKNOWN', 'DELIVERY_RESULT_UNKNOWN', error.safeCode);
    } else {
      await markRecipient(recipient._id, 'FAILED', 'PROVIDER_REJECTED', error instanceof CampaignEmailDeliveryError ? error.safeCode : 'SEND_FAILED');
    }
  }
  await CampaignAnnouncementEvent.updateOne({ _id: event._id, leaseOwner: owner }, { $set: { leaseOwner: '', leaseUntil: null } }).exec();
  return true;
}

export async function processCampaignAnnouncementOnce(now = new Date()): Promise<boolean> {
  if (!campaignEmailNotificationsEnabled() || !(await campaignEmailStorageReady())) return false;
  const dispatchOwner = crypto.randomUUID();
  if (!(await acquireDispatchLock(dispatchOwner, now))) return false;
  try {
    await recoverFirstPublicationIntents();
    const owner = crypto.randomUUID();
    const event: any = await CampaignAnnouncementEvent.findOneAndUpdate({
      state: { $in: ['PREPARING', 'SENDING'] },
      $and: [
        { $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }] },
        { $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }] },
      ],
    }, { $set: { leaseOwner: owner, leaseUntil: new Date(now.getTime() + RECIPIENT_LEASE_MS) } }, { new: true, sort: { createdAt: 1 } }).lean().exec();
    if (!event) return false;
    if (event.state === 'PREPARING') await materializeRecipients(event);
    else {
      const dispatchConfig = campaignEmailDispatchConfiguration();
      if (!dispatchConfig.valid || dispatchConfig.dailyLimit === 0) {
        await CampaignAnnouncementEvent.updateOne({ _id: event._id, leaseOwner: owner }, {
          $set: { nextAttemptAt: new Date(now.getTime() + 60_000), leaseOwner: '', leaseUntil: null },
        }).exec();
      } else await sendOneRecipient(event, owner, dispatchOwner);
    }
    return true;
  } finally {
    await releaseDispatchLock(dispatchOwner).catch(() => undefined);
  }
}

export function startCampaignAnnouncementWorker(): void {
  if (!campaignEmailNotificationsEnabled() || workerTimer) return;
  workerTimer = setInterval(() => {
    if (localWorkerRunning || !campaignEmailNotificationsEnabled()) return;
    localWorkerRunning = true;
    void processCampaignAnnouncementOnce().catch(() => { /* Never log recipient or provider data. Durable rows remain recoverable. */ })
      .finally(() => { localWorkerRunning = false; });
  }, WORKER_INTERVAL_MS);
  workerTimer.unref();
}

export function stopCampaignAnnouncementWorkerForTests() {
  if (workerTimer) clearInterval(workerTimer);
  workerTimer = null; localWorkerRunning = false;
}

export async function retryFailedCampaignRecipients(eventId: string) {
  const result = await CampaignAnnouncementRecipient.updateMany({ eventId, state: 'FAILED', manualRetryCount: { $lt: 2 } }, {
    $set: { state: 'PENDING', attemptCount: 0, nextAttemptAt: null, reason: '', lastErrorCode: '', leaseUntil: null },
    $inc: { manualRetryCount: 1 },
  }).exec();
  if (result.modifiedCount) await CampaignAnnouncementEvent.updateOne({ _id: eventId }, { $set: { state: 'SENDING', leaseOwner: '', leaseUntil: null, nextAttemptAt: null } }).exec();
  return result.modifiedCount || 0;
}

export async function applyCampaignEmailUnsubscribe(rawToken: unknown): Promise<boolean> {
  if (typeof rawToken !== 'string' || !/^[A-Za-z0-9_-]{32,64}$/.test(rawToken)) return false;
  if (!(await campaignEmailStorageReady())) return false;
  const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const recipient: any = await CampaignAnnouncementRecipient.findOne({ unsubscribeTokenHash: hash }).select('partnerId').lean().exec();
  if (!recipient) return false;
  await CampaignEmailPreference.updateOne({ partnerId: recipient.partnerId }, {
    $set: { optedOutAt: new Date(), source: 'UNSUBSCRIBE_LINK' },
    $setOnInsert: { partnerId: recipient.partnerId },
  }, { upsert: true }).exec();
  return true;
}

export function safeCampaignEmailText(value: unknown): string { return String(value ?? '').replace(/[\r\n\u0000-\u001f]+/g, ' ').trim().slice(0, 200); }

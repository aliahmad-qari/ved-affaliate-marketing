import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Campaign } from '../models/Campaign.ts';
import { CampaignAnnouncementEvent } from '../models/CampaignAnnouncementEvent.ts';
import { writeAudit } from '../services/adminServices.ts';
import { campaignAnnouncementDigestEmail } from '../services/campaignAnnouncementEmail.ts';
import {
  INITIAL_COMBINED_ANNOUNCEMENT_KEY, campaignAnnouncementCounts, campaignAnnouncementSnapshot,
  campaignEmailNotificationsEnabled, campaignEmailStorageReady, countEligibleCampaignRecipients, latestPartnerRecipientCutoffId,
  manualCombinedAnnouncementUsage,
  enqueueInitialCombinedAnnouncement, retryFailedCampaignRecipients,
} from '../services/campaignEmailNotifications.ts';

async function currentManualAnnouncementStatus(now = new Date()) {
  const usage = await manualCombinedAnnouncementUsage(now);
  const events: any[] = await CampaignAnnouncementEvent.find({
    kind: 'INITIAL_COMBINED', source: 'ADMIN_CONFIRMED', createdAt: { $gte: usage.start, $lt: usage.end },
  }).sort({ createdAt: -1 }).select('_id announcementKey state source createdAt updatedAt').lean().exec();
  return {
    usage: { day: usage.day, used: usage.used, limit: usage.limit, remaining: usage.remaining },
    events: await Promise.all(events.map(async event => ({ ...event, counts: await campaignAnnouncementCounts(String(event._id)) }))),
  };
}

export async function getInitialCampaignAnnouncementPreview(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.set('Cache-Control', 'private, no-store');
    const campaigns: any[] = await Campaign.find({ status: 'LIVE' }).sort({ sortOrder: 1, name: 1 }).lean().exec();
    const storageReady = await campaignEmailStorageReady(true);
    const event = storageReady ? await CampaignAnnouncementEvent.findOne({ announcementKey: INITIAL_COMBINED_ANNOUNCEMENT_KEY }).select('_id state source createdAt').lean().exec() : null;
    const recipientCutoffId = storageReady ? await latestPartnerRecipientCutoffId() : '';
    const eligibleRecipientCount = storageReady ? await countEligibleCampaignRecipients(recipientCutoffId) : 0;
    const manualStatus = storageReady ? await currentManualAnnouncementStatus() : { usage: { day: '', used: 0, limit: 2, remaining: 0 }, events: [] };
    const snapshots = campaigns.map(campaignAnnouncementSnapshot);
    const approvalDigest = crypto.createHash('sha256').update(JSON.stringify({ snapshots, recipientCutoffId, eligibleRecipientCount })).digest('hex');
    const preview = campaignAnnouncementDigestEmail({
      campaigns: snapshots.map(campaign => ({ campaign: campaign as any, payoutLabel: 'Applicable configured payout; see campaign terms and your dashboard.' })),
      partnerName: 'Partner Name', dashboardUrl: '#', unsubscribeUrl: '#',
    });
    res.json({ success: true, data: {
      enabled: campaignEmailNotificationsEnabled(), storageReady, eligibleRecipientCount,
      dailyUsage: manualStatus.usage, events: manualStatus.events, confirmationKey: crypto.randomBytes(24).toString('hex'),
      approvalDigest,
      existingEvent: event ? { ...event, counts: await campaignAnnouncementCounts(String(event._id)) } : null,
      preview: { ...preview, campaigns: snapshots, campaignCount: snapshots.length, payoutNote: 'Each partner receives applicable configured payout information; campaign terms and validation apply.' },
    } });
  } catch (error) { next(error); }
}

export async function confirmInitialCampaignAnnouncement(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (req.body?.confirm !== true) { res.status(400).json({ success: false, message: 'Explicit confirmation is required.' }); return; }
    if (typeof req.body?.approvalDigest !== 'string' || !/^[a-f0-9]{64}$/.test(req.body.approvalDigest)
      || typeof req.body?.confirmationKey !== 'string' || !/^[a-f0-9]{48}$/.test(req.body.confirmationKey)) { res.status(400).json({ success: false, message: 'Reload the combined preview and confirm again.' }); return; }
    if (!campaignEmailNotificationsEnabled()) { res.status(409).json({ success: false, message: 'Campaign email notifications are disabled.' }); return; }
    if (!(await campaignEmailStorageReady(true))) { res.status(503).json({ success: false, message: 'Campaign notification collections and indexes are not prepared.' }); return; }
    const campaigns: any[] = await Campaign.find({ status: 'LIVE' }).sort({ sortOrder: 1, name: 1 }).lean().exec();
    if (!campaigns.length) { res.status(409).json({ success: false, message: 'There are no currently LIVE campaigns to announce.' }); return; }
    const recipientCutoffId = await latestPartnerRecipientCutoffId();
    const eligibleRecipientCount = await countEligibleCampaignRecipients(recipientCutoffId);
    const currentDigest = crypto.createHash('sha256').update(JSON.stringify({ snapshots: campaigns.map(campaignAnnouncementSnapshot), recipientCutoffId, eligibleRecipientCount })).digest('hex');
    const submittedDigest = Buffer.from(req.body.approvalDigest, 'hex');
    const expectedDigest = Buffer.from(currentDigest, 'hex');
    if (!crypto.timingSafeEqual(submittedDigest, expectedDigest)) { res.status(409).json({ success: false, message: 'The live campaign list changed after preview. Review the refreshed preview before confirming.' }); return; }
    const result = await enqueueInitialCombinedAnnouncement(campaigns, String(req.user?._id || 'ADMIN'), recipientCutoffId, req.body.confirmationKey);
    if (!result.queued) {
      const status = await currentManualAnnouncementStatus();
      const limited = result.reason === 'DAILY_LIMIT_REACHED';
      res.status(limited ? 429 : result.reason === 'BUSY' ? 409 : 503).json({ success: false, message: limited ? 'Both combined campaign announcements for today have already been confirmed.' : result.reason === 'BUSY' ? 'Another announcement confirmation is processing. Retry this same confirmation.' : 'The announcement could not be queued. Campaign publication and existing email services are unaffected.', data: { dailyUsage: status.usage } });
      return;
    }
    await writeAudit(req, result.created ? 'INITIAL_CAMPAIGN_DIGEST_QUEUED' : 'INITIAL_CAMPAIGN_DIGEST_DUPLICATE_BLOCKED', 'CampaignAnnouncement', String(result.eventId), undefined, { campaignCount: campaigns.length });
    const event = await CampaignAnnouncementEvent.findById(result.eventId).select('_id state source createdAt').lean().exec();
    const status = await currentManualAnnouncementStatus();
    res.status(result.created ? 202 : 200).json({ success: true, data: { created: result.created, alreadyExists: !result.created, dailyUsage: status.usage, event: event ? { ...event, counts: await campaignAnnouncementCounts(String(event._id)) } : null } });
  } catch (error) { next(error); }
}

export async function getInitialCampaignAnnouncementStatus(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.set('Cache-Control', 'private, no-store');
    if (!(await campaignEmailStorageReady())) { res.json({ success: true, data: { schemaReady: false, event: null, counts: null, dailyUsage: { day: '', used: 0, limit: 2, remaining: 0 }, events: [] } }); return; }
    const event: any = await CampaignAnnouncementEvent.findOne({ announcementKey: INITIAL_COMBINED_ANNOUNCEMENT_KEY }).select('_id announcementKey state source createdAt updatedAt').lean().exec();
    const manualStatus = await currentManualAnnouncementStatus();
    res.json({ success: true, data: { schemaReady: true, event, counts: event ? await campaignAnnouncementCounts(String(event._id)) : null, dailyUsage: manualStatus.usage, events: manualStatus.events } });
  } catch (error) { next(error); }
}

export async function retryCampaignAnnouncementFailures(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!mongoose.isValidObjectId(req.params.eventId)) { res.status(404).json({ success: false, message: 'Notification event not found.' }); return; }
    if (req.body?.confirm !== true) { res.status(400).json({ success: false, message: 'Explicit retry confirmation is required.' }); return; }
    if (!campaignEmailNotificationsEnabled()) { res.status(409).json({ success: false, message: 'Campaign email notifications are disabled.' }); return; }
    if (!(await campaignEmailStorageReady(true))) { res.status(503).json({ success: false, message: 'Campaign notification collections and indexes are not prepared.' }); return; }
    const event = await CampaignAnnouncementEvent.findById(req.params.eventId).select('_id state').lean().exec();
    if (!event) { res.status(404).json({ success: false, message: 'Notification event not found.' }); return; }
    const retried = await retryFailedCampaignRecipients(String(event._id));
    await writeAudit(req, 'CAMPAIGN_EMAIL_FAILED_RECIPIENTS_RETRIED', 'CampaignAnnouncement', String(event._id), undefined, { retried });
    res.json({ success: true, data: { retried, counts: await campaignAnnouncementCounts(String(event._id)) } });
  } catch (error) { next(error); }
}

export async function getCampaignUnsubscribePage(req: Request, res: Response): Promise<void> {
  const token = typeof req.query.token === 'string' && /^[A-Za-z0-9_-]{32,64}$/.test(req.query.token) ? req.query.token : '';
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'" });
  const hidden = token.replace(/[&<>"']/g, '');
  res.status(200).type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Campaign email preferences</title><body style="font:16px Arial,sans-serif;background:#070b14;color:#e2e8f0;margin:0;padding:2rem"><main style="max-width:34rem;margin:4rem auto;background:#0b1325;border:1px solid #263650;border-radius:12px;padding:2rem"><h1 style="color:#e5c35a">Campaign email preferences</h1><p>Stop VED Affiliate campaign announcement emails for this partner account. This does not affect sign-in verification, password recovery or account-related messages.</p><form method="post" action="/api/public/campaign-email/unsubscribe"><input type="hidden" name="token" value="${hidden}"><button style="background:#d4af37;border:0;border-radius:6px;padding:12px 18px;font-weight:bold">Unsubscribe from campaign emails</button></form></main></body></html>`);
}

export async function postCampaignUnsubscribe(req: Request, res: Response): Promise<void> {
  try {
    const { applyCampaignEmailUnsubscribe } = await import('../services/campaignEmailNotifications.ts');
    const ok = await applyCampaignEmailUnsubscribe(req.body?.token);
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    res.status(ok ? 200 : 400).type('html').send(ok
      ? '<!doctype html><html lang="en"><meta charset="utf-8"><title>Unsubscribed</title><p>You are unsubscribed from campaign announcement emails. Account verification and password recovery emails are unchanged.</p></html>'
      : '<!doctype html><html lang="en"><meta charset="utf-8"><title>Link unavailable</title><p>This preference link is invalid or expired.</p></html>');
  } catch {
    res.set('Cache-Control', 'no-store').status(503).type('text').send('Campaign email preferences are temporarily unavailable.');
  }
}

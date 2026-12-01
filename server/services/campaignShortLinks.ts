import crypto from 'node:crypto';
import mongoose from 'mongoose';
import type { Request } from 'express';
import { CampaignShortLink } from '../models/CampaignShortLink.ts';
import { buildPartnerCampaignTrackingUrl, partnerPublicBaseUrl } from './partnerCampaignLink.ts';
import { databaseConnectionOptions } from '../config/db.ts';

const REQUIRED_INDEXES = [
  { name: 'campaign_short_token_unique', key: { token: 1 }, unique: true },
  { name: 'campaign_short_context_unique', key: { campaignId: 1, partnerId: 1, referralCode: 1, subTeamTrackingId: 1 }, unique: true },
];
let readinessCache: { ready: boolean; checkedAt: number; connectionId: number } | null = null;

export function shortLinksEnabled(): boolean {
  return process.env.VED_SHORT_LINKS_ENABLED === 'true';
}

export async function campaignShortLinkStorageReady(forceCheck = false): Promise<boolean> {
  if (mongoose.connection.readyState !== 1) return false;
  if (databaseConnectionOptions().autoCreate) {
    try { await CampaignShortLink.init(); return true; } catch { return false; }
  }
  const connectionId = mongoose.connection.id;
  if (!forceCheck && readinessCache?.connectionId === connectionId && Date.now() - readinessCache.checkedAt < 30_000) return readinessCache.ready;
  let ready = false;
  try {
    const db = mongoose.connection.db;
    if (db) {
      const exists = await db.listCollections({ name: CampaignShortLink.collection.collectionName }, { nameOnly: true }).hasNext();
      if (exists) {
        const indexes = await CampaignShortLink.collection.indexes();
        ready = REQUIRED_INDEXES.every(required => indexes.some(index => index.name === required.name
          && JSON.stringify(index.key) === JSON.stringify(required.key) && index.unique === required.unique));
      }
    }
  } catch { ready = false; }
  readinessCache = { ready, checkedAt: Date.now(), connectionId };
  return ready;
}

export type CampaignShortLinkContext = {
  campaignId: string;
  campaignSlug: string;
  partnerId: string;
  referralCode: string;
  subTeamTrackingId?: string;
};

/**
 * Returns a persistent first-party short URL or null so callers can keep using
 * the existing long URL if the feature is disabled or storage is not prepared.
 * The caller must supply campaign and partner identity read from authorized
 * server-side records; request body/query values must never be passed here.
 */
export async function getOrCreateCampaignShortUrl(req: Request, input: CampaignShortLinkContext): Promise<string | null> {
  if (!shortLinksEnabled() || !(await campaignShortLinkStorageReady())) return null;
  const context = {
    campaignId: String(input.campaignId),
    partnerId: input.partnerId.trim().toUpperCase(),
    referralCode: input.referralCode.trim().toUpperCase(),
    subTeamTrackingId: input.subTeamTrackingId?.trim() || '',
  };
  if (!context.campaignId || !context.partnerId || !context.referralCode || !/^[a-z0-9-]{1,120}$/i.test(input.campaignSlug)) return null;

  for (let attempt = 0; attempt < 6; attempt++) {
    const token = crypto.randomBytes(12).toString('base64url');
    try {
      await CampaignShortLink.findOneAndUpdate(context, {
        $setOnInsert: { ...context, token, campaignSlug: input.campaignSlug },
      }, { upsert: true, new: true, setDefaultsOnInsert: true }).exec();
      const link = await CampaignShortLink.findOne(context).select('token').lean().exec();
      if (link?.token) return `${partnerPublicBaseUrl(req)}/c/${encodeURIComponent(link.token)}`;
    } catch (error: any) {
      if (error?.code !== 11000) return null;
      // A concurrent request can win the unique context index. Reuse its row;
      // if only the random token collided, retry with fresh entropy.
      const existing = await CampaignShortLink.findOne(context).select('token').lean().exec().catch(() => null);
      if (existing?.token) return `${partnerPublicBaseUrl(req)}/c/${encodeURIComponent(existing.token)}`;
    }
  }
  return null;
}

export function legacyCampaignTrackingUrl(req: Request, input: CampaignShortLinkContext): string {
  return buildPartnerCampaignTrackingUrl(partnerPublicBaseUrl(req), input.campaignSlug, input.referralCode, input.partnerId);
}

export function invalidateCampaignShortLinkReadinessCache() { readinessCache = null; }

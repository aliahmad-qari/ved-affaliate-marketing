import type { Request, Response, NextFunction } from 'express';
import { Campaign } from '../models/Campaign.ts';
import { Partner } from '../models/Partner.ts';
import { PartnerSubTeamLink } from '../models/PartnerSubTeamLink.ts';
import { buildPartnerCampaignTrackingUrl, partnerPublicBaseUrl } from '../services/partnerCampaignLink.ts';
import { buildSubTeamTrackingUrl, resolveSubTeamPartner } from '../services/subTeamAttribution.ts';
import { CampaignShortLink } from '../models/CampaignShortLink.ts';
import { campaignShortLinkStorageReady } from '../services/campaignShortLinks.ts';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16}$/;

function unavailable(res: Response, status: number, message: string) {
  res.set('Cache-Control', 'no-store');
  res.status(status).type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Campaign link unavailable</title><body style="font:16px Arial,sans-serif;margin:3rem auto;max-width:38rem;padding:1rem;color:#10203b"><h1>Campaign link unavailable</h1><p>${message}</p><p>Please return to VED Affiliate and choose a currently available campaign link.</p></body></html>`);
}

/** Resolves only to the original first-party campaign landing path. It creates no click or lead. */
export async function redirectCampaignShortLink(req: Request, res: Response, next: NextFunction): Promise<void> {
  res.set('Cache-Control', 'no-store');
  try {
    const token = req.params.token;
    // Ignore no query values: accepting ref/pid/sub-team overrides would make
    // attribution mutable. Reject all query strings to keep one canonical URL.
    if (!TOKEN_PATTERN.test(token) || Object.keys(req.query || {}).length) { unavailable(res, 404, 'This tracking link is invalid.'); return; }
    if (!(await campaignShortLinkStorageReady())) { unavailable(res, 503, 'This tracking link service is temporarily unavailable.'); return; }
    const link: any = await CampaignShortLink.findOne({ token }).lean().exec();
    if (!link) { unavailable(res, 404, 'This tracking link is invalid.'); return; }
    // Resolve the canonical campaign record by immutable database identity. If an
    // admin changes the public slug later, the previously issued short link stays valid.
    const campaign: any = await Campaign.findOne({ _id: link.campaignId, status: { $in: ['LIVE', 'PAUSED'] } })
      .select('_id slug status').lean().exec();
    if (!campaign) { unavailable(res, 410, 'This campaign is no longer available.'); return; }

    if (link.subTeamTrackingId) {
      try { await resolveSubTeamPartner(campaign.slug, campaign, link.referralCode, link.partnerId, link.subTeamTrackingId); }
      catch { unavailable(res, 410, 'This campaign tracking link is no longer active.'); return; }
      const target = new URL(buildSubTeamTrackingUrl(partnerPublicBaseUrl(req), campaign.slug, link.referralCode, link.partnerId, link.subTeamTrackingId));
      res.redirect(302, `${target.pathname}${target.search}`);
      return;
    }

    const partner = await Partner.findOne({ partnerId: link.partnerId, referralCode: link.referralCode, accountStatus: 'ACTIVE' }).select('_id').lean().exec();
    if (!partner) { unavailable(res, 410, 'This partner tracking link is no longer active.'); return; }
    const target = new URL(buildPartnerCampaignTrackingUrl(partnerPublicBaseUrl(req), campaign.slug, link.referralCode, link.partnerId));
    res.redirect(302, `${target.pathname}${target.search}`);
  } catch (error: any) {
    if (error?.code === 26 || error?.codeName === 'NamespaceNotFound') { unavailable(res, 404, 'This tracking link is invalid.'); return; }
    next(error);
  }
}

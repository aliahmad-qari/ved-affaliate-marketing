import type { Partner } from '../types/auth.ts';
import type { Campaign } from '../types/campaign.ts';
import type { PartnerCampaignItem } from '../types/partner.ts';

export type PartnerCampaignLinkResponse = {
  ownerKey: string;
  campaigns: PartnerCampaignItem[];
};

export function partnerCampaignOwnerKey(partner: Pick<Partner, 'partnerId' | 'referralCode'> | null | undefined): string | null {
  if (!partner || typeof partner.partnerId !== 'string' || typeof partner.referralCode !== 'string') return null;
  const partnerId = partner.partnerId.trim().toUpperCase();
  const referralCode = partner.referralCode.trim().toUpperCase();
  return partnerId && referralCode ? `${partnerId}\u0000${referralCode}` : null;
}

/** Select only the authenticated server response owned by the current partner. */
export function serverCampaignTrackingUrl(
  campaign: Pick<Campaign, '_id' | 'slug'>,
  currentOwnerKey: string | null,
  response: PartnerCampaignLinkResponse | null,
): string | null {
  if (!currentOwnerKey || !response || response.ownerKey !== currentOwnerKey) return null;
  const row = campaign._id
    ? response.campaigns.find(item => String(item._id || '') === String(campaign._id))
    : response.campaigns.find(item => item.slug === campaign.slug);
  return typeof row?.trackingUrl === 'string' && row.trackingUrl.trim() ? row.trackingUrl : null;
}

/** Build a WhatsApp share wrapper around the exact URL returned by the API. */
export function campaignWhatsAppShareUrl(campaign: Pick<Campaign, 'name' | 'companyName' | 'requiredAction'>, trackingUrl: string): string {
  const text = `Open an account on ${campaign.name} (${campaign.companyName})!\nRequired Action: ${campaign.requiredAction}\nApply here: ${trackingUrl}`;
  const share = new URL('https://wa.me/');
  share.searchParams.set('text', text);
  return share.toString();
}

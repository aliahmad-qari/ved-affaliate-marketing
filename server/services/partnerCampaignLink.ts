import type { Request } from 'express';

export function partnerPublicBaseUrl(req: Request): string {
  const configured = (process.env.FRONTEND_URL || '').split(',')[0].trim().replace(/\/$/, '');
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (['http:', 'https:'].includes(parsed.protocol)) return parsed.origin;
    } catch { /* Fall back to the current application origin. */ }
  }
  const forwarded = req.get('x-forwarded-proto')?.split(',')[0].trim();
  const protocol = forwarded === 'https' || req.protocol === 'https' ? 'https' : 'http';
  return `${protocol}://${req.get('host') || 'localhost'}`;
}

/** The same campaign/referral/partner link format used by the partner campaigns endpoint. */
export function buildPartnerCampaignTrackingUrl(baseUrl: string, slug: string, referralCode: string, partnerId: string): string {
  const base = baseUrl.replace(/\/$/, '');
  const query = new URLSearchParams({ ref: referralCode, pid: partnerId });
  return `${base}/campaigns/${encodeURIComponent(slug)}?${query.toString()}`;
}

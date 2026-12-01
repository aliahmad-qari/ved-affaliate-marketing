const html = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
const plain = (value: unknown, limit = 180) => String(value ?? '').replace(/[\r\n\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);

export type CampaignAnnouncementEmailInput = {
  campaign: { name: string; companyName: string; campaignType: string; payoutType?: string; payout?: number | null; payoutPercentage?: number | null; payoutBasis?: string; currency?: string };
  partnerName: string;
  payoutLabel: string;
  dashboardUrl: string;
  unsubscribeUrl: string;
};

export function campaignAnnouncementEmail(input: CampaignAnnouncementEmailInput) {
  const campaignName = plain(input.campaign.name, 140) || 'New campaign';
  const companyName = plain(input.campaign.companyName, 120);
  const category = plain(input.campaign.campaignType, 80) || 'Campaign';
  const partnerName = plain(input.partnerName, 100) || 'Partner';
  const payoutLabel = plain(input.payoutLabel, 180) || 'View your applicable payout in the partner dashboard.';
  const subject = `New Campaign Live: ${campaignName} | VED Affiliate`;
  const textContent = [
    `Dear ${partnerName},`, '',
    'A new campaign is now live on VED Affiliate.', '',
    `Campaign Name: ${campaignName}`,
    companyName ? `Company: ${companyName}` : '',
    `Category: ${category}`,
    `Applicable payout: ${payoutLabel}`,
    'Status: Live', '',
    'Sign in to your partner dashboard to review campaign terms and access your tracking link. Commission is subject to campaign terms, lead validation and applicable approval rules.',
    `View Live Campaign: ${input.dashboardUrl}`, '',
    'Best regards,', 'VED Affiliate Pvt. Limited', 'Promote • Earn • Grow', '',
    `Campaign email preferences: ${input.unsubscribeUrl}`,
  ].filter(Boolean).join('\n');
  const htmlContent = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#070b14;font-family:Arial,sans-serif;color:#e2e8f0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#070b14"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#0b1325;border:1px solid #263650;border-radius:14px"><tr><td style="padding:28px 24px"><p style="margin:0;color:#e5c35a;font-weight:bold;letter-spacing:2px">VED AFFILIATE</p><p style="margin:4px 0 22px;color:#aab3c2;font-size:12px">PVT. LIMITED</p><h1 style="font-size:22px;line-height:1.3;color:#fff">New campaign is live</h1><p style="line-height:1.65">Dear ${html(partnerName)},</p><p style="line-height:1.65">A new campaign is now live on VED Affiliate.</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0;border-collapse:collapse"><tr><td style="padding:9px 0;color:#aab3c2">Campaign</td><td style="padding:9px 0;color:#fff;font-weight:bold">${html(campaignName)}</td></tr>${companyName ? `<tr><td style="padding:9px 0;color:#aab3c2">Company</td><td style="padding:9px 0;color:#fff">${html(companyName)}</td></tr>` : ''}<tr><td style="padding:9px 0;color:#aab3c2">Category</td><td style="padding:9px 0;color:#fff">${html(category)}</td></tr><tr><td style="padding:9px 0;color:#aab3c2">Applicable payout</td><td style="padding:9px 0;color:#fff">${html(payoutLabel)}</td></tr><tr><td style="padding:9px 0;color:#aab3c2">Status</td><td style="padding:9px 0;color:#72e0a4">Live</td></tr></table><p style="line-height:1.65;color:#cbd5e1">Review campaign terms and use your own tracking link after signing in. Payouts depend on campaign terms, lead validation and applicable approval rules.</p><p style="margin:26px 0"><a href="${html(input.dashboardUrl)}" style="display:inline-block;background:#d4af37;color:#071020;padding:13px 20px;border-radius:7px;text-decoration:none;font-weight:bold">View Live Campaign</a></p><p style="line-height:1.6">Best regards,<br>VED Affiliate Pvt. Limited<br><span style="color:#e5c35a">Promote • Earn • Grow</span></p><hr style="border:0;border-top:1px solid #263650;margin:24px 0"><p style="font-size:12px;color:#aab3c2">To stop campaign announcement emails, <a href="${html(input.unsubscribeUrl)}" style="color:#e5c35a">manage your email preferences</a>.</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, textContent, htmlContent };
}

export function campaignAnnouncementDigestEmail(input: {
  campaigns: Array<{ campaign: CampaignAnnouncementEmailInput['campaign']; payoutLabel: string }>;
  partnerName: string; dashboardUrl: string; unsubscribeUrl: string;
}) {
  const campaigns = input.campaigns;
  const partnerName = plain(input.partnerName, 100) || 'Partner';
  const subject = 'Live Campaigns Available | VED Affiliate';
  const rowsText = campaigns.map(({ campaign, payoutLabel }, index) => [
    `${index + 1}. ${plain(campaign.name, 140) || 'Campaign'}`,
    `   Category: ${plain(campaign.campaignType, 80) || 'Campaign'}`,
    `   Applicable payout: ${plain(payoutLabel, 180) || 'Review campaign terms in your dashboard.'}`,
  ].join('\n')).join('\n\n');
  const textContent = [
    `Dear ${partnerName},`, '',
    'Here are the campaigns currently live on VED Affiliate:', '', rowsText, '',
    'Sign in to your partner dashboard to review campaign terms and access your tracking links. Commission is subject to campaign terms and validation.',
    `View Live Campaigns: ${input.dashboardUrl}`, '', 'Best regards,', 'VED Affiliate Pvt. Limited',
    'Promote • Earn • Grow', '', `Campaign email preferences: ${input.unsubscribeUrl}`,
  ].join('\n');
  const rowsHtml = campaigns.map(({ campaign, payoutLabel }) => `<tr><td style="padding:12px 0;border-bottom:1px solid #263650"><strong style="color:#fff">${html(plain(campaign.name, 140) || 'Campaign')}</strong><br><span style="color:#aab3c2">${html(plain(campaign.campaignType, 80) || 'Campaign')}</span><br><span style="color:#e5c35a">${html(plain(payoutLabel, 180) || 'Review campaign terms in your dashboard.')}</span></td></tr>`).join('');
  const htmlContent = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#070b14;font-family:Arial,sans-serif;color:#e2e8f0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#070b14"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#0b1325;border:1px solid #263650;border-radius:14px"><tr><td style="padding:28px 24px"><p style="margin:0;color:#e5c35a;font-weight:bold;letter-spacing:2px">VED AFFILIATE</p><p style="margin:4px 0 22px;color:#aab3c2;font-size:12px">PVT. LIMITED</p><h1 style="font-size:22px;line-height:1.3;color:#fff">Currently live campaigns</h1><p style="line-height:1.65">Dear ${html(partnerName)},</p><p style="line-height:1.65">Review the campaigns currently live on VED Affiliate:</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rowsHtml}</table><p style="line-height:1.65;color:#cbd5e1">Access your own tracking links after signing in. Payouts depend on campaign terms, lead validation and applicable approval rules.</p><p style="margin:26px 0"><a href="${html(input.dashboardUrl)}" style="display:inline-block;background:#d4af37;color:#071020;padding:13px 20px;border-radius:7px;text-decoration:none;font-weight:bold">View Live Campaigns</a></p><p>Best regards,<br>VED Affiliate Pvt. Limited<br><span style="color:#e5c35a">Promote • Earn • Grow</span></p><hr style="border:0;border-top:1px solid #263650;margin:24px 0"><p style="font-size:12px;color:#aab3c2">To stop campaign announcement emails, <a href="${html(input.unsubscribeUrl)}" style="color:#e5c35a">manage your email preferences</a>.</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, textContent, htmlContent };
}

export function campaignPayoutLabel(campaign: CampaignAnnouncementEmailInput['campaign'], partnerPayout: { payoutSnapshot: number; payoutTypeSnapshot?: string; payoutRateSnapshot?: number | null; payoutBasisSnapshot?: string }): string {
  if (partnerPayout.payoutTypeSnapshot === 'PERCENTAGE' && partnerPayout.payoutRateSnapshot && partnerPayout.payoutBasisSnapshot) {
    const basis = partnerPayout.payoutBasisSnapshot === 'LOAN_DISBURSED_AMOUNT' ? 'verified actual loan disbursement' : 'campaign-agreed eligible premium';
    return `${partnerPayout.payoutRateSnapshot}% of ${basis}; subject to campaign terms and validation.`;
  }
  if (partnerPayout.payoutTypeSnapshot !== 'PERCENTAGE' && Number.isFinite(partnerPayout.payoutSnapshot) && partnerPayout.payoutSnapshot > 0) {
    return `₹${Number(partnerPayout.payoutSnapshot).toLocaleString('en-IN')} configured per eligible lead; subject to campaign terms and validation.`;
  }
  return 'Review the campaign terms in your dashboard for your applicable payout.';
}

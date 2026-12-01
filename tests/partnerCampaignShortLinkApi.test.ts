import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { getPartnerCampaigns } from '../server/controllers/partnerDataController.ts';
import { Campaign } from '../server/models/Campaign.ts';
import { CampaignShortLink } from '../server/models/CampaignShortLink.ts';

function query<T>(value: T) {
  return { select() { return this; }, sort() { return this; }, lean() { return this; }, exec: async () => value };
}

test('authenticated campaign API issues short URLs for live direct-redirect and registration campaigns, with exact legacy fallback', async t => {
  const previous = {
    readyState: mongoose.connection.readyState,
    nodeEnv: process.env.NODE_ENV,
    enabled: process.env.VED_SHORT_LINKS_ENABLED,
    frontend: process.env.FRONTEND_URL,
  };
  mongoose.connection.readyState = 1;
  process.env.NODE_ENV = 'test';
  process.env.VED_SHORT_LINKS_ENABLED = 'true';
  process.env.FRONTEND_URL = 'https://vedaffiliatepvtltd.com';
  t.after(() => {
    mongoose.connection.readyState = previous.readyState as any;
    for (const [key, value] of Object.entries({ NODE_ENV: previous.nodeEnv, VED_SHORT_LINKS_ENABLED: previous.enabled, FRONTEND_URL: previous.frontend })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });

  const campaignRows = [
    { _id: 'campaign-investment', slug: 'investment', name: 'Investment', companyName: 'Company A', campaignType: 'Direct Redirect', description: '', requiredAction: 'Continue', payout: 100, payoutType: 'FIXED', currency: 'INR', payoutTerms: '', rules: [], status: 'LIVE', isFeatured: false, sortOrder: 1 },
    { _id: 'campaign-registration', slug: 'registration-offer', name: 'Registration Offer', companyName: 'Company B', campaignType: 'Registration', description: '', requiredAction: 'Register', payout: 200, payoutType: 'FIXED', currency: 'INR', payoutTerms: '', rules: [], status: 'LIVE', isFeatured: false, sortOrder: 2 },
  ].map(row => ({ ...row, toJSON: () => row }));
  t.mock.method(Campaign, 'find', (filter: any) => {
    assert.deepEqual(filter, { status: { $in: ['LIVE', 'PAUSED'] } });
    return query(campaignRows) as any;
  });

  const rows = new Map<string, { token: string }>();
  const keyOf = (value: any) => [value.campaignId, value.partnerId, value.referralCode, value.subTeamTrackingId].join('|');
  t.mock.method(CampaignShortLink, 'init', async () => CampaignShortLink as any);
  t.mock.method(CampaignShortLink, 'findOneAndUpdate', (filter: any, update: any) => {
    const key = keyOf(filter);
    if (!rows.has(key)) rows.set(key, { token: update.$setOnInsert.token });
    return { exec: async () => rows.get(key) } as any;
  });
  t.mock.method(CampaignShortLink, 'findOne', (filter: any) => query(rows.get(keyOf(filter)) || null) as any);

  async function request() {
    let response: any;
    const res: any = { status() { return this; }, json(value: any) { response = value; return this; } };
    const req: any = { user: { partnerId: 'VED-PTR-1', referralCode: 'REF-1', payoutSettings: {} }, get: () => 'vedaffiliatepvtltd.com', protocol: 'https' };
    await getPartnerCampaigns(req, res, error => { throw error; });
    return response;
  }

  const shortResult = await request();
  assert.equal(shortResult.success, true);
  assert.equal(shortResult.data.length, 2);
  for (const campaign of shortResult.data) {
    assert.match(campaign.trackingUrl, /^https:\/\/vedaffiliatepvtltd\.com\/c\/[A-Za-z0-9_-]{16}$/);
    assert.equal(new URL(campaign.trackingUrl).pathname.split('/').length, 3, 'one first-party short path is returned');
  }
  assert.equal(rows.size, 2, 'campaign identity is part of each server-side mapping');

  process.env.VED_SHORT_LINKS_ENABLED = 'false';
  const fallbackResult = await request();
  assert.equal(fallbackResult.data[0].trackingUrl, 'https://vedaffiliatepvtltd.com/campaigns/investment?ref=REF-1&pid=VED-PTR-1');
  assert.equal(fallbackResult.data[1].trackingUrl, 'https://vedaffiliatepvtltd.com/campaigns/registration-offer?ref=REF-1&pid=VED-PTR-1');
});

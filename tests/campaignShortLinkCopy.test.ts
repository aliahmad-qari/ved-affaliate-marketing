import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { campaignWhatsAppShareUrl, partnerCampaignOwnerKey, serverCampaignTrackingUrl } from '../src/lib/partnerCampaignTracking.ts';

const campaign = { _id: 'campaign-investment', slug: 'investment', name: 'Investment', companyName: 'VED Test Co', requiredAction: 'Open an account' };
const partnerA = { partnerId: 'VED-PTR-A', referralCode: 'REF-A' };
const shortUrl = 'https://vedaffiliatepvtltd.com/c/AbCdEf0123456789';

test('Copy Link and WhatsApp share use the authenticated API trackingUrl exactly once', () => {
  const ownerKey = partnerCampaignOwnerKey(partnerA);
  const response = { ownerKey: ownerKey!, campaigns: [{ ...campaign, status: 'LIVE', campaignType: 'Direct Redirect', trackingUrl: shortUrl, whatsappShareUrl: `https://wa.me/?text=${encodeURIComponent(shortUrl)}` }] };
  const selected = serverCampaignTrackingUrl(campaign, ownerKey, response);
  assert.equal(selected, shortUrl);

  const share = new URL(campaignWhatsAppShareUrl(campaign, selected!));
  const text = share.searchParams.get('text') || '';
  assert.equal(share.origin, 'https://wa.me');
  assert.equal(text.split(shortUrl).length - 1, 1, 'share message contains one copy of the server URL');
  assert.equal(text.slice(text.indexOf('Apply here: ') + 'Apply here: '.length), shortUrl);

  const component = readFileSync(new URL('../src/pages/CampaignsPage.tsx', import.meta.url), 'utf8');
  assert.match(component, /fetchPartnerCampaigns\(\)/);
  assert.match(component, /handleCopyPartnerLink[\s\S]*?getCampaignTrackingUrl\(campaign\)/);
  assert.match(component, /handleShareWhatsApp[\s\S]*?getCampaignTrackingUrl\(campaign\)/);
  assert.match(component, /campaignWhatsAppShareUrl\(campaign, link\)/);
});

test('server-selected legacy fallback is copied as returned without client reconstruction', () => {
  const ownerKey = partnerCampaignOwnerKey(partnerA);
  const legacy = 'https://vedaffiliatepvtltd.com/campaigns/investment?ref=REF-A&pid=VED-PTR-A';
  const response = { ownerKey: ownerKey!, campaigns: [{ ...campaign, status: 'LIVE', trackingUrl: legacy }] };
  assert.equal(serverCampaignTrackingUrl(campaign, ownerKey, response), legacy);
});

test('cached campaign URLs are rejected across partner, referral and missing response contexts', () => {
  const ownerKey = partnerCampaignOwnerKey(partnerA);
  const response = { ownerKey: ownerKey!, campaigns: [{ ...campaign, trackingUrl: shortUrl }] };
  assert.equal(serverCampaignTrackingUrl(campaign, partnerCampaignOwnerKey({ partnerId: 'VED-PTR-B', referralCode: 'REF-B' }), response), null);
  assert.equal(serverCampaignTrackingUrl(campaign, partnerCampaignOwnerKey({ partnerId: 'VED-PTR-A', referralCode: 'REF-CHANGED' }), response), null);
  assert.equal(serverCampaignTrackingUrl(campaign, ownerKey, null), null);
});

test('tracking URL selection is campaign-identity scoped and accepts direct and registration campaigns', () => {
  const ownerKey = partnerCampaignOwnerKey(partnerA);
  const registrationUrl = 'https://vedaffiliatepvtltd.com/c/ZYxWvUtSrQpOnM12';
  const response = { ownerKey: ownerKey!, campaigns: [
    { ...campaign, trackingUrl: shortUrl, campaignType: 'Direct Redirect' },
    { ...campaign, _id: 'campaign-registration', slug: 'registration-offer', trackingUrl: registrationUrl, campaignType: 'Registration' },
  ] };
  assert.equal(serverCampaignTrackingUrl(campaign, ownerKey, response), shortUrl);
  assert.equal(serverCampaignTrackingUrl({ _id: 'campaign-registration', slug: 'registration-offer' }, ownerKey, response), registrationUrl);
  assert.equal(serverCampaignTrackingUrl({ _id: 'other-campaign', slug: 'investment' }, ownerKey, response), null);
});

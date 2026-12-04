import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { createApp } from '../server/app.ts';
import { Campaign } from '../server/models/Campaign.ts';
import { getInitialCampaignAnnouncementPreview } from '../server/controllers/campaignAnnouncementController.ts';
import { CampaignAnnouncementEvent } from '../server/models/CampaignAnnouncementEvent.ts';
import { CampaignAnnouncementRecipient } from '../server/models/CampaignAnnouncementRecipient.ts';
import { CampaignEmailDispatchLock } from '../server/models/CampaignEmailDispatchLock.ts';
import { CampaignEmailPreference } from '../server/models/CampaignEmailPreference.ts';
import { CampaignShortLink } from '../server/models/CampaignShortLink.ts';
import { Partner } from '../server/models/Partner.ts';
import { PartnerSubTeamLink } from '../server/models/PartnerSubTeamLink.ts';
import { campaignAnnouncementDigestEmail, campaignAnnouncementEmail, campaignPayoutLabel } from '../server/services/campaignAnnouncementEmail.ts';
import { announcementStateForCampaignCreate, announcementStateForFirstPublication, campaignAnnouncementSnapshot, campaignEmailDispatchConfiguration, campaignEmailStorageReady, enqueueCampaignAnnouncement, enqueueInitialCombinedAnnouncement, processCampaignAnnouncementOnce, recoverFirstPublicationIntents } from '../server/services/campaignEmailNotifications.ts';
import { databaseConnectionOptions } from '../server/config/db.ts';
import { campaignShortLinkStorageReady } from '../server/services/campaignShortLinks.ts';
import { getOrCreateCampaignShortUrl } from '../server/services/campaignShortLinks.ts';
import { CampaignEmailDeliveryError, sendCampaignAnnouncementEmail } from '../server/services/brevoEmail.ts';

function query<T>(value: T) {
  return { select() { return this; }, sort() { return this; }, limit() { return this; }, lean() { return this; }, exec: async () => value };
}

test('short links are persistent per full campaign/partner/referral/sub-team context and keep long links as flag-off fallback', async t => {
  const previous = { enabled: process.env.VED_SHORT_LINKS_ENABLED, nodeEnv: process.env.NODE_ENV, frontend: process.env.FRONTEND_URL };
  const previousReadyState = mongoose.connection.readyState;
  process.env.NODE_ENV = 'test'; process.env.VED_SHORT_LINKS_ENABLED = 'true'; process.env.FRONTEND_URL = 'https://vedaffiliatepvtltd.com';
  mongoose.connection.readyState = 1;
  const map = new Map<string, { token: string; campaignSlug: string }>();
  const keyOf = (input: any) => [input.campaignId, input.partnerId, input.referralCode, input.subTeamTrackingId].join('|');
  t.mock.method(CampaignShortLink, 'init', async () => CampaignShortLink as any);
  t.mock.method(CampaignShortLink, 'findOneAndUpdate', (input: any, update: any) => {
    const key = keyOf(input);
    if (!map.has(key)) map.set(key, { token: update.$setOnInsert.token, campaignSlug: update.$setOnInsert.campaignSlug });
    return { exec: async () => map.get(key) } as any;
  });
  t.mock.method(CampaignShortLink, 'findOne', (input: any) => query(map.get(keyOf(input)) || null) as any);
  t.after(() => {
    mongoose.connection.readyState = previousReadyState as any;
    if (previous.enabled === undefined) delete process.env.VED_SHORT_LINKS_ENABLED; else process.env.VED_SHORT_LINKS_ENABLED = previous.enabled;
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous.nodeEnv;
    if (previous.frontend === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = previous.frontend;
  });

  const req = {} as any;
  const context = { campaignId: 'campaign-1', campaignSlug: 'funding-campaign', partnerId: 'VED-PTR-12', referralCode: 'VED123', subTeamTrackingId: 'SUB-A' };
  const first = await getOrCreateCampaignShortUrl(req, context);
  const repeated = await getOrCreateCampaignShortUrl(req, context);
  const differentSubTeam = await getOrCreateCampaignShortUrl(req, { ...context, subTeamTrackingId: 'SUB-B' });
  assert.match(first || '', /^https:\/\/vedaffiliatepvtltd\.com\/c\/[A-Za-z0-9_-]{16}$/);
  assert.equal(repeated, first);
  assert.notEqual(differentSubTeam, first);
  process.env.VED_SHORT_LINKS_ENABLED = 'false';
  assert.equal(await getOrCreateCampaignShortUrl(req, context), null);
  assert.equal(map.size, 2);
});

test('short-link resolver rejects attribution overrides and redirects only to the stored campaign context', async t => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousShortFlag = process.env.VED_SHORT_LINKS_ENABLED;
  const previousReadyState = mongoose.connection.readyState;
  process.env.NODE_ENV = 'test'; process.env.VED_SHORT_LINKS_ENABLED = 'false';
  mongoose.connection.readyState = 1;
  t.mock.method(CampaignShortLink, 'init', async () => CampaignShortLink as any);
  t.mock.method(CampaignShortLink, 'findOne', (filter: any) => query(filter.token === 'AbCdEf0123456789' ? {
    token: filter.token, campaignId: 'campaign-db-id', campaignSlug: 'old-campaign-slug', partnerId: 'VED-PTR-12', referralCode: 'VED123', subTeamTrackingId: '',
  } : filter.token === 'SubTeam000000001' ? {
    token: filter.token, campaignId: 'campaign-db-id', campaignSlug: 'old-campaign-slug', partnerId: 'VED-PTR-12', referralCode: 'VED123', subTeamTrackingId: 'SUB-TRACK-7',
  } : null) as any);
  let campaignStatus = 'LIVE';
  t.mock.method(Campaign, 'findOne', (filter: any) => {
    assert.deepEqual(filter.status, { $in: ['LIVE', 'PAUSED'] });
    return { ...query({ _id: 'campaign-db-id', slug: 'stored-campaign', status: campaignStatus }), select() { return this; } } as any;
  });
  t.mock.method(Partner, 'findOne', () => query({ _id: 'partner-db-id' }) as any);
  let subTeamOwner = 'VED-PTR-12';
  t.mock.method(PartnerSubTeamLink, 'findOne', (filter: any) => {
    assert.deepEqual(filter, { trackingId: 'SUB-TRACK-7', campaignId: 'campaign-db-id', status: 'ACTIVE' });
    return query({ _id: 'subteam-db-id', trackingId: 'SUB-TRACK-7', campaignId: 'campaign-db-id', campaignSlug: 'stored-campaign', partnerId: subTeamOwner, status: 'ACTIVE' }) as any;
  });
  t.after(() => { mongoose.connection.readyState = previousReadyState as any; if (previousNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousNodeEnv; if (previousShortFlag === undefined) delete process.env.VED_SHORT_LINKS_ENABLED; else process.env.VED_SHORT_LINKS_ENABLED = previousShortFlag; });

  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const tampered = await fetch(`${base}/c/AbCdEf0123456789?ref=OTHER&pid=OTHER`, { redirect: 'manual' });
  assert.equal(tampered.status, 404);
  assert.equal((await fetch(`${base}/c/not-a-valid-token`, { redirect: 'manual' })).status, 404);
  const valid = await fetch(`${base}/c/AbCdEf0123456789`, { redirect: 'manual' });
  assert.equal(valid.status, 302);
  assert.equal(valid.headers.get('location'), '/campaigns/stored-campaign?ref=VED123&pid=VED-PTR-12');
  const subTeam = await fetch(`${base}/c/SubTeam000000001`, { redirect: 'manual' });
  assert.equal(subTeam.status, 302);
  assert.equal(subTeam.headers.get('location'), '/campaigns/stored-campaign?ref=VED123&pid=VED-PTR-12&subteam=SUB-TRACK-7');
  subTeamOwner = 'VED-PTR-OTHER';
  const wrongOwner = await fetch(`${base}/c/SubTeam000000001`, { redirect: 'manual' });
  assert.equal(wrongOwner.status, 410, 'sub-team ownership is verified against the canonical campaign and parent partner');
  campaignStatus = 'PAUSED';
  const paused = await fetch(`${base}/c/AbCdEf0123456789`, { redirect: 'manual' });
  assert.equal(paused.status, 302, 'paused campaign links follow the existing campaign landing availability rule');
  assert.equal(paused.headers.get('location'), '/campaigns/stored-campaign?ref=VED123&pid=VED-PTR-12');
});

test('campaign announcement snapshot excludes destination secrets and email safely escapes dynamic campaign content', () => {
  const snapshot = campaignAnnouncementSnapshot({
    _id: 'campaign-1', name: '<img src=x onerror=1>', slug: 'campaign-one', status: 'LIVE',
    baseTrackingUrl: 'https://private-advertiser.example/private?token=secret', payoutType: 'PERCENTAGE',
    payoutPercentage: 2.5, payoutBasis: 'LOAN_DISBURSED_AMOUNT',
  });
  assert.equal('baseTrackingUrl' in snapshot, false);
  const email = campaignAnnouncementEmail({
    campaign: { name: '<script>alert(1)</script>', companyName: 'Company & Co', campaignType: 'Loan' },
    partnerName: '<b>Partner</b>', payoutLabel: campaignPayoutLabel({ name: '', companyName: '', campaignType: '' }, { payoutSnapshot: 0, payoutTypeSnapshot: 'PERCENTAGE', payoutRateSnapshot: 2.5, payoutBasisSnapshot: 'LOAN_DISBURSED_AMOUNT' }),
    dashboardUrl: 'https://vedaffiliatepvtltd.com/campaigns', unsubscribeUrl: 'https://vedaffiliatepvtltd.com/api/public/campaign-email/unsubscribe?token=opaque',
  });
  assert.match(email.subject, /^New Campaign Live:/);
  assert.match(email.htmlContent, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(email.htmlContent, /<script>/);
  assert.match(email.textContent, /2\.5% of verified actual loan disbursement/);
  assert.match(email.textContent, /Campaign email preferences:/);
});

test('admin initial preview combines every current LIVE campaign and exposes no recipient or destination data', async t => {
  const previousReadyState = mongoose.connection.readyState;
  mongoose.connection.readyState = 0;
  t.mock.method(Campaign, 'find', (filter: any) => {
    assert.deepEqual(filter, { status: 'LIVE' });
    return query([{
      _id: 'campaign-preview', name: '<img src=x onerror=1>', slug: 'preview-campaign',
      companyName: 'Preview Company', campaignType: 'Loan', status: 'LIVE', payoutType: 'PERCENTAGE',
      payoutPercentage: 2.5, payoutBasis: 'LOAN_DISBURSED_AMOUNT',
      baseTrackingUrl: 'https://private-vendor.example/?secret=must-not-leak',
    }, { _id: 'campaign-preview-2', name: 'Second', campaignType: 'Insurance', status: 'LIVE' }]) as any;
  });
  t.after(() => { mongoose.connection.readyState = previousReadyState as any; });

  let body: any;
  const res: any = { set() { return this; }, json(value: any) { body = value; return this; }, status() { return this; } };
  await getInitialCampaignAnnouncementPreview({ params: {} } as any, res, error => { throw error; });

  assert.equal(body.success, true);
  assert.equal(body.data.preview.subject, 'Live Campaigns Available | VED Affiliate');
  assert.match(body.data.preview.htmlContent, /Currently live campaigns/);
  assert.match(body.data.preview.htmlContent, /&lt;img src=x onerror=1&gt;/);
  assert.doesNotMatch(body.data.preview.htmlContent, /<img src=x/);
  assert.match(body.data.preview.textContent, /1\. <img src=x onerror=1>/);
  assert.match(body.data.preview.htmlContent, /Second/);
  assert.equal(body.data.preview.campaignCount, 2);
  assert.match(body.data.preview.htmlContent, /Partner Name/);
  assert.doesNotMatch(JSON.stringify(body), /private-vendor|must-not-leak|@/);
  assert.match(body.data.preview.htmlContent, /href="#"/);
});

test('campaign email queue is feature-flagged and idempotent under repeated and racing publication calls', async t => {
  const previous = { flag: process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED, nodeEnv: process.env.NODE_ENV, ready: mongoose.connection.readyState };
  process.env.NODE_ENV = 'test'; process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = 'true';
  mongoose.connection.readyState = 1;
  for (const model of [CampaignAnnouncementEvent, CampaignAnnouncementRecipient, CampaignEmailPreference, CampaignEmailDispatchLock]) {
    t.mock.method(model, 'init', async () => model as any);
  }
  const events = new Map<string, any>();
  let createAttempts = 0;
  let storedEvents = 0;
  t.mock.method(Partner, 'findOne', () => query({ _id: '507f1f77bcf86cd799439011' }) as any);
  t.mock.method(CampaignAnnouncementEvent, 'findOne', (filter: any) => query(events.get(filter.announcementKey) || null) as any);
  t.mock.method(CampaignAnnouncementEvent, 'create', async (input: any) => {
    createAttempts++;
    if (input.campaignId === 'queue-write-fails') throw new Error('synthetic queue persistence failure');
    if (events.has(input.announcementKey)) throw Object.assign(new Error('duplicate'), { code: 11000 });
    const event = { _id: `event-${createAttempts}`, ...input };
    events.set(input.announcementKey, event);
    storedEvents++;
    return event;
  });
  let manualLockOwner = '';
  t.mock.method(CampaignEmailDispatchLock, 'findOneAndUpdate', (_filter: any, update: any) => {
    if (manualLockOwner) return query(null) as any;
    manualLockOwner = update.$set.owner;
    return query({ _id: 'manual-lock' }) as any;
  });
  t.mock.method(CampaignEmailDispatchLock, 'updateOne', (filter: any) => {
    if (manualLockOwner === filter.owner) manualLockOwner = '';
    return query({ modifiedCount: 1 }) as any;
  });
  t.mock.method(CampaignAnnouncementEvent, 'countDocuments', (filter: any) => query([...events.values()].filter(event =>
    event.kind === filter.kind && event.source === filter.source && event.createdAt >= filter.createdAt.$gte && event.createdAt < filter.createdAt.$lt).length) as any);
  t.after(() => {
    mongoose.connection.readyState = previous.ready as any;
    if (previous.flag === undefined) delete process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED; else process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = previous.flag;
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous.nodeEnv;
  });

  process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = 'false';
  assert.equal((await enqueueCampaignAnnouncement({ _id: 'disabled', status: 'LIVE' }, 'AUTO_LIVE')).reason, 'DISABLED');
  process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = 'true';
  const campaign = { _id: 'campaign-unique', name: 'Campaign', slug: 'campaign', status: 'LIVE', firstPublicationAnnouncementState: 'PENDING' };
  const results = await Promise.all(Array.from({ length: 8 }, () => enqueueCampaignAnnouncement(campaign, 'AUTO_LIVE')));
  assert.equal(createAttempts, 8);
  assert.equal(storedEvents, 1);
  assert.equal(results.filter(result => result.created).length, 1);
  assert.ok(results.every(result => result.queued));
  assert.equal((await enqueueCampaignAnnouncement({ _id: 'unmarked-legacy', status: 'LIVE' }, 'AUTO_LIVE')).reason, 'NO_FIRST_PUBLICATION_INTENT');
  assert.equal((await enqueueCampaignAnnouncement({ _id: 'queue-write-fails', status: 'LIVE', firstPublicationAnnouncementState: 'PENDING' }, 'AUTO_LIVE')).reason, 'QUEUE_WRITE_FAILED');
  const liveCampaigns = [
    { _id: 'live-1', name: 'One', status: 'LIVE' }, { _id: 'live-2', name: 'Two', status: 'LIVE' }, { _id: 'draft', name: 'Draft', status: 'DRAFT' },
  ];
  const confirmationKey = 'a'.repeat(48);
  const initial = await enqueueInitialCombinedAnnouncement(liveCampaigns, 'admin-synthetic', undefined, confirmationKey);
  const retry = await enqueueInitialCombinedAnnouncement(liveCampaigns, 'admin-synthetic', undefined, confirmationKey);
  assert.equal(initial.created, true);
  assert.equal(retry.created, false);
  assert.equal(retry.reason, 'ALREADY_EXISTS');
  const initialEvent = events.get(`manual-combined:${confirmationKey}`);
  assert.equal(initialEvent.kind, 'INITIAL_COMBINED');
  assert.equal(initialEvent.campaignSnapshot.length, 2);
  assert.equal(initial.queued, true);
  assert.equal(retry.queued, true);
});

test('campaign notification admin endpoints retain admin authentication', async t => {
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  assert.equal((await fetch(`${base}/api/admin/campaign-email/initial/preview`)).status, 401);
  assert.equal((await fetch(`${base}/api/admin/campaign-email/initial`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: true }) })).status, 401);
  assert.equal((await fetch(`${base}/api/admin/campaign-email-events/id/retry`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: true }) })).status, 401);
});

test('campaign announcement transport uses mocked Brevo, one-recipient privacy, and safe transient/unknown classifications', async t => {
  const prior = {
    key: process.env.BREVO_API_KEY, sender: process.env.EMAIL_FROM_ADDRESS,
    appUrl: process.env.PUBLIC_APP_URL, nodeEnv: process.env.NODE_ENV,
  };
  process.env.NODE_ENV = 'test'; process.env.BREVO_API_KEY = 'synthetic-test-key';
  process.env.EMAIL_FROM_ADDRESS = 'sender@example.test'; process.env.PUBLIC_APP_URL = 'https://vedaffiliatepvtltd.com';
  const requests: any[] = [];
  t.mock.method(globalThis, 'fetch', async (input: any, init: any) => {
    requests.push({ url: String(input), body: JSON.parse(init.body) });
    return { status: 201, body: { cancel: async () => {} } } as any;
  });
  t.after(() => {
    for (const [key, value] of Object.entries({ BREVO_API_KEY: prior.key, EMAIL_FROM_ADDRESS: prior.sender, PUBLIC_APP_URL: prior.appUrl, NODE_ENV: prior.nodeEnv })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  await sendCampaignAnnouncementEmail('partner@example.test', { subject: 'Subject', htmlContent: '<p>hello</p>', textContent: 'hello' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.brevo.com/v3/smtp/email');
  assert.deepEqual(requests[0].body.to, [{ email: 'partner@example.test' }]);
  assert.equal(requests[0].body.textContent, 'hello');

  const status = { value: 429 };
  t.mock.restoreAll();
  t.mock.method(globalThis, 'fetch', async () => ({ status: status.value, body: { cancel: async () => {} } }) as any);
  await assert.rejects(sendCampaignAnnouncementEmail('partner@example.test', { subject: 'Subject', htmlContent: '', textContent: '' }),
    (error: any) => error instanceof CampaignEmailDeliveryError && error.kind === 'RETRYABLE' && error.safeCode === 'PROVIDER_RATE_LIMIT');
  status.value = 503;
  await assert.rejects(sendCampaignAnnouncementEmail('partner@example.test', { subject: 'Subject', htmlContent: '', textContent: '' }),
    (error: any) => error instanceof CampaignEmailDeliveryError && error.kind === 'UNKNOWN');
  t.mock.restoreAll();
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('synthetic network failure'); });
  await assert.rejects(sendCampaignAnnouncementEmail('partner@example.test', { subject: 'Subject', htmlContent: '', textContent: '' }),
    (error: any) => error instanceof CampaignEmailDeliveryError && error.kind === 'UNKNOWN');
});

test('combined announcement email contains every campaign and applicable payout labels in safe HTML and text', () => {
  const email = campaignAnnouncementDigestEmail({
    partnerName: '<Partner>', dashboardUrl: 'https://vedaffiliatepvtltd.com/campaigns', unsubscribeUrl: 'https://vedaffiliatepvtltd.com/unsubscribe',
    campaigns: [
      { campaign: { name: '<Loan>', companyName: 'Lender', campaignType: 'Loan' }, payoutLabel: '2.5% of verified actual loan disbursement' },
      { campaign: { name: 'Insurance', companyName: 'Insurer', campaignType: 'Insurance' }, payoutLabel: '₹300 configured per eligible lead' },
    ],
  });
  assert.equal(email.subject, 'Live Campaigns Available | VED Affiliate');
  assert.match(email.textContent, /<Loan>/); assert.match(email.textContent, /2\.5% of verified actual loan disbursement/);
  assert.match(email.textContent, /Insurance/); assert.match(email.textContent, /₹300 configured per eligible lead/);
  assert.match(email.htmlContent, /&lt;Loan&gt;/); assert.doesNotMatch(email.htmlContent, /<Loan>/);
});

test('first-publication markers distinguish new direct-live, never-published drafts, and legacy reactivation', () => {
  assert.equal(announcementStateForCampaignCreate('LIVE', true), 'PENDING');
  assert.equal(announcementStateForCampaignCreate('LIVE', false), 'DISABLED');
  assert.equal(announcementStateForCampaignCreate('DRAFT', false), 'NEVER_PUBLISHED');
  assert.equal(announcementStateForFirstPublication('LIVE', 'NEVER_PUBLISHED', true), 'PENDING');
  assert.equal(announcementStateForFirstPublication('LIVE', 'NEVER_PUBLISHED', false), 'DISABLED');
  assert.equal(announcementStateForFirstPublication('LIVE', 'ENQUEUED', true), undefined, 'pause/resume does not retrigger');
  assert.equal(announcementStateForFirstPublication('LIVE', undefined, true), undefined, 'unmarked existing campaigns are never backfilled');
  assert.equal(announcementStateForFirstPublication(undefined, 'NEVER_PUBLISHED', true), undefined, 'ordinary campaign edits do not enqueue');
});

test('durable first-publication intent recovers a missing event after publication follow-up failure', async t => {
  const previous = { enabled: process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED, nodeEnv: process.env.NODE_ENV, ready: mongoose.connection.readyState };
  process.env.NODE_ENV = 'test'; process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = 'true'; mongoose.connection.readyState = 1;
  for (const model of [CampaignAnnouncementEvent, CampaignAnnouncementRecipient, CampaignEmailPreference, CampaignEmailDispatchLock]) t.mock.method(model, 'init', async () => model as any);
  const pending = { _id: 'campaign-durable', name: 'Durable', slug: 'durable', status: 'LIVE', firstPublicationAnnouncementState: 'PENDING' };
  t.mock.method(Campaign, 'find', (filter: any) => { assert.deepEqual(filter, { status: 'LIVE', firstPublicationAnnouncementState: 'PENDING' }); return query([pending]) as any; });
  t.mock.method(Partner, 'findOne', () => query({ _id: '507f1f77bcf86cd799439011' }) as any);
  let created: any = null; let marked: any = null;
  t.mock.method(CampaignAnnouncementEvent, 'findOne', () => query(null) as any);
  t.mock.method(CampaignAnnouncementEvent, 'create', async (input: any) => { created = input; return { _id: 'event-durable', ...input }; });
  t.mock.method(Campaign, 'updateOne', (filter: any, update: any) => { marked = { filter, update }; return { exec: async () => ({ modifiedCount: 1 }) } as any; });
  t.after(() => { mongoose.connection.readyState = previous.ready as any; if (previous.enabled === undefined) delete process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED; else process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = previous.enabled; if (previous.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous.nodeEnv; });
  await recoverFirstPublicationIntents();
  assert.equal(created.announcementKey, 'first-publication:campaign-durable');
  assert.equal(created.kind, 'FIRST_PUBLICATION');
  assert.equal(marked.filter.firstPublicationAnnouncementState, 'PENDING');
  assert.equal(marked.update.$set.firstPublicationAnnouncementState, 'ENQUEUED');
});

test('campaign dispatch limits fail closed, reserve transactional capacity, and parse integers strictly', t => {
  const names = ['VED_CAMPAIGN_EMAIL_DAILY_LIMIT', 'VED_BREVO_DAILY_EMAIL_QUOTA', 'VED_CAMPAIGN_EMAIL_TRANSACTIONAL_RESERVE', 'VED_CAMPAIGN_EMAIL_MIN_INTERVAL_MS'] as const;
  const prior = Object.fromEntries(names.map(name => [name, process.env[name]]));
  t.after(() => { for (const name of names) { const value = prior[name]; if (value === undefined) delete process.env[name]; else process.env[name] = value; } });
  process.env.VED_CAMPAIGN_EMAIL_DAILY_LIMIT = '0'; process.env.VED_BREVO_DAILY_EMAIL_QUOTA = '100'; process.env.VED_CAMPAIGN_EMAIL_TRANSACTIONAL_RESERVE = '20'; process.env.VED_CAMPAIGN_EMAIL_MIN_INTERVAL_MS = '1500';
  assert.equal(campaignEmailDispatchConfiguration().dailyLimit, 0, 'zero explicitly prevents campaign dispatch');
  process.env.VED_CAMPAIGN_EMAIL_DAILY_LIMIT = '90';
  assert.equal(campaignEmailDispatchConfiguration().dailyLimit, 80, 'transactional reserve is subtracted from verified provider capacity');
  process.env.VED_CAMPAIGN_EMAIL_DAILY_LIMIT = '90emails';
  assert.equal(campaignEmailDispatchConfiguration().valid, false, 'partial numeric strings are rejected');
  process.env.VED_CAMPAIGN_EMAIL_DAILY_LIMIT = '90'; process.env.VED_CAMPAIGN_EMAIL_TRANSACTIONAL_RESERVE = '101';
  assert.equal(campaignEmailDispatchConfiguration().dailyLimit, 0, 'reserve above quota fails closed');
});

test('a configured zero campaign email limit leaves delivery pending and never calls Brevo', async t => {
  const keys = ['NODE_ENV', 'VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED', 'VED_CAMPAIGN_EMAIL_DAILY_LIMIT', 'VED_BREVO_DAILY_EMAIL_QUOTA', 'VED_CAMPAIGN_EMAIL_TRANSACTIONAL_RESERVE', 'VED_CAMPAIGN_EMAIL_MIN_INTERVAL_MS', 'BREVO_API_KEY', 'EMAIL_FROM_ADDRESS', 'PUBLIC_APP_URL'] as const;
  const prior = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const previousReady = mongoose.connection.readyState;
  Object.assign(process.env, { NODE_ENV: 'test', VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED: 'true', VED_CAMPAIGN_EMAIL_DAILY_LIMIT: '0', VED_BREVO_DAILY_EMAIL_QUOTA: '100', VED_CAMPAIGN_EMAIL_TRANSACTIONAL_RESERVE: '20', VED_CAMPAIGN_EMAIL_MIN_INTERVAL_MS: '1500', BREVO_API_KEY: 'synthetic', EMAIL_FROM_ADDRESS: 'sender@example.test', PUBLIC_APP_URL: 'https://vedaffiliatepvtltd.com' });
  mongoose.connection.readyState = 1;
  for (const model of [CampaignAnnouncementEvent, CampaignAnnouncementRecipient, CampaignEmailPreference, CampaignEmailDispatchLock]) t.mock.method(model, 'init', async () => model as any);
  t.mock.method(Campaign, 'find', () => query([]) as any);
  t.mock.method(CampaignEmailDispatchLock, 'findOneAndUpdate', () => query({ _id: 'lock' }) as any);
  t.mock.method(CampaignEmailDispatchLock, 'findOne', () => query({ dispatchDay: new Date().toISOString().slice(0, 10), dispatchesToday: 0 }) as any);
  t.mock.method(CampaignEmailDispatchLock, 'updateOne', () => ({ exec: async () => ({ modifiedCount: 1 }) }) as any);
  t.mock.method(CampaignAnnouncementEvent, 'findOneAndUpdate', () => query({ _id: 'event-zero', state: 'SENDING' }) as any);
  t.mock.method(CampaignAnnouncementRecipient, 'updateMany', () => ({ exec: async () => ({ modifiedCount: 0 }) }) as any);
  t.mock.method(CampaignAnnouncementRecipient, 'findOneAndUpdate', () => query({ _id: 'recipient-zero', eventId: 'event-zero', partnerId: 'VED-PTR-1', attemptCount: 1 }) as any);
  const eventUpdates: any[] = [];
  t.mock.method(CampaignAnnouncementEvent, 'updateOne', (_filter: any, update: any) => { eventUpdates.push(update); return { exec: async () => ({ modifiedCount: 1 }) } as any; });
  t.mock.method(Partner, 'findOne', () => query({ partnerId: 'VED-PTR-1', email: 'partner@example.test', fullName: 'Synthetic Partner', payoutSettings: {} }) as any);
  t.mock.method(CampaignEmailPreference, 'findOne', () => query(null) as any);
  let providerCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => { providerCalls++; return new Response(null, { status: 201 }); });
  t.after(() => { mongoose.connection.readyState = previousReady as any; for (const key of keys) { const value = prior[key]; if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  assert.equal(await processCampaignAnnouncementOnce(), true);
  assert.equal(providerCalls, 0);
  assert.ok(eventUpdates.some(update => update.$set?.nextAttemptAt instanceof Date && update.$set?.leaseOwner === ''), 'queued work remains deferred without claiming a recipient');
});

test('unapproved staging and production do not auto-create campaign collections or indexes', async t => {
  const priorEnv = process.env.NODE_ENV; const priorReady = mongoose.connection.readyState;
  process.env.NODE_ENV = 'staging'; mongoose.connection.readyState = 1;
  let initCalls = 0;
  for (const model of [CampaignShortLink, CampaignAnnouncementEvent, CampaignAnnouncementRecipient, CampaignEmailPreference, CampaignEmailDispatchLock]) t.mock.method(model, 'init', async () => { initCalls++; return model as any; });
  t.after(() => { mongoose.connection.readyState = priorReady as any; if (priorEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = priorEnv; });
  assert.equal(databaseConnectionOptions('staging').autoCreate, false);
  assert.equal(databaseConnectionOptions('production').autoIndex, false);
  assert.equal(await campaignShortLinkStorageReady(true), false);
  assert.equal(await campaignEmailStorageReady(true), false);
  assert.equal(initCalls, 0);
});

test('one database dispatch lease serializes notification workers across concurrent processes', async t => {
  const prior = { enabled: process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED, nodeEnv: process.env.NODE_ENV, ready: mongoose.connection.readyState };
  process.env.NODE_ENV = 'test'; process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = 'true'; mongoose.connection.readyState = 1;
  for (const model of [CampaignAnnouncementEvent, CampaignAnnouncementRecipient, CampaignEmailPreference, CampaignEmailDispatchLock]) {
    t.mock.method(model, 'init', async () => model as any);
  }
  let owner = '';
  t.mock.method(CampaignEmailDispatchLock, 'findOneAndUpdate', (_filter: any, update: any) => ({
    select() { return this; }, lean() { return this; }, exec: async () => {
      if (owner) return null;
      owner = update.$set.owner;
      return { _id: 'dispatch-lock' };
    },
  }) as any);
  t.mock.method(CampaignEmailDispatchLock, 'updateOne', (filter: any) => {
    if (owner === filter.owner) owner = '';
    return { exec: async () => ({ modifiedCount: 1 }) } as any;
  });
  let unlockEventQuery!: () => void;
  let eventQueryEntered!: () => void;
  const entered = new Promise<void>(resolve => { eventQueryEntered = resolve; });
  const hold = new Promise<void>(resolve => { unlockEventQuery = resolve; });
  let eventQueryCount = 0;
  t.mock.method(Campaign, 'find', () => query([]) as any);
  t.mock.method(CampaignAnnouncementEvent, 'findOneAndUpdate', () => ({
    sort() { return this; }, lean() { return this; }, exec: async () => { eventQueryCount++; eventQueryEntered(); await hold; return null; },
  }) as any);
  t.after(() => {
    mongoose.connection.readyState = prior.ready as any;
    if (prior.enabled === undefined) delete process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED; else process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = prior.enabled;
    if (prior.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prior.nodeEnv;
  });

  const firstWorker = processCampaignAnnouncementOnce();
  await entered;
  const competingWorker = await processCampaignAnnouncementOnce();
  assert.equal(competingWorker, false);
  assert.equal(eventQueryCount, 1);
  unlockEventQuery();
  assert.equal(await firstWorker, false);
  assert.equal(owner, '');
});

test('unsubscribe continues to work after campaign announcement generation is disabled', async t => {
  const prior = { enabled: process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED, nodeEnv: process.env.NODE_ENV, ready: mongoose.connection.readyState };
  process.env.NODE_ENV = 'test'; process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = 'false'; mongoose.connection.readyState = 1;
  for (const model of [CampaignAnnouncementEvent, CampaignAnnouncementRecipient, CampaignEmailPreference, CampaignEmailDispatchLock]) {
    t.mock.method(model, 'init', async () => model as any);
  }
  let preferenceUpdate: any = null;
  t.mock.method(CampaignAnnouncementRecipient, 'findOne', () => query({ partnerId: 'VED-PTR-1' }) as any);
  t.mock.method(CampaignEmailPreference, 'updateOne', (filter: any, update: any, options: any) => {
    preferenceUpdate = { filter, update, options };
    return { exec: async () => ({ upsertedCount: 1 }) } as any;
  });
  t.after(() => {
    mongoose.connection.readyState = prior.ready as any;
    if (prior.enabled === undefined) delete process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED; else process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = prior.enabled;
    if (prior.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prior.nodeEnv;
  });
  const token = 'Ab'.repeat(21) + 'A';
  const { applyCampaignEmailUnsubscribe } = await import('../server/services/campaignEmailNotifications.ts');
  assert.equal(await applyCampaignEmailUnsubscribe(token), true);
  assert.equal(preferenceUpdate.filter.partnerId, 'VED-PTR-1');
  assert.equal(preferenceUpdate.update.$set.source, 'UNSUBSCRIBE_LINK');
  assert.equal(preferenceUpdate.options.upsert, true);
});

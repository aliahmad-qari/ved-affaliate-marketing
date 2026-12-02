import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { Campaign } from '../server/models/Campaign.ts';
import { CampaignAnnouncementEvent } from '../server/models/CampaignAnnouncementEvent.ts';
import { CampaignAnnouncementRecipient } from '../server/models/CampaignAnnouncementRecipient.ts';
import { CampaignEmailDispatchLock } from '../server/models/CampaignEmailDispatchLock.ts';
import { CampaignEmailPreference } from '../server/models/CampaignEmailPreference.ts';
import { Partner } from '../server/models/Partner.ts';
import { countEligibleCampaignRecipients, processCampaignAnnouncementOnce } from '../server/services/campaignEmailNotifications.ts';

function query<T>(value: T) {
  return { select() { return this; }, sort() { return this; }, limit() { return this; }, lean() { return this; }, exec: async () => value };
}

function installIsolatedEmailStorageMocks(t: any) {
  for (const model of [CampaignAnnouncementEvent, CampaignAnnouncementRecipient, CampaignEmailPreference, CampaignEmailDispatchLock]) {
    t.mock.method(model, 'init', async () => model as any);
  }
}

function projectPartnerRows(rows: any[]) {
  let selectedFields: string[] = [];
  const builder = {
    select(projection: string) { selectedFields = projection.split(/\s+/); return this; },
    sort() { return this; },
    limit() { return this; },
    lean() { return this; },
    exec: async () => rows.map(row => Object.fromEntries(selectedFields.filter(field => field in row).map(field => [field, row[field]]))),
  };
  return builder;
}

const partners = [
  { _id: '100000000000000000000001', partnerId: 'ACTIVE-1', email: 'active1@example.test', fullName: 'Active One', payoutSettings: {}, accountStatus: 'ACTIVE' },
  { _id: '100000000000000000000002', partnerId: 'ACTIVE-2', email: 'active2@example.test', fullName: 'Active Two', payoutSettings: {}, accountStatus: 'ACTIVE' },
  { _id: '100000000000000000000003', partnerId: 'OPTED-OUT', email: 'optedout@example.test', fullName: 'Opted Out', payoutSettings: {}, accountStatus: 'ACTIVE' },
  { _id: '100000000000000000000004', partnerId: 'INVALID-EMAIL', email: 'not-an-email', fullName: 'Invalid Email', payoutSettings: {}, accountStatus: 'ACTIVE' },
  { _id: '100000000000000000000005', partnerId: 'INACTIVE', email: 'inactive@example.test', fullName: 'Inactive', payoutSettings: {}, accountStatus: 'INACTIVE' },
  { _id: '100000000000000000000006', partnerId: 'SUSPENDED', email: 'suspended@example.test', fullName: 'Suspended', payoutSettings: {}, accountStatus: 'SUSPENDED' },
  { _id: '100000000000000000000007', partnerId: 'PENDING', email: 'pending@example.test', fullName: 'Pending', payoutSettings: {}, accountStatus: 'PENDING' },
];

test('eligible recipient count includes active valid-email partners and excludes opt-outs, invalid emails and non-active accounts', async t => {
  const prior = { nodeEnv: process.env.NODE_ENV, ready: mongoose.connection.readyState };
  process.env.NODE_ENV = 'test';
  mongoose.connection.readyState = 1;
  installIsolatedEmailStorageMocks(t);
  t.mock.method(Partner, 'findOne', () => query({ _id: 'ffffffffffffffffffffffff' }) as any);
  let receivedFilter: any;
  let projection = '';
  t.mock.method(Partner, 'find', (filter: any) => {
    receivedFilter = filter;
    // The service pages until it receives an empty page. Return the fixture only
    // for the first page, then emulate the exhausted cursor.
    const page = filter._id?.$gt
      ? []
      : partners.filter(partner => filter.accountStatus === partner.accountStatus);
    const builder = projectPartnerRows(page);
    const select = builder.select;
    builder.select = function (fields: string) { projection = fields; return select.call(this, fields); } as any;
    return builder as any;
  });
  t.mock.method(CampaignEmailPreference, 'find', (filter: any) => {
    assert.ok(filter.partnerId.$in.includes('OPTED-OUT'));
    return query([{ partnerId: 'OPTED-OUT' }]) as any;
  });
  t.after(() => { mongoose.connection.readyState = prior.ready as any; if (prior.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prior.nodeEnv; });

  assert.equal(await countEligibleCampaignRecipients(), 2);
  assert.equal(receivedFilter.accountStatus, 'ACTIVE');
  assert.ok(projection.split(/\s+/).includes('accountStatus'));
});

test('announcement materialization keeps active recipients pending, marks opted-out accounts skipped, and excludes invalid or non-active partners', async t => {
  const prior = { nodeEnv: process.env.NODE_ENV, enabled: process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED, ready: mongoose.connection.readyState };
  process.env.NODE_ENV = 'test';
  process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = 'true';
  mongoose.connection.readyState = 1;
  installIsolatedEmailStorageMocks(t);

  t.mock.method(Campaign, 'find', () => query([]) as any);
  t.mock.method(CampaignEmailDispatchLock, 'findOneAndUpdate', () => query({ _id: 'lock-1' }) as any);
  t.mock.method(CampaignEmailDispatchLock, 'updateOne', () => ({ exec: async () => ({ modifiedCount: 1 }) }) as any);
  t.mock.method(CampaignAnnouncementEvent, 'findOneAndUpdate', () => query({
    _id: 'event-1', state: 'PREPARING', recipientCursor: '', recipientCutoffId: 'ffffffffffffffffffffffff',
  }) as any);
  let partnerFilter: any;
  let projection = '';
  t.mock.method(Partner, 'find', (filter: any) => {
    partnerFilter = filter;
    const builder = projectPartnerRows(partners.filter(partner => filter.accountStatus === partner.accountStatus));
    const select = builder.select;
    builder.select = function (fields: string) { projection = fields; return select.call(this, fields); } as any;
    return builder as any;
  });
  t.mock.method(CampaignEmailPreference, 'find', () => query([{ partnerId: 'OPTED-OUT' }]) as any);
  let operations: any[] = [];
  t.mock.method(CampaignAnnouncementRecipient, 'bulkWrite', async (ops: any[]) => { operations = ops; return { upsertedCount: ops.length }; });
  t.mock.method(CampaignAnnouncementEvent, 'updateOne', () => ({ exec: async () => ({ modifiedCount: 1 }) }) as any);
  t.after(() => {
    mongoose.connection.readyState = prior.ready as any;
    if (prior.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prior.nodeEnv;
    if (prior.enabled === undefined) delete process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED; else process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = prior.enabled;
  });

  assert.equal(await processCampaignAnnouncementOnce(), true);
  assert.equal(partnerFilter.accountStatus, 'ACTIVE');
  assert.ok(projection.split(/\s+/).includes('accountStatus'));
  const materialized = new Map(operations.map(operation => [operation.updateOne.filter.partnerId, operation.updateOne.update.$setOnInsert]));
  assert.equal(materialized.size, 4, 'only active accounts are materialized');
  assert.equal(materialized.get('ACTIVE-1')?.state, 'PENDING');
  assert.equal(materialized.get('ACTIVE-2')?.state, 'PENDING');
  assert.equal(materialized.get('OPTED-OUT')?.state, 'SKIPPED');
  assert.equal(materialized.get('OPTED-OUT')?.reason, 'OPTED_OUT');
  assert.equal(materialized.get('INVALID-EMAIL')?.state, 'SKIPPED');
  assert.equal(materialized.has('INACTIVE'), false);
  assert.equal(materialized.has('SUSPENDED'), false);
  assert.equal(materialized.has('PENDING'), false);
});

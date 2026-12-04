import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { CampaignAnnouncementEvent } from '../server/models/CampaignAnnouncementEvent.ts';
import { CampaignEmailDispatchLock } from '../server/models/CampaignEmailDispatchLock.ts';
import { CampaignEmailPreference } from '../server/models/CampaignEmailPreference.ts';
import { CampaignAnnouncementRecipient } from '../server/models/CampaignAnnouncementRecipient.ts';
import { Partner } from '../server/models/Partner.ts';
import {
  campaignEmailDispatchConfiguration, campaignEmailStorageReady,
  enqueueInitialCombinedAnnouncement, manualAnnouncementBusinessDay, manualCombinedAnnouncementUsage,
} from '../server/services/campaignEmailNotifications.ts';

function query<T>(value: T) {
  return { select() { return this; }, sort() { return this; }, lean() { return this; }, exec: async () => value };
}

function installStore(t: any, seed: any[] = []) {
  const priorNodeEnv = process.env.NODE_ENV;
  const priorEnabled = process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED;
  const priorReadyState = mongoose.connection.readyState;
  process.env.NODE_ENV = 'test';
  process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = 'true';
  mongoose.connection.readyState = 1;
  const events = new Map(seed.map(event => [event.announcementKey, event]));
  let currentTime = new Date('2026-12-04T04:30:00.000Z');
  let lockOwner = '';
  let eventSequence = 0;

  for (const model of [CampaignAnnouncementEvent, CampaignAnnouncementRecipient, CampaignEmailPreference, CampaignEmailDispatchLock]) {
    t.mock.method(model, 'init', async () => model as any);
  }
  t.mock.method(CampaignEmailDispatchLock, 'findOneAndUpdate', (_filter: any, update: any) => {
    if (lockOwner) return query(null) as any;
    lockOwner = update.$set.owner;
    return query({ _id: 'manual-limit-lock' }) as any;
  });
  t.mock.method(CampaignEmailDispatchLock, 'updateOne', (filter: any) => {
    if (lockOwner === filter.owner) lockOwner = '';
    return query({ modifiedCount: 1 }) as any;
  });
  t.mock.method(CampaignAnnouncementEvent, 'findOne', (filter: any) => query(events.get(filter.announcementKey) || null) as any);
  t.mock.method(CampaignAnnouncementEvent, 'countDocuments', (filter: any) => query([...events.values()].filter(event =>
    event.kind === filter.kind && event.source === filter.source
    && event.createdAt >= filter.createdAt.$gte && event.createdAt < filter.createdAt.$lt).length) as any);
  t.mock.method(CampaignAnnouncementEvent, 'create', async (input: any) => {
    if (events.has(input.announcementKey)) throw Object.assign(new Error('duplicate key'), { code: 11000 });
    const event = { _id: `synthetic-event-${++eventSequence}`, ...input, createdAt: new Date(currentTime) };
    events.set(event.announcementKey, event);
    return event;
  });
  t.mock.method(Partner, 'findOne', () => query({ _id: '507f1f77bcf86cd799439011' }) as any);
  t.after(() => {
    mongoose.connection.readyState = priorReadyState as any;
    if (priorNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = priorNodeEnv;
    if (priorEnabled === undefined) delete process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED; else process.env.VED_CAMPAIGN_EMAIL_NOTIFICATIONS_ENABLED = priorEnabled;
  });

  return {
    events,
    setNow(value: string) { currentTime = new Date(value); },
    announce(key: string, now = currentTime) {
      return enqueueInitialCombinedAnnouncement([{ _id: 'live-campaign', name: 'Synthetic Live Campaign', status: 'LIVE' }], 'admin-test', undefined, key, now);
    },
  };
}

test('manual combined announcements allow two confirmations per Asia/Kolkata day, reject a third, and reset after midnight', async t => {
  const store = installStore(t);
  const first = await store.announce('1'.repeat(48));
  const retryFirst = await store.announce('1'.repeat(48));
  const second = await store.announce('2'.repeat(48));
  const third = await store.announce('3'.repeat(48));

  assert.equal(first.created, true);
  assert.equal(retryFirst.created, false);
  assert.equal(retryFirst.reason, 'ALREADY_EXISTS');
  assert.equal(second.created, true);
  assert.equal(second.usage?.used, 2);
  assert.equal(third.queued, false);
  assert.equal(third.reason, 'DAILY_LIMIT_REACHED');
  assert.equal(store.events.size, 2);
  assert.equal((await manualCombinedAnnouncementUsage(new Date('2026-12-04T18:29:59.000Z'))).used, 2);

  store.setNow('2026-12-04T18:30:00.000Z'); // 00:00 Asia/Kolkata on the next day
  const nextDay = await store.announce('4'.repeat(48), new Date('2026-12-04T18:30:00.000Z'));
  assert.equal(nextDay.created, true);
  assert.equal(nextDay.usage?.day, '2026-12-05');
  assert.equal(nextDay.usage?.used, 1);
});

test('existing announcements today count toward the limit while older history remains preserved and outside today usage', async t => {
  const legacyToday = {
    _id: 'legacy-today', announcementKey: 'initial-live-campaigns:v1', kind: 'INITIAL_COMBINED',
    idempotencyKey: 'initial-live-campaigns:v1', source: 'ADMIN_CONFIRMED', createdAt: new Date('2026-12-04T02:00:00.000Z'),
  };
  const priorDay = {
    _id: 'legacy-yesterday', announcementKey: 'historical-combined', kind: 'INITIAL_COMBINED',
    idempotencyKey: 'historical-combined', source: 'ADMIN_CONFIRMED', createdAt: new Date('2026-12-03T05:00:00.000Z'),
  };
  const store = installStore(t, [legacyToday, priorDay]);
  const usage = await manualCombinedAnnouncementUsage(new Date('2026-12-04T04:30:00.000Z'));
  assert.equal(usage.used, 1);
  assert.equal(usage.day, '2026-12-04');
  const second = await store.announce('5'.repeat(48));
  assert.equal(second.created, true);
  assert.equal(second.usage?.used, 2);
  assert.equal(store.events.has('initial-live-campaigns:v1'), true);
  assert.equal(store.events.has('historical-combined'), true);
});

test('concurrent confirmation retries share one idempotency key and cannot consume extra daily slots', async t => {
  const store = installStore(t);
  const sameRequest = await Promise.all(Array.from({ length: 8 }, () => store.announce('6'.repeat(48))));
  assert.ok(sameRequest.filter(result => result.created).length <= 1);
  assert.ok(sameRequest.every(result => result.queued || result.reason === 'BUSY'));

  const retry = await store.announce('6'.repeat(48));
  assert.equal(retry.reason, 'ALREADY_EXISTS');
  const secondDistinctRequest = await store.announce('7'.repeat(48));
  assert.equal(secondDistinctRequest.created, true);
  assert.equal((await store.announce('8'.repeat(48))).reason, 'DAILY_LIMIT_REACHED');
  assert.equal([...store.events.values()].filter(event => event.kind === 'INITIAL_COMBINED' && event.createdAt >= new Date('2026-12-04T00:00:00.000Z')).length, 2);
});

test('Asia/Kolkata midnight is the daily reset boundary and the existing shared email quota remains unchanged', async t => {
  assert.equal(manualAnnouncementBusinessDay(new Date('2026-12-04T18:29:59.000Z')).dayKey, '2026-12-04');
  assert.equal(manualAnnouncementBusinessDay(new Date('2026-12-04T18:30:00.000Z')).dayKey, '2026-12-05');
  const keys = ['VED_CAMPAIGN_EMAIL_DAILY_LIMIT', 'VED_BREVO_DAILY_EMAIL_QUOTA', 'VED_CAMPAIGN_EMAIL_TRANSACTIONAL_RESERVE'] as const;
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  Object.assign(process.env, { VED_CAMPAIGN_EMAIL_DAILY_LIMIT: '200', VED_BREVO_DAILY_EMAIL_QUOTA: '300', VED_CAMPAIGN_EMAIL_TRANSACTIONAL_RESERVE: '100' });
  t.after(() => { for (const key of keys) { const value = previous[key]; if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  assert.equal(campaignEmailDispatchConfiguration().dailyLimit, 200);
});

test('storage readiness still uses prepared schemas and requires no auto-created database objects in this test path', async t => {
  const store = installStore(t);
  assert.equal(await campaignEmailStorageReady(), true);
  assert.equal(store.events.size, 0);
});

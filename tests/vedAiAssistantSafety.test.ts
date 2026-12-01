import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAssistantAction, validateAssistantTrackingLink, validateAssistantTrackingLinks } from '../src/components/aiAssistant/assistantSafety.ts';

test('chat navigation buttons accept only fixed internal destinations', () => {
  assert.deepEqual(validateAssistantAction({ label: 'Open campaigns', path: '/campaigns' }), { label: 'Open campaigns', path: '/campaigns' });
  assert.equal(validateAssistantAction({ label: 'Open admin', path: '/admin' }), null);
  assert.equal(validateAssistantAction({ label: 'External', path: 'https://attacker.example' }), null);
  assert.equal(validateAssistantAction({ label: 'x'.repeat(61), path: '/login' }), null);
});

test('tracking-link copy cards reject malformed, external and non-campaign URLs', () => {
  const valid = { label: 'Synthetic campaign', url: 'https://vedaffiliatepvtltd.com/campaigns/test-campaign?ref=REF-A&pid=VED-PTR-A' };
  assert.deepEqual(validateAssistantTrackingLink(valid, 'https://vedaffiliatepvtltd.com'), valid);
  assert.equal(validateAssistantTrackingLink({ ...valid, url: 'https://attacker.example/campaigns/test?ref=A&pid=B' }, 'https://vedaffiliatepvtltd.com'), null);
  assert.equal(validateAssistantTrackingLink({ ...valid, url: 'javascript:alert(1)' }, 'https://vedaffiliatepvtltd.com'), null);
  assert.equal(validateAssistantTrackingLink({ ...valid, url: 'https://vedaffiliatepvtltd.com/login?ref=A&pid=B' }, 'https://vedaffiliatepvtltd.com'), null);
  assert.equal(validateAssistantTrackingLink({ ...valid, url: 'https://vedaffiliatepvtltd.com/campaigns/test?ref=A' }, 'https://vedaffiliatepvtltd.com'), null);
  assert.ok(validateAssistantTrackingLink({ ...valid, url: 'https://vedaffiliatepvtltd.com/campaigns/test?ref=A&pid=B' }, 'https://another.example'));
  assert.equal(validateAssistantTrackingLink({ ...valid, url: 'http://localhost:3000/campaigns/test?ref=A&pid=B' }, 'http://localhost:3000', false), null);
  assert.ok(validateAssistantTrackingLink({ ...valid, url: 'http://localhost:3000/campaigns/test?ref=A&pid=B' }, 'http://localhost:3000', true));
});

test('AI Assistant accepts a branded short campaign URL for its copy-link card', () => {
  const short = { label: 'Synthetic Campaign', url: 'https://vedaffiliatepvtltd.com/c/AbCdEf0123456789' };
  const links = validateAssistantTrackingLinks([short], 'https://vedaffiliatepvtltd.com');
  assert.deepEqual(links, [short]);
  assert.equal(links[0].url, short.url, 'copy-card value preserves the exact server-issued short URL');
  assert.equal(validateAssistantTrackingLinks([{ ...short, url: 'https://vedaffiliatepvtltd.com/c/AbCdEf0123456789?pid=forged' }], 'https://vedaffiliatepvtltd.com').length, 0);
});

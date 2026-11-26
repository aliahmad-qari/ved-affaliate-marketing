import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('VED Assistant launcher is accessible and chatbot styling is isolated and responsive', async () => {
  const vite = await createServer({ configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom' });
  try {
    const { VedAiAssistant } = await vite.ssrLoadModule('/src/components/aiAssistant/VedAiAssistant.tsx');
    const html = renderToStaticMarkup(React.createElement(VedAiAssistant, {
      authenticatedPartner: false, partnerKey: 'public', onNavigate() {}, onSessionExpired() {},
    }));
    assert.match(html, /Open VED AI Assistant/);
    assert.match(html, /aria-expanded="false"/);
    assert.match(html, /MessageCircle|VED AI Assistant/);
  } finally { await vite.close(); }

  const css = readFileSync(new URL('../src/components/aiAssistant/ved-ai-assistant.css', import.meta.url), 'utf8');
  const component = readFileSync(new URL('../src/components/aiAssistant/VedAiAssistant.tsx', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const api = readFileSync(new URL('../src/services/aiAssistantApi.ts', import.meta.url), 'utf8');
  assert.match(css, /@media \(max-width: 640px\)/);
  assert.match(css, /100dvh/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.doesNotMatch(css, /(^|\})\s*(?:html|body|button|textarea|:root)\s*\{/m, 'styles do not target global elements');
  assert.match(component, /aria-label="Clear conversation"/);
  assert.match(component, /aria-label=\{minimized \? 'Expand chat' : 'Minimize chat'\}/);
  assert.match(component, /aria-label="Close chat"/);
  assert.match(component, /Copy link/);
  assert.match(component, /Try again/);
  assert.match(component, /component memory/);
  assert.doesNotMatch(component, /localStorage|sessionStorage/);
  assert.match(api, /JSON\.stringify\(\{ message \}\)/);
  assert.doesNotMatch(api, /history|partnerId/);
  assert.match(app, /VITE_VED_AI_ASSISTANT_ENABLED === 'true'/);
  assert.match(app, /!isAdminRoute/);
  assert.match(app, /'login', 'register', 'forgot-password', 'reset-password'/);
});

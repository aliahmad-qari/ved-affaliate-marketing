import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const widget = readFileSync(resolve(root, 'src/components/accessibility/AccessibilityWidget.tsx'), 'utf8');
const hook = readFileSync(resolve(root, 'src/components/accessibility/useAccessibility.ts'), 'utf8');
const app = readFileSync(resolve(root, 'src/App.tsx'), 'utf8');

test('accessibility widget exposes the approved feature inventory', () => {
  for (const label of [
    'Seizure Safe', 'Low Vision', 'ADHD Friendly', 'Reading & Cognitive',
    'Keyboard Navigation', 'Screen Reader Support', 'Older Adults',
    'Content scaling', 'Font size', 'Line height', 'Letter spacing',
    'Readable Font', 'Highlight Titles', 'Highlight Links', 'Text Magnifier',
    'Dark Contrast', 'Light Contrast', 'High Contrast', 'High Saturation',
    'Low Saturation', 'Monochrome', 'Custom text colour', 'Custom title colour',
    'Custom background colour', 'Useful links', 'Read Aloud', 'Read Mode',
    'Reading Guide', 'Reading Mask', 'Stop Animations', 'Mute Sounds',
    'Hide Images', 'Highlight Hover', 'Highlight Focus', 'Big Black Cursor',
    'Big White Cursor', 'Reset all settings', 'Accessibility statement', 'Hide menu',
  ]) {
    assert.ok(widget.includes(label), `missing accessibility control: ${label}`);
  }
});

test('accessibility preferences are browser-local and malformed storage recovers safely', () => {
  assert.match(hook, /ved-accessibility-settings/);
  assert.match(hook, /JSON\.parse\(raw\)/);
  assert.match(hook, /return DEFAULT_ACCESSIBILITY_SETTINGS/);
  assert.match(hook, /window\.localStorage\.setItem/);
});

test('admin routes exclude the public theme, widget and AI assistant', () => {
  assert.match(app, /isAdminRoute/);
  assert.match(app, /!isAdminRoute && <AccessibilityWidget/);
  assert.match(app, /!authLoading && !isAdminRoute/);
  assert.match(app, /ved-admin-app/);
});

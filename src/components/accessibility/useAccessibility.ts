import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AccessibilityProfile,
  AccessibilitySettings,
  DEFAULT_ACCESSIBILITY_SETTINGS,
} from './accessibilityTypes.ts';

const STORAGE_KEY = 'ved-accessibility-settings';
const HIDDEN_KEY = 'ved-accessibility-menu-hidden';

function readStoredSettings(): AccessibilitySettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_ACCESSIBILITY_SETTINGS;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return DEFAULT_ACCESSIBILITY_SETTINGS;
    return { ...DEFAULT_ACCESSIBILITY_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_ACCESSIBILITY_SETTINGS;
  }
}

function readHiddenState() {
  try {
    return window.sessionStorage.getItem(HIDDEN_KEY) === 'true';
  } catch {
    return false;
  }
}

const profileBundles: Record<AccessibilityProfile, Partial<AccessibilitySettings>> = {
  seizure: { stopAnimations: true, saturation: 'low' },
  lowVision: { scale: 1.1, fontSize: 115, readableFont: true, highlightFocus: true, contrast: 'high' },
  adhd: { stopAnimations: true, readingMask: true },
  cognitive: { readableFont: true, stopAnimations: true, highlightTitles: true, highlightLinks: true },
  keyboard: { highlightFocus: true, usefulLinks: true },
  screenReader: { readAloud: true, highlightFocus: true },
  olderAdults: { fontSize: 115, lineHeight: 1.75, contrast: 'high', stopAnimations: true },
};

export function useAccessibility() {
  const [settings, setSettings] = useState<AccessibilitySettings>(readStoredSettings);
  const [menuHidden, setMenuHidden] = useState(readHiddenState);

  const updateSettings = useCallback((patch: Partial<AccessibilitySettings>) => {
    setSettings(previous => ({ ...previous, ...patch }));
  }, []);

  const reset = useCallback(() => {
    setSettings({ ...DEFAULT_ACCESSIBILITY_SETTINGS });
  }, []);

  const applyProfile = useCallback((profile: AccessibilityProfile) => {
    setSettings(previous => ({ ...previous, ...profileBundles[profile] }));
  }, []);

  const hideMenu = useCallback(() => {
    setMenuHidden(true);
    try {
      window.sessionStorage.setItem(HIDDEN_KEY, 'true');
    } catch {
      // Browser storage can be disabled; the in-memory state still works.
    }
  }, []);

  const showMenu = useCallback(() => {
    setMenuHidden(false);
    try {
      window.sessionStorage.removeItem(HIDDEN_KEY);
    } catch {
      // Browser storage can be disabled; the in-memory state still works.
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Accessibility remains active for the current page when storage is unavailable.
    }

    const root = document.documentElement;
    const classes = [
      'ved-a11y-scale', 'ved-a11y-font', 'ved-a11y-line', 'ved-a11y-space',
      'ved-a11y-readable', 'ved-a11y-titles', 'ved-a11y-links', 'ved-a11y-magnifier',
      'ved-a11y-dark', 'ved-a11y-light', 'ved-a11y-high', 'ved-a11y-sat-high',
      'ved-a11y-sat-low', 'ved-a11y-mono', 'ved-a11y-still', 'ved-a11y-mute',
      'ved-a11y-noimg', 'ved-a11y-hover', 'ved-a11y-focus', 'ved-a11y-cursor-black',
      'ved-a11y-cursor-white', 'ved-a11y-useful-links', 'ved-a11y-read', 'ved-a11y-reading-mode',
      'ved-a11y-guide', 'ved-a11y-mask', 'ved-a11y-align-left', 'ved-a11y-align-center',
      'ved-a11y-align-right', 'ved-a11y-text', 'ved-a11y-title', 'ved-a11y-background',
    ];
    root.classList.remove(...classes);

    if (settings.scale !== 1) root.classList.add('ved-a11y-scale');
    if (settings.fontSize !== 100) root.classList.add('ved-a11y-font');
    if (settings.lineHeight !== 1.5) root.classList.add('ved-a11y-line');
    if (settings.letterSpacing !== 0) root.classList.add('ved-a11y-space');
    if (settings.readableFont) root.classList.add('ved-a11y-readable');
    if (settings.highlightTitles) root.classList.add('ved-a11y-titles');
    if (settings.highlightLinks) root.classList.add('ved-a11y-links');
    if (settings.magnifier) root.classList.add('ved-a11y-magnifier');
    if (settings.contrast !== 'none') root.classList.add(`ved-a11y-${settings.contrast}`);
    if (settings.saturation !== 'none') root.classList.add(`ved-a11y-sat-${settings.saturation}`);
    if (settings.stopAnimations) root.classList.add('ved-a11y-still');
    if (settings.muteSounds) root.classList.add('ved-a11y-mute');
    if (settings.hideImages) root.classList.add('ved-a11y-noimg');
    if (settings.highlightHover) root.classList.add('ved-a11y-hover');
    if (settings.highlightFocus) root.classList.add('ved-a11y-focus');
    if (settings.cursor !== 'default') root.classList.add(`ved-a11y-cursor-${settings.cursor}`);
    if (settings.usefulLinks) root.classList.add('ved-a11y-useful-links');
    if (settings.readMode) root.classList.add('ved-a11y-read');
    if (settings.readingGuide) root.classList.add('ved-a11y-guide');
    if (settings.readingMask) root.classList.add('ved-a11y-mask');
    if (settings.align !== 'default') root.classList.add(`ved-a11y-align-${settings.align}`);
    if (settings.textColor) root.classList.add('ved-a11y-text');
    if (settings.titleColor) root.classList.add('ved-a11y-title');
    if (settings.backgroundColor) root.classList.add('ved-a11y-background');

    root.style.setProperty('--ved-a11y-scale', String(settings.scale));
    root.style.setProperty('--ved-a11y-font', `${settings.fontSize}%`);
    root.style.setProperty('--ved-a11y-line-height', String(settings.lineHeight));
    root.style.setProperty('--ved-a11y-letter-spacing', `${settings.letterSpacing}px`);
    root.style.setProperty('--ved-a11y-text', settings.textColor);
    root.style.setProperty('--ved-a11y-title', settings.titleColor);
    root.style.setProperty('--ved-a11y-background', settings.backgroundColor);

    return () => {
      root.classList.remove(...classes);
    };
  }, [settings]);

  useEffect(() => {
    const media = document.querySelectorAll<HTMLMediaElement>('.ved-public-content audio, .ved-public-content video');
    media.forEach(element => {
      if (settings.muteSounds) element.muted = true;
    });
  }, [settings.muteSounds]);

  useEffect(() => {
    if (!settings.readAloud) window.speechSynthesis?.cancel();
  }, [settings.readAloud]);

  useEffect(() => () => {
    document.documentElement.classList.remove(
      'ved-a11y-guide',
      'ved-a11y-mask',
      'ved-a11y-read',
      'ved-a11y-reading-mode',
    );
    window.speechSynthesis?.cancel();
  }, []);

  const activeCount = useMemo(() => Object.entries(settings).filter(([key, value]) => {
    const defaultValue = DEFAULT_ACCESSIBILITY_SETTINGS[key as keyof AccessibilitySettings];
    return value !== defaultValue;
  }).length, [settings]);

  return {
    settings,
    updateSettings,
    reset,
    applyProfile,
    menuHidden,
    hideMenu,
    showMenu,
    activeCount,
  };
}

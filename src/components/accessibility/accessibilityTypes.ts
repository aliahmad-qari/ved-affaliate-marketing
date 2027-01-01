export type ContrastMode = 'none' | 'dark' | 'light' | 'high';
export type SaturationMode = 'none' | 'high' | 'low' | 'mono';
export type TextAlign = 'default' | 'left' | 'center' | 'right';
export type CursorMode = 'default' | 'black' | 'white';

export type AccessibilitySettings = {
  scale: number;
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  readableFont: boolean;
  highlightTitles: boolean;
  highlightLinks: boolean;
  magnifier: boolean;
  align: TextAlign;
  contrast: ContrastMode;
  saturation: SaturationMode;
  textColor: string;
  titleColor: string;
  backgroundColor: string;
  stopAnimations: boolean;
  muteSounds: boolean;
  hideImages: boolean;
  highlightHover: boolean;
  highlightFocus: boolean;
  cursor: CursorMode;
  usefulLinks: boolean;
  readAloud: boolean;
  readMode: boolean;
  readingGuide: boolean;
  readingMask: boolean;
};

export type AccessibilityProfile =
  | 'seizure'
  | 'lowVision'
  | 'adhd'
  | 'cognitive'
  | 'keyboard'
  | 'screenReader'
  | 'olderAdults';

export const DEFAULT_ACCESSIBILITY_SETTINGS: AccessibilitySettings = {
  scale: 1,
  fontSize: 100,
  lineHeight: 1.5,
  letterSpacing: 0,
  readableFont: false,
  highlightTitles: false,
  highlightLinks: false,
  magnifier: false,
  align: 'default',
  contrast: 'none',
  saturation: 'none',
  textColor: '',
  titleColor: '',
  backgroundColor: '',
  stopAnimations: false,
  muteSounds: false,
  hideImages: false,
  highlightHover: false,
  highlightFocus: false,
  cursor: 'default',
  usefulLinks: false,
  readAloud: false,
  readMode: false,
  readingGuide: false,
  readingMask: false,
};

import React, { useEffect, useRef, useState } from 'react';
import {
  Accessibility, AlignCenter, AlignLeft, AlignRight, BookOpen, Eye, Focus,
  ImageOff, Link2, MessageCircle, Minus, MousePointer2, Plus, RotateCcw,
  Settings2, ShieldCheck, Type, Volume2, X,
} from 'lucide-react';
import { AccessibilityProfile } from './accessibilityTypes.ts';
import { useAccessibility } from './useAccessibility.ts';
import './accessibility.css';

type Props = {
  canStartChat: boolean;
  onStartChat: () => void;
};

const profiles: Array<{ id: AccessibilityProfile; label: string; description: string }> = [
  { id: 'seizure', label: 'Seizure Safe', description: 'Reduces motion and strong colour changes.' },
  { id: 'lowVision', label: 'Low Vision', description: 'Larger text, readable font and stronger contrast.' },
  { id: 'adhd', label: 'ADHD Friendly', description: 'Stops motion and adds a reading mask.' },
  { id: 'cognitive', label: 'Reading & Cognitive', description: 'Highlights titles and links with calmer typography.' },
  { id: 'keyboard', label: 'Keyboard Navigation', description: 'Strengthens focus and link discovery.' },
  { id: 'screenReader', label: 'Screen Reader Support', description: 'Enables read-aloud assistance where supported.' },
  { id: 'olderAdults', label: 'Older Adults', description: 'Larger type, spacing, contrast and reduced motion.' },
];

function Toggle({ label, pressed, onClick, icon }: { label: string; pressed: boolean; onClick: () => void; icon?: React.ReactNode }) {
  return <button type="button" className={`ved-a11y-option${pressed ? ' is-on' : ''}`} aria-pressed={pressed} onClick={onClick}>
    {icon}<span>{label}</span><strong aria-hidden="true">{pressed ? 'ON' : 'OFF'}</strong>
  </button>;
}

export const AccessibilityWidget: React.FC<Props> = ({ canStartChat, onStartChat }) => {
  const {
    settings, updateSettings, reset, applyProfile, menuHidden, hideMenu, showMenu, activeCount,
  } = useAccessibility();
  const [open, setOpen] = useState(false);
  const [statementOpen, setStatementOpen] = useState(false);
  const [guidePosition, setGuidePosition] = useState({ x: 0, y: 0 });
  const launcherRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        if (menuHidden) showMenu();
        setOpen(value => !value);
      }
      if (event.key === 'Escape' && open) {
        setOpen(false);
        window.setTimeout(() => launcherRef.current?.focus(), 0);
      }
      if (event.key === 'Tab' && open && panelRef.current) {
        const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex="0"]',
        ));
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuHidden, open, showMenu]);

  useEffect(() => {
    if (!open) return;
    const first = panelRef.current?.querySelector<HTMLElement>('button, input, [tabindex="0"]');
    first?.focus();
  }, [open]);

  useEffect(() => {
    if (!settings.readingGuide && !settings.readingMask) return;
    const onPointerMove = (event: PointerEvent) => setGuidePosition({ x: event.clientX, y: event.clientY });
    window.addEventListener('pointermove', onPointerMove);
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, [settings.readingGuide, settings.readingMask]);

  const toggleReadAloud = () => {
    if (settings.readAloud) {
      window.speechSynthesis?.cancel();
      updateSettings({ readAloud: false });
      return;
    }
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const content = document.querySelector<HTMLElement>('.ved-public-content')?.innerText || document.body.innerText;
    const utterance = new SpeechSynthesisUtterance(content.slice(0, 8000));
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
    updateSettings({ readAloud: true });
  };

  const changeScale = (delta: number) => updateSettings({ scale: Math.min(1.25, Math.max(0.9, Number((settings.scale + delta).toFixed(2)))) });
  const changeFont = (delta: number) => updateSettings({ fontSize: Math.min(150, Math.max(85, settings.fontSize + delta)) });
  const changeLine = (delta: number) => updateSettings({ lineHeight: Math.min(2.2, Math.max(1.2, Number((settings.lineHeight + delta).toFixed(2)))) });
  const changeSpacing = (delta: number) => updateSettings({ letterSpacing: Math.min(4, Math.max(0, Number((settings.letterSpacing + delta).toFixed(1)))) });
  const setContrast = (contrast: 'none' | 'dark' | 'light' | 'high') => updateSettings({ contrast });
  const setSaturation = (saturation: 'none' | 'high' | 'low' | 'mono') => updateSettings({ saturation });
  const isProfileActive = (profile: AccessibilityProfile) => {
    if (profile === 'seizure') return settings.stopAnimations && settings.saturation === 'low';
    if (profile === 'lowVision') return settings.scale >= 1.1 && settings.fontSize >= 115 && settings.readableFont && settings.highlightFocus && settings.contrast === 'high';
    if (profile === 'adhd') return settings.stopAnimations && settings.readingMask;
    if (profile === 'cognitive') return settings.readableFont && settings.stopAnimations && settings.highlightTitles && settings.highlightLinks;
    if (profile === 'keyboard') return settings.highlightFocus && settings.usefulLinks;
    if (profile === 'screenReader') return settings.readAloud && settings.highlightFocus;
    return settings.fontSize >= 115 && settings.lineHeight >= 1.75 && settings.contrast === 'high' && settings.stopAnimations;
  };

  return <>
    {!menuHidden && <div className={`ved-a11y-root${open ? ' is-open' : ''}`}>
      {!open && <button ref={launcherRef} type="button" className="ved-a11y-launcher" aria-label="Open Accessibility Adjustments" title="Accessibility adjustments" aria-expanded="false" onClick={() => setOpen(true)}>
        <Accessibility size={23} aria-hidden="true" /><span className="ved-floating-tooltip" role="tooltip">Accessibility adjustments</span>{activeCount > 0 && <b aria-label={`${activeCount} settings active`}>{activeCount}</b>}
      </button>}
      {open && <section ref={panelRef} className="ved-a11y-panel" role="dialog" aria-modal="false" aria-labelledby="ved-a11y-title">
        <header className="ved-a11y-header">
          <div className="ved-a11y-heading"><span className="ved-a11y-badge"><Accessibility size={22} /></span><div><h2 id="ved-a11y-title">Accessibility Adjustments</h2><p>Personalise the VED experience <kbd>Alt + A</kbd></p></div></div>
          <button type="button" className="ved-a11y-close" aria-label="Close accessibility menu" onClick={() => { setOpen(false); window.setTimeout(() => launcherRef.current?.focus(), 0); }}><X size={19} /></button>
          <div className="ved-a11y-actions">
            <button type="button" onClick={reset}><RotateCcw size={14} /> Reset settings</button>
            <button type="button" onClick={() => setStatementOpen(value => !value)}><ShieldCheck size={14} /> Accessibility statement</button>
            <button type="button" onClick={() => { setOpen(false); hideMenu(); }}><Eye size={14} /> Hide menu</button>
          </div>
        </header>
        <div className="ved-a11y-body">
          {statementOpen && <div className="ved-a11y-notice" role="status">VED accessibility statement content requires approval and is not published yet. This control does not make a legal compliance claim.</div>}
          {canStartChat && <button type="button" className="ved-a11y-chat" onClick={onStartChat}><MessageCircle size={21} /><span><strong>VED AI Assistant</strong><small>Ask VED support for help</small></span><b>Start chat</b></button>}

          <h3>Choose a profile</h3>
          <div className="ved-a11y-profiles">{profiles.map(profile => {
            const active = isProfileActive(profile.id);
            return <button key={profile.id} type="button" className={`ved-a11y-profile${active ? ' is-on' : ''}`} aria-pressed={active} onClick={() => applyProfile(profile.id)}>
              <span className="ved-a11y-profile-icon"><Accessibility size={16} /></span>
              <span><strong>{profile.label}</strong><small>{profile.description}</small></span>
              <span className="ved-a11y-profile-switch" aria-hidden="true"><span>OFF</span><span>ON</span></span>
            </button>;
          })}</div>

          <h3>Content adjustments</h3>
          <div className="ved-a11y-controls">
            <div className="ved-a11y-stepper"><span><Type size={17} /> Content scaling</span><button type="button" aria-label="Decrease content scale" onClick={() => changeScale(-0.05)}><Minus size={15} /></button><output>{Math.round(settings.scale * 100)}%</output><button type="button" aria-label="Increase content scale" onClick={() => changeScale(0.05)}><Plus size={15} /></button></div>
            <div className="ved-a11y-stepper"><span><Type size={17} /> Font size</span><button type="button" aria-label="Decrease font size" onClick={() => changeFont(-5)}><Minus size={15} /></button><output>{settings.fontSize}%</output><button type="button" aria-label="Increase font size" onClick={() => changeFont(5)}><Plus size={15} /></button></div>
            <div className="ved-a11y-stepper"><span>Line height</span><button type="button" aria-label="Decrease line height" onClick={() => changeLine(-0.1)}><Minus size={15} /></button><output>{settings.lineHeight.toFixed(1)}</output><button type="button" aria-label="Increase line height" onClick={() => changeLine(0.1)}><Plus size={15} /></button></div>
            <div className="ved-a11y-stepper"><span>Letter spacing</span><button type="button" aria-label="Decrease letter spacing" onClick={() => changeSpacing(-0.5)}><Minus size={15} /></button><output>{settings.letterSpacing.toFixed(1)}px</output><button type="button" aria-label="Increase letter spacing" onClick={() => changeSpacing(0.5)}><Plus size={15} /></button></div>
          </div>
          <div className="ved-a11y-grid">
            <Toggle label="Readable Font" pressed={settings.readableFont} onClick={() => updateSettings({ readableFont: !settings.readableFont })} icon={<Type size={16} />} />
            <Toggle label="Highlight Titles" pressed={settings.highlightTitles} onClick={() => updateSettings({ highlightTitles: !settings.highlightTitles })} icon={<BookOpen size={16} />} />
            <Toggle label="Highlight Links" pressed={settings.highlightLinks} onClick={() => updateSettings({ highlightLinks: !settings.highlightLinks })} icon={<Link2 size={16} />} />
            <Toggle label="Text Magnifier" pressed={settings.magnifier} onClick={() => updateSettings({ magnifier: !settings.magnifier })} icon={<Eye size={16} />} />
          </div>
          <div className="ved-a11y-alignments" aria-label="Text alignment">
            <button type="button" aria-pressed={settings.align === 'left'} onClick={() => updateSettings({ align: 'left' })}><AlignLeft size={16} /> Align Left</button>
            <button type="button" aria-pressed={settings.align === 'center'} onClick={() => updateSettings({ align: 'center' })}><AlignCenter size={16} /> Align Center</button>
            <button type="button" aria-pressed={settings.align === 'right'} onClick={() => updateSettings({ align: 'right' })}><AlignRight size={16} /> Align Right</button>
          </div>

          <h3>Colour adjustments</h3>
          <div className="ved-a11y-choice-row"><button type="button" aria-pressed={settings.contrast === 'dark'} onClick={() => setContrast(settings.contrast === 'dark' ? 'none' : 'dark')}>Dark Contrast</button><button type="button" aria-pressed={settings.contrast === 'light'} onClick={() => setContrast(settings.contrast === 'light' ? 'none' : 'light')}>Light Contrast</button><button type="button" aria-pressed={settings.contrast === 'high'} onClick={() => setContrast(settings.contrast === 'high' ? 'none' : 'high')}>High Contrast</button></div>
          <div className="ved-a11y-choice-row"><button type="button" aria-pressed={settings.saturation === 'high'} onClick={() => setSaturation(settings.saturation === 'high' ? 'none' : 'high')}>High Saturation</button><button type="button" aria-pressed={settings.saturation === 'low'} onClick={() => setSaturation(settings.saturation === 'low' ? 'none' : 'low')}>Low Saturation</button><button type="button" aria-pressed={settings.saturation === 'mono'} onClick={() => setSaturation(settings.saturation === 'mono' ? 'none' : 'mono')}>Monochrome</button></div>
          <div className="ved-a11y-colours">
            {([['textColor', 'Custom text colour'], ['titleColor', 'Custom title colour'], ['backgroundColor', 'Custom background colour']] as const).map(([key, label]) => <label key={key} className={settings[key] ? 'has-value' : ''}><span>{label}</span><input type="color" aria-label={label} value={settings[key] || '#000000'} onChange={event => updateSettings({ [key]: event.target.value })} /><button type="button" aria-label={`Reset ${label}`} onClick={() => updateSettings({ [key]: '' })}>Reset</button></label>)}
          </div>

          <h3>Orientation adjustments</h3>
          <div className="ved-a11y-grid">
            <Toggle label="Useful links" pressed={settings.usefulLinks} onClick={() => updateSettings({ usefulLinks: !settings.usefulLinks })} icon={<Link2 size={16} />} />
            <Toggle label="Read Aloud" pressed={settings.readAloud} onClick={toggleReadAloud} icon={<Volume2 size={16} />} />
            <Toggle label="Read Mode" pressed={settings.readMode} onClick={() => updateSettings({ readMode: !settings.readMode })} icon={<BookOpen size={16} />} />
            <Toggle label="Reading Guide" pressed={settings.readingGuide} onClick={() => updateSettings({ readingGuide: !settings.readingGuide })} icon={<Focus size={16} />} />
            <Toggle label="Reading Mask" pressed={settings.readingMask} onClick={() => updateSettings({ readingMask: !settings.readingMask })} icon={<Eye size={16} />} />
            <Toggle label="Stop Animations" pressed={settings.stopAnimations} onClick={() => updateSettings({ stopAnimations: !settings.stopAnimations })} icon={<Settings2 size={16} />} />
            <Toggle label="Mute Sounds" pressed={settings.muteSounds} onClick={() => updateSettings({ muteSounds: !settings.muteSounds })} icon={<Volume2 size={16} />} />
            <Toggle label="Hide Images" pressed={settings.hideImages} onClick={() => updateSettings({ hideImages: !settings.hideImages })} icon={<ImageOff size={16} />} />
            <Toggle label="Highlight Hover" pressed={settings.highlightHover} onClick={() => updateSettings({ highlightHover: !settings.highlightHover })} icon={<MousePointer2 size={16} />} />
            <Toggle label="Highlight Focus" pressed={settings.highlightFocus} onClick={() => updateSettings({ highlightFocus: !settings.highlightFocus })} icon={<Focus size={16} />} />
          </div>
          <div className="ved-a11y-choice-row"><button type="button" aria-pressed={settings.cursor === 'black'} onClick={() => updateSettings({ cursor: settings.cursor === 'black' ? 'default' : 'black' })}>Big Black Cursor</button><button type="button" aria-pressed={settings.cursor === 'white'} onClick={() => updateSettings({ cursor: settings.cursor === 'white' ? 'default' : 'white' })}>Big White Cursor</button></div>
        </div>
        <footer className="ved-a11y-footer"><button type="button" onClick={reset}><RotateCcw size={15} /> Reset all settings</button><span>Your choices are saved in this browser only.</span></footer>
      </section>}
    </div>}
    {menuHidden && <button type="button" className="ved-a11y-recovery" onClick={showMenu} aria-label="Restore accessibility menu"><Accessibility size={17} /> Restore accessibility menu</button>}
    {settings.readingGuide && <div className="ved-a11y-guide-line" style={{ top: guidePosition.y }} aria-hidden="true" />}
    {settings.readingMask && <div className="ved-a11y-mask-layer" style={{ '--ved-mask-y': `${guidePosition.y}px` } as React.CSSProperties} aria-hidden="true" />}
  </>;
};

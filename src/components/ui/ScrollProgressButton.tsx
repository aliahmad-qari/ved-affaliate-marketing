import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import './floating-controls.css';

type Props = {
  routeKey?: string;
};

const RADIUS = 23;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const SHOW_AFTER = 240;

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
    || document.documentElement.classList.contains('ved-a11y-still');
}

export const ScrollProgressButton: React.FC<Props> = ({ routeKey = '' }) => {
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const progressRef = useRef(0);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    const update = () => {
      frameRef.current = null;
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const nextProgress = maxScroll === 0 ? 0 : Math.min(1, Math.max(0, window.scrollY / maxScroll));
      progressRef.current = nextProgress;
      setProgress(nextProgress);
      setVisible(window.scrollY > SHOW_AFTER);
    };

    const scheduleUpdate = () => {
      if (frameRef.current !== null) return;
      frameRef.current = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(scheduleUpdate)
      : null;
    observer?.observe(document.documentElement);
    observer?.observe(document.body);

    return () => {
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      observer?.disconnect();
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
    };
  }, [routeKey]);

  useEffect(() => {
    progressRef.current = 0;
    setProgress(0);
    setVisible(false);
  }, [routeKey]);

  if (!visible) return null;

  const offset = CIRCUMFERENCE * (1 - progress);
  return (
    <button
      type="button"
      className="ved-floating-control ved-scroll-progress"
      aria-label="Back to top"
      title={`Back to top (${Math.round(progress * 100)}% read)`}
      onClick={() => window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })}
    >
      <svg className="ved-scroll-progress-ring" viewBox="0 0 52 52" aria-hidden="true">
        <circle className="ved-scroll-progress-track" cx="26" cy="26" r={RADIUS} />
        <circle
          className="ved-scroll-progress-value"
          cx="26"
          cy="26"
          r={RADIUS}
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={offset}
        />
      </svg>
      <ArrowUp size={19} strokeWidth={2.5} aria-hidden="true" />
      <span className="ved-floating-tooltip" role="tooltip">Back to top</span>
    </button>
  );
};

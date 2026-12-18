import React, { useEffect, useRef, useState } from 'react';

interface AnimatedNumberProps {
  /** Text containing a number, e.g. "$142.8M", "98.6%", "34.2K", "1,284 Users" or a plain number. */
  value: string | number;
  /** Animation length in milliseconds. */
  duration?: number;
  className?: string;
}

const NUMBER_PATTERN = /-?\d[\d,]*(?:\.\d+)?/;

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Counts up from 0 to the number inside `value` the first time it scrolls into view,
 * keeping any surrounding text ($, %, K, M, words) and the original decimals/commas.
 */
export function AnimatedNumber({ value, duration = 1600, className }: AnimatedNumberProps) {
  const text = String(value);
  const match = text.match(NUMBER_PATTERN);
  const ref = useRef<HTMLSpanElement>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (!match) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || typeof IntersectionObserver === 'undefined') {
      setProgress(1);
      return;
    }

    let frame = 0;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        observer.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const t = Math.min((now - start) / duration, 1);
          setProgress(easeOutCubic(t));
          if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      },
      { threshold: 0.3 }
    );
    if (ref.current) observer.observe(ref.current);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [text, duration]);

  if (!match) return <span className={className}>{text}</span>;

  const raw = match[0];
  const target = parseFloat(raw.replace(/,/g, ''));
  const decimals = raw.includes('.') ? raw.split('.')[1].length : 0;
  const useCommas = raw.includes(',');
  const current = target * progress;
  const formatted = useCommas
    ? current.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : current.toFixed(decimals);

  const before = text.slice(0, match.index);
  const after = text.slice((match.index ?? 0) + raw.length);

  return (
    <span ref={ref} className={className} style={{ fontVariantNumeric: 'tabular-nums' }}>
      {before}
      {formatted}
      {after}
    </span>
  );
}

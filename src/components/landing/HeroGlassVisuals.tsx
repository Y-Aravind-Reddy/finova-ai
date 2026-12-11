import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Brain, ChartColumnIncreasing, FileCheck, ShieldCheck } from 'lucide-react';

/**
 * Obsidian Gold Glass hero decoration for the landing page.
 * - Left: real WebGL scene (HeroScene3D), lazy-loaded on large screens only.
 * - Right: tilted smoked-glass feature cards (HTML/CSS 3D).
 * Purely decorative (aria-hidden): no real or fabricated financial figures.
 */

const HeroScene3D = lazy(() => import('./HeroScene3D'));

/** Pointer parallax: writes --hx / --hy (-1..1) on the given element. */
export function useHeroParallax<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        el.style.setProperty('--hx', (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
        el.style.setProperty('--hy', (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
      });
    };
    el.addEventListener('pointermove', onMove);
    return () => {
      el.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(frame);
    };
  }, []);
  return ref;
}

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return matches;
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** If WebGL fails at runtime, silently render nothing instead of breaking the page. */
class SceneBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.warn('[Hero] 3D scene disabled:', err);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/* ------------------------------------------------------------------ LEFT */
export const HeroLeftScene: React.FC = () => {
  const large = useMediaQuery('(min-width: 1024px)');
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [webgl] = useState(() => typeof document !== 'undefined' && hasWebGL());
  if (!large || !webgl) return null;
  return (
    <SceneBoundary>
      <Suspense fallback={null}>
        <div className="hero-scene-fade absolute inset-0">
          <HeroScene3D reducedMotion={reducedMotion} />
        </div>
      </Suspense>
    </SceneBoundary>
  );
};

/* ----------------------------------------------------------------- RIGHT */
const GlassCard: React.FC<{
  icon: React.ReactNode;
  title: string;
  className?: string;
  delay?: string;
  children: React.ReactNode;
}> = ({ icon, title, className = '', delay = '0s', children }) => (
  <div className={`hero-card-slot absolute ${className}`}>
    <div className="hero-glass hero-card hero-float rounded-2xl p-4" style={{ animationDelay: delay }}>
      <div className="flex items-center gap-3 mb-3">
        <div className="w-9 h-9 rounded-xl border border-[#D4A017]/40 bg-[#101010]/70 flex items-center justify-center shadow-[inset_0_0_12px_rgba(212,160,23,0.15)]">
          {icon}
        </div>
        <span className="text-sm font-semibold tracking-wide text-[#FAF7F0]">{title}</span>
      </div>
      {children}
    </div>
  </div>
);

const Skeleton: React.FC<{ widths: string[] }> = ({ widths }) => (
  <div className="space-y-2">
    {widths.map((w, i) => (
      <div key={i} className="h-1.5 rounded-full bg-[#FAF7F0]/14" style={{ width: w }} />
    ))}
  </div>
);

export const HeroRightCards: React.FC = () => (
  <div className="hero-parallax-near hero-tilt relative w-full h-[520px]" aria-hidden="true">
    {/* Thin gold connectors */}
    <svg className="absolute inset-0 w-full h-full overflow-visible" viewBox="0 0 360 520" fill="none" preserveAspectRatio="none">
      <path className="hero-dash" d="M300 128 C 320 150, 316 160, 300 172" stroke="#D4A017" strokeOpacity="0.5" strokeWidth="1" />
      <path className="hero-dash" d="M60 262 C 40 282, 44 292, 60 306" stroke="#D4A017" strokeOpacity="0.5" strokeWidth="1" />
      <path className="hero-dash" d="M300 396 C 320 412, 316 420, 300 432" stroke="#D4A017" strokeOpacity="0.5" strokeWidth="1" />
    </svg>

    <GlassCard
      className="left-0 top-0 w-[86%]"
      icon={<ChartColumnIncreasing size={17} className="text-[#D4A017]" />}
      title="Transaction Analytics"
    >
      <svg viewBox="0 0 240 70" className="w-full h-16">
        <defs>
          <linearGradient id="hero-bar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#F5C542" />
            <stop offset="1" stopColor="#6B3E00" />
          </linearGradient>
        </defs>
        {[0.3, 0.42, 0.36, 0.55, 0.5, 0.72, 0.9].map((h, i) => (
          <rect key={i} x={6 + i * 24} y={68 - h * 60} width="13" height={h * 60} rx="2" fill="url(#hero-bar)" />
        ))}
        <polyline points="12,46 36,38 60,42 84,28 108,32 132,18 156,6" stroke="#FAF7F0" strokeOpacity="0.75" strokeWidth="1.3" fill="none" />
        <circle cx="210" cy="36" r="18" stroke="#3A3A3A" strokeWidth="7" fill="none" />
        <circle cx="210" cy="36" r="18" stroke="#D4A017" strokeWidth="7" strokeDasharray="78 36" strokeLinecap="round" fill="none" transform="rotate(-90 210 36)" />
      </svg>
    </GlassCard>

    <GlassCard
      className="right-0 top-[150px] w-[78%]"
      delay="-2.5s"
      icon={<Brain size={17} className="text-[#D4A017]" />}
      title="AI Intelligence"
    >
      <Skeleton widths={['94%', '72%', '84%']} />
    </GlassCard>

    <GlassCard
      className="left-[2%] top-[282px] w-[82%]"
      delay="-5s"
      icon={<ShieldCheck size={17} className="text-[#D4A017]" />}
      title="Fraud Detection"
    >
      <svg viewBox="0 0 240 40" className="w-full h-9">
        <polyline points="4,30 34,16 64,28 94,12 124,26 154,14 184,22 236,4" stroke="#D4A017" strokeWidth="1.5" fill="none" />
        {[[34, 16], [94, 12], [154, 14], [236, 4]].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="2.8" fill="#F5C542" />
        ))}
      </svg>
    </GlassCard>

    <GlassCard
      className="right-[1%] top-[410px] w-[76%]"
      delay="-1.2s"
      icon={<FileCheck size={17} className="text-[#D4A017]" />}
      title="Document Verification"
    >
      <Skeleton widths={['88%', '62%']} />
    </GlassCard>
  </div>
);

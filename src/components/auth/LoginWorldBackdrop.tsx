import React, { useEffect, useState } from 'react';
import { WORLD_DOTS } from './worldDots';

/**
 * Full-viewport dotted world map backdrop for the login page.
 * Pure SVG + CSS (no images, no canvas loop): ~6.4k land dots drawn as three <path>s,
 * gold hubs, orbital arcs with slow travelling pulses, faint graticule, a few drifting
 * particles, and flowing gold waves along the bottom. Decorative only (aria-hidden).
 */

function useMinAspect(ratio: number) {
  const query = `(min-aspect-ratio: ${Math.round(ratio * 100)}/100)`;
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

const { cols, rows, step, lon0, lat0, data } = WORLD_DOTS;

/** lon/lat -> map grid units (equirectangular, 1 unit = one dot cell). */
const project = (lon: number, lat: number): [number, number] => [(lon - lon0) / step, (lat0 - lat) / step];

const HUBS: { id: string; lon: number; lat: number; major?: boolean }[] = [
  { id: 'sf', lon: -122.4, lat: 37.8 },
  { id: 'ny', lon: -74, lat: 40.7, major: true },
  { id: 'sp', lon: -46.6, lat: -23.5 },
  { id: 'ldn', lon: -0.1, lat: 51.5, major: true },
  { id: 'fra', lon: 8.7, lat: 50.1 },
  { id: 'jnb', lon: 28, lat: -26.2 },
  { id: 'dxb', lon: 55.3, lat: 25.2, major: true },
  { id: 'bom', lon: 72.9, lat: 19 },
  { id: 'sin', lon: 103.8, lat: 1.35, major: true },
  { id: 'hkg', lon: 114.2, lat: 22.3 },
  { id: 'tyo', lon: 139.7, lat: 35.7, major: true },
  { id: 'syd', lon: 151.2, lat: -33.9 },
];
const hub = (id: string) => HUBS.find((h) => h.id === id)!;

/** Arcs between hubs; `pulse` gives the travelling-light duration in seconds. */
const ROUTES: { a: string; b: string; pulse?: number; delay?: number }[] = [
  { a: 'sf', b: 'ny' },
  { a: 'ny', b: 'ldn', pulse: 9 },
  { a: 'ny', b: 'sp' },
  { a: 'sp', b: 'jnb', pulse: 12, delay: -5 },
  { a: 'ldn', b: 'dxb', pulse: 10, delay: -3 },
  { a: 'fra', b: 'hkg' },
  { a: 'ldn', b: 'jnb' },
  { a: 'dxb', b: 'sin', pulse: 11, delay: -7 },
  { a: 'bom', b: 'sin' },
  { a: 'sin', b: 'syd', pulse: 10, delay: -2 },
  { a: 'hkg', b: 'tyo' },
  { a: 'sin', b: 'tyo', pulse: 13, delay: -9 },
];

function arcPath(a: string, b: string) {
  const ha = hub(a), hb = hub(b);
  const [x1, y1] = project(ha.lon, ha.lat);
  const [x2, y2] = project(hb.lon, hb.lat);
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2 - dist * 0.32;
  return `M${x1.toFixed(2)} ${y1.toFixed(2)}Q${cx.toFixed(2)} ${cy.toFixed(2)} ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

/** Build the three dot paths once (base / warm / lit), brighter near financial hubs. */
const DOT_PATHS = (() => {
  const hubPts = HUBS.map((h) => project(h.lon, h.lat));
  const out = ['', '', ''];
  for (let r = 0; r < rows; r++) {
    const row = data[r];
    for (let c = 0; c < cols; c++) {
      const bit = (parseInt(row[c >> 2], 16) >> (3 - (c & 3))) & 1;
      if (!bit) continue;
      const x = c + 0.5, y = r + 0.5;
      let d = Infinity;
      for (const [hx, hy] of hubPts) d = Math.min(d, Math.hypot(hx - x, hy - y));
      // cheap deterministic jitter so the field is not perfectly uniform
      const jitter = ((c * 73856093) ^ (r * 19349663)) % 7 === 0;
      const tier = d < 4.5 ? 2 : d < 10 || jitter ? 1 : 0;
      out[tier] += `M${x} ${y}h0`;
    }
  }
  return out;
})();

const ROUTE_PATHS = ROUTES.map((r) => ({ ...r, d: arcPath(r.a, r.b) }));

/** Deterministic particle field (no Math.random so SSR/HMR stays stable). */
const PARTICLES = Array.from({ length: 22 }, (_, i) => ({
  x: ((i * 97) % 233) + 4,
  y: ((i * 53) % 84) + 4,
  r: i % 4 === 0 ? 0.32 : 0.2,
  dur: 14 + (i % 6) * 3,
  delay: -((i * 1.7) % 12),
}));

export const LoginWorldBackdrop: React.FC = () => {
  // Wide screens: show the whole map. Narrower/portrait: fit, then enlarge around the centre
  // (Europe/Africa) so dots stay fine-grained instead of slice-cropping to giant dots.
  const wide = useMinAspect(1.45);
  return (
  <div className="login-backdrop absolute inset-0 pointer-events-none select-none overflow-hidden" aria-hidden="true">
    {/* Map field */}
    <svg
      className={`absolute inset-0 w-full h-full ${wide ? '' : 'scale-[2.2] md:scale-[2.6]'}`}
      viewBox={`-6 -4 ${cols + 12} ${rows + 10}`}
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <radialGradient id="lw-hub-glow">
          <stop offset="0" stopColor="#E5BD69" stopOpacity="0.55" />
          <stop offset="0.35" stopColor="#D4A017" stopOpacity="0.18" />
          <stop offset="1" stopColor="#D4A017" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="lw-arc" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#A98232" stopOpacity="0.15" />
          <stop offset="0.5" stopColor="#E5BD69" stopOpacity="0.55" />
          <stop offset="1" stopColor="#A98232" stopOpacity="0.15" />
        </linearGradient>
      </defs>

      {/* Faint graticule: every 15 degrees */}
      <g stroke="#E5BD69" strokeOpacity="0.045" vectorEffect="non-scaling-stroke">
        {Array.from({ length: 49 }, (_, i) => {
          const x = ((i - 12) * 15) / step;
          return <line key={`v${i}`} x1={x} y1={-rows} x2={x} y2={rows * 2} vectorEffect="non-scaling-stroke" />;
        })}
        {Array.from({ length: 24 }, (_, i) => {
          const y = ((i - 7) * 15) / step + (80 % 15) / step;
          return <line key={`h${i}`} x1={-cols} y1={y} x2={cols * 2} y2={y} vectorEffect="non-scaling-stroke" />;
        })}
      </g>

      {/* Land dots */}
      <g strokeLinecap="round" fill="none">
        <path d={DOT_PATHS[0]} stroke="#A98232" strokeOpacity="0.42" strokeWidth="0.44" />
        <path d={DOT_PATHS[1]} stroke="#A98232" strokeOpacity="0.7" strokeWidth="0.46" />
        <path d={DOT_PATHS[2]} stroke="#E5BD69" strokeOpacity="0.9" strokeWidth="0.5" />
      </g>

      {/* Orbital routes */}
      <g fill="none">
        {ROUTE_PATHS.map((r) => (
          <path key={`${r.a}-${r.b}`} d={r.d} stroke="url(#lw-arc)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {/* Travelling light pulses */}
        {ROUTE_PATHS.filter((r) => r.pulse).map((r) => (
          <g key={`p-${r.a}-${r.b}`}>
            <path
              d={r.d}
              pathLength={100}
              className="lw-pulse"
              stroke="#E5BD69"
              strokeOpacity="0.25"
              strokeWidth="5"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              style={{ animationDuration: `${r.pulse}s`, animationDelay: `${r.delay ?? 0}s` }}
            />
            <path
              d={r.d}
              pathLength={100}
              className="lw-pulse"
              stroke="#FFE7B0"
              strokeWidth="1.6"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              style={{ animationDuration: `${r.pulse}s`, animationDelay: `${r.delay ?? 0}s` }}
            />
          </g>
        ))}
      </g>

      {/* Hubs */}
      {HUBS.map((h, i) => {
        const [x, y] = project(h.lon, h.lat);
        return (
          <g key={h.id} transform={`translate(${x} ${y})`}>
            <circle
              r={h.major ? 6 : 4.2}
              fill="url(#lw-hub-glow)"
              className="lw-breathe"
              style={{ animationDelay: `${-(i * 1.3)}s` }}
            />
            <circle r={h.major ? 0.7 : 0.5} fill="#FFE7B0" />
          </g>
        );
      })}

      {/* Drifting particles */}
      <g fill="#E5BD69">
        {PARTICLES.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={p.r}
            className="lw-particle"
            style={{ animationDuration: `${p.dur}s`, animationDelay: `${p.delay}s` }}
          />
        ))}
      </g>
    </svg>

    {/* Readability: soften the field directly behind the card, darken the corners */}
    <div className="lw-vignette absolute inset-0" />

    {/* Flowing gold waves, bottom-left and bottom-right */}
    <svg
      className="absolute inset-x-0 bottom-0 w-full h-[200px] sm:h-[300px]"
      viewBox="0 0 1600 260"
      preserveAspectRatio="none"
      fill="none"
    >
      <defs>
        <linearGradient id="lw-wave-l" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#E5BD69" stopOpacity="0.85" />
          <stop offset="0.45" stopColor="#A98232" stopOpacity="0.35" />
          <stop offset="1" stopColor="#A98232" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="lw-wave-r" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor="#E5BD69" stopOpacity="0.85" />
          <stop offset="0.45" stopColor="#A98232" stopOpacity="0.35" />
          <stop offset="1" stopColor="#A98232" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g className="lw-wave-drift" stroke="url(#lw-wave-l)" vectorEffect="non-scaling-stroke">
        <path d="M-40 30 C 220 150, 520 236, 940 252" strokeWidth="1.5" strokeOpacity="1" vectorEffect="non-scaling-stroke" />
        <path d="M-40 70 C 260 178, 580 244, 1040 258" strokeWidth="1.1" strokeOpacity="0.75" vectorEffect="non-scaling-stroke" />
        <path d="M-40 -10 C 170 115, 430 208, 840 238" strokeWidth="0.9" strokeOpacity="0.55" vectorEffect="non-scaling-stroke" />
        <path d="M-40 110 C 300 205, 640 252, 1120 262" strokeWidth="0.8" strokeOpacity="0.45" vectorEffect="non-scaling-stroke" />
        <path d="M-40 150 C 260 228, 540 256, 900 262" strokeWidth="0.7" strokeOpacity="0.35" vectorEffect="non-scaling-stroke" />
      </g>
      <g className="lw-wave-drift lw-wave-drift-rev" stroke="url(#lw-wave-r)" vectorEffect="non-scaling-stroke">
        <path d="M1640 30 C 1380 150, 1080 236, 660 252" strokeWidth="1.5" strokeOpacity="1" vectorEffect="non-scaling-stroke" />
        <path d="M1640 70 C 1340 178, 1020 244, 560 258" strokeWidth="1.1" strokeOpacity="0.75" vectorEffect="non-scaling-stroke" />
        <path d="M1640 -10 C 1430 115, 1170 208, 760 238" strokeWidth="0.9" strokeOpacity="0.55" vectorEffect="non-scaling-stroke" />
        <path d="M1640 110 C 1300 205, 960 252, 480 262" strokeWidth="0.8" strokeOpacity="0.45" vectorEffect="non-scaling-stroke" />
        <path d="M1640 150 C 1340 228, 1060 256, 700 262" strokeWidth="0.7" strokeOpacity="0.35" vectorEffect="non-scaling-stroke" />
      </g>
    </svg>
  </div>
  );
};

export default LoginWorldBackdrop;

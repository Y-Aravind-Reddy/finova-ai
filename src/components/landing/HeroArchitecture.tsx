import React from 'react';
import { BarChart3, FileSearch, History, LockKeyhole, UsersRound } from 'lucide-react';

/**
 * Institutional banking backdrop for the landing hero, plus the trust strip below it.
 *
 * Photo: Toronto financial district (Unsplash photo-1486406146926-c627a92ad1ab,
 * Unsplash License: free for commercial use). Stored locally in /public/brand.
 * The photo is graded to monochrome black/gold in CSS (see .hero-arch-* in index.css).
 */

export const HeroArchitectureBackdrop: React.FC = () => (
  <div className="hero-arch-backdrop absolute inset-x-0 top-0 h-[860px] sm:h-[940px] -z-10 pointer-events-none select-none" aria-hidden="true">
    {/* Photo layer (slightly oversized so pointer parallax never reveals an edge) */}
    <div className="absolute inset-0 overflow-hidden">
      <div className="hero-parallax-far absolute -inset-6">
        <img
          src="/brand/hero-architecture.webp"
          srcSet="/brand/hero-architecture-sm.webp 1100w, /brand/hero-architecture.webp 1920w"
          sizes="100vw"
          alt=""
          decoding="async"
          fetchPriority="high"
          className="hero-arch-photo w-full h-full object-cover object-[50%_35%]"
        />
      </div>
      {/* Warm gold toning: turns the monochrome photo's lit windows gold */}
      <div className="absolute inset-0 bg-[#8A6410] mix-blend-color opacity-60" />
    </div>

    {/* Deep black grading for text readability; architecture stays visible at the edges */}
    <div className="hero-arch-overlay absolute inset-0" />

    {/* Extremely subtle architectural grid */}
    <div className="hero-arch-grid absolute inset-0" />

    {/* Delicate gold geometric connections */}
    <svg
      className="absolute inset-0 w-full h-full opacity-[0.22] hidden sm:block"
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
    >
      <g stroke="#E6C78B" strokeWidth="0.6">
        <path d="M120 180 L360 110 L560 210" />
        <path d="M360 110 L420 380" />
        <path d="M880 210 L1080 120 L1320 200" />
        <path d="M1080 120 L1020 400" />
        <path className="hero-dash" d="M560 210 L880 210" strokeOpacity="0.7" />
      </g>
      <g fill="#F5C542">
        {[[120, 180], [360, 110], [560, 210], [420, 380], [880, 210], [1080, 120], [1320, 200], [1020, 400]].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="2" />
        ))}
      </g>
    </svg>

    {/* Restrained horizon light */}
    <div className="absolute left-1/2 top-[34%] -translate-x-1/2 w-[760px] max-w-full h-[280px] bg-[#D4A017]/[0.07] rounded-full blur-[120px]" />
  </div>
);

const TRUST_ITEMS = [
  {
    icon: LockKeyhole,
    title: 'Enterprise Security',
    desc: 'Authenticated access with row-level security on tenant data.',
  },
  {
    icon: UsersRound,
    title: 'Role-Based Access Control',
    desc: 'Five role-scoped portals, from Super Admin to Customer.',
  },
  {
    icon: BarChart3,
    title: 'Financial Analytics',
    desc: 'Transaction, settlement and risk analytics with reports.',
  },
  {
    icon: History,
    title: 'Audit Trails',
    desc: 'Traceable record of user and system activity.',
  },
  {
    icon: FileSearch,
    title: 'Intelligent Document Processing',
    desc: 'OCR extraction and KYC document verification.',
  },
] as const;

export const HeroTrustStrip: React.FC = () => (
  <section aria-labelledby="trust-heading" className="relative border-t border-[#3A3A3A] bg-[#0E0E0E]">
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 sm:py-14">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 mb-8">
        <h2 id="trust-heading" className="font-cinzel text-lg sm:text-xl font-bold text-[#FAF7F0]">
          Built for regulated financial operations
        </h2>
        <span className="text-[11px] font-mono uppercase tracking-widest text-[#9CA3AF]">
          Platform controls · Available today
        </span>
      </div>

      <ul className="grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-5 border-t border-l border-[#2A2A2A]">
        {TRUST_ITEMS.map(({ icon: Icon, title, desc }) => (
          <li
            key={title}
            className="group border-b border-r border-[#2A2A2A] p-5 sm:p-6 transition-colors hover:bg-[#161616]"
          >
            <div className="w-10 h-10 rounded-lg border border-[#D4A017]/35 bg-[#121212] flex items-center justify-center mb-4 group-hover:border-[#D4A017]/70 transition-colors">
              <Icon size={18} className="text-[#D4A017]" aria-hidden="true" />
            </div>
            <h3 className="text-sm font-semibold text-[#FAF7F0] tracking-wide">{title}</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[#A8A29A]">{desc}</p>
          </li>
        ))}
      </ul>
    </div>
  </section>
);

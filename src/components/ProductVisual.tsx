import { useState } from 'react';

interface ProductVisualProps {
  src?: string;
  alt: string;
  categorySlug?: string;
  itemType?: 'accessory' | 'phone';
  brandName?: string;
  modelNumber?: string;
  className?: string;
}

const BRAND_THEMES: Record<
  string,
  { bg: string; accent: string; ink: string; surface: string }
> = {
  Samsung: {
    bg: 'from-slate-50 via-blue-50/70 to-slate-100',
    accent: '#1D4ED8',
    ink: '#0B132B',
    surface: '#DBEAFE',
  },
  Apple: {
    bg: 'from-stone-50 via-slate-100 to-zinc-100',
    accent: '#18181B',
    ink: '#09090B',
    surface: '#E4E4E7',
  },
  Xiaomi: {
    bg: 'from-orange-50/60 via-stone-50 to-slate-100',
    accent: '#EA580C',
    ink: '#0B132B',
    surface: '#FFEDD5',
  },
  Anker: {
    bg: 'from-sky-50/70 via-slate-50 to-slate-100',
    accent: '#0284C7',
    ink: '#0B132B',
    surface: '#E0F2FE',
  },
  Boat: {
    bg: 'from-rose-50/60 via-slate-50 to-slate-100',
    accent: '#DC2626',
    ink: '#0B132B',
    surface: '#FFE4E6',
  },
  Portronics: {
    bg: 'from-amber-50/60 via-slate-50 to-slate-100',
    accent: '#D97706',
    ink: '#0B132B',
    surface: '#FEF3C7',
  },
  Spigen: {
    bg: 'from-slate-100 via-zinc-50 to-slate-200/70',
    accent: '#334155',
    ink: '#0F172A',
    surface: '#E2E8F0',
  },
  ESR: {
    bg: 'from-indigo-50/60 via-slate-50 to-slate-100',
    accent: '#4F46E5',
    ink: '#0B132B',
    surface: '#E0E7FF',
  },
  Belkin: {
    bg: 'from-emerald-50/60 via-slate-50 to-slate-100',
    accent: '#059669',
    ink: '#0B132B',
    surface: '#D1FAE5',
  },
  Noise: {
    bg: 'from-slate-100 via-blue-50/50 to-slate-200/60',
    accent: '#2563EB',
    ink: '#0B132B',
    surface: '#DBEAFE',
  },
  UGREEN: {
    bg: 'from-teal-50/60 via-slate-50 to-slate-100',
    accent: '#0D9488',
    ink: '#0B132B',
    surface: '#CCFBF1',
  },
  Pebble: {
    bg: 'from-stone-100 via-amber-50/40 to-slate-100',
    accent: '#78716C',
    ink: '#1C1917',
    surface: '#E7E5E4',
  },
  Caseology: {
    bg: 'from-violet-50/50 via-slate-50 to-slate-100',
    accent: '#6D28D9',
    ink: '#0B132B',
    surface: '#EDE9FE',
  },
};

export function ProductVisual({
  src,
  alt,
  categorySlug = '',
  itemType = 'accessory',
  brandName = '',
  modelNumber = '',
  className = '',
}: ProductVisualProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const safeSrc =
    src &&
    (/^https?:\/\//i.test(src) ||
      (/^\/(src|uploads|assets)\//.test(src) && !src.includes('..')))
      ? src
      : '';

  if (safeSrc && !imgFailed) {
    return (
      <div className={`relative overflow-hidden bg-slate-100 ${className}`}>
        <img
          src={safeSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />
      </div>
    );
  }

  const theme = BRAND_THEMES[brandName] || {
    bg: 'from-slate-100 via-slate-50 to-slate-200/70',
    accent: '#EA580C',
    ink: '#0B132B',
    surface: '#F1F5F9',
  };

  return (
    <div
      className={`relative flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br ${theme.bg} p-4 ${className}`}
    >
      <div className="absolute inset-0 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:14px_14px] opacity-35" />

      <div className="relative z-10 flex w-full flex-col items-center justify-center gap-2.5 text-center">
        <div
          className="flex h-20 w-28 items-center justify-center rounded-2xl border border-slate-200/90 bg-white/95 p-3 shadow-xs"
        >
          {renderBespokeHardwareSvg(categorySlug, itemType, theme.accent, theme.ink, theme.surface)}
        </div>
        {(brandName || modelNumber) && (
          <div className="space-y-0.5">
            {brandName && (
              <div
                className="text-[11px] font-bold tracking-wider uppercase"
                style={{ color: theme.accent }}
              >
                {brandName}
              </div>
            )}
            {modelNumber && (
              <div className="font-mono text-[11px] font-medium text-slate-700">{modelNumber}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function renderBespokeHardwareSvg(
  slug: string,
  itemType: 'accessory' | 'phone',
  accent: string,
  ink: string,
  surface: string
) {
  if (itemType === 'phone' || slug === 'smartphones') {
    return (
      <svg viewBox="0 0 80 60" className="h-full w-full" aria-hidden="true">
        <rect x="24" y="4" width="32" height="52" rx="6" fill={ink} />
        <rect x="27" y="8" width="26" height="44" rx="4" fill={surface} />
        <circle cx="40" cy="11" r="1.5" fill={ink} />
        <rect x="34" y="47" width="12" height="2" rx="1" fill={accent} />
      </svg>
    );
  }

  switch (slug) {
    case 'mobile-back-covers':
      return (
        <svg viewBox="0 0 80 60" className="h-full w-full" aria-hidden="true">
          <rect x="23" y="4" width="34" height="52" rx="7" fill={ink} />
          <rect x="26" y="7" width="28" height="46" rx="5" fill={surface} stroke={accent} strokeWidth="2" />
          <rect x="29" y="10" width="12" height="14" rx="3" fill={ink} />
          <circle cx="33" cy="14" r="2" fill={accent} />
          <circle cx="33" cy="20" r="2" fill={accent} />
          <circle cx="40" cy="34" r="7" fill="none" stroke={accent} strokeWidth="1.8" strokeDasharray="3 2" />
        </svg>
      );
    case 'chargers-and-adapters':
      return (
        <svg viewBox="0 0 80 60" className="h-full w-full" aria-hidden="true">
          <rect x="22" y="14" width="36" height="32" rx="6" fill={ink} />
          <rect x="14" y="21" width="8" height="4" rx="1.5" fill="#94A3B8" />
          <rect x="14" y="35" width="8" height="4" rx="1.5" fill="#94A3B8" />
          <rect x="46" y="24" width="8" height="12" rx="2" fill={surface} />
          <path d="M36 22l-4 8h5l-3 8 8-10h-5l3-6z" fill={accent} />
        </svg>
      );
    case 'earphones-and-headphones':
      return (
        <svg viewBox="0 0 80 60" className="h-full w-full" aria-hidden="true">
          <path d="M22 34a18 18 0 0136 0" fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" />
          <rect x="16" y="32" width="10" height="16" rx="4" fill={accent} />
          <rect x="54" y="32" width="10" height="16" rx="4" fill={accent} />
          <rect x="33" y="36" width="14" height="12" rx="4" fill={surface} stroke={ink} strokeWidth="1.6" />
        </svg>
      );
    case 'bluetooth-speakers':
      return (
        <svg viewBox="0 0 80 60" className="h-full w-full" aria-hidden="true">
          <rect x="16" y="14" width="48" height="32" rx="8" fill={ink} />
          <circle cx="30" cy="30" r="9" fill={surface} stroke={accent} strokeWidth="2" />
          <circle cx="30" cy="30" r="3" fill={ink} />
          <circle cx="51" cy="30" r="9" fill={surface} stroke={accent} strokeWidth="2" />
          <circle cx="51" cy="30" r="3" fill={ink} />
        </svg>
      );
    case 'power-banks':
      return (
        <svg viewBox="0 0 80 60" className="h-full w-full" aria-hidden="true">
          <rect x="21" y="6" width="38" height="48" rx="6" fill={ink} />
          <rect x="25" y="10" width="30" height="40" rx="4" fill={surface} />
          <path d="M41 18l-6 11h6l-2 11 9-13h-6l2-9z" fill={accent} />
          <circle cx="33" cy="45" r="1.5" fill={accent} />
          <circle cx="38" cy="45" r="1.5" fill={accent} />
          <circle cx="43" cy="45" r="1.5" fill={accent} />
        </svg>
      );
    case 'tempered-glass':
    case 'screen-protectors':
      return (
        <svg viewBox="0 0 80 60" className="h-full w-full" aria-hidden="true">
          <rect x="22" y="6" width="32" height="48" rx="5" fill={surface} stroke={ink} strokeWidth="2" />
          <rect x="26" y="10" width="32" height="46" rx="5" fill="#FFFFFF" fillOpacity="0.85" stroke={accent} strokeWidth="2" />
          <line x1="31" y1="22" x2="45" y2="14" stroke={accent} strokeWidth="2" strokeLinecap="round" />
          <line x1="33" y1="29" x2="50" y2="19" stroke={accent} strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />
        </svg>
      );
    case 'smart-watches':
      return (
        <svg viewBox="0 0 80 60" className="h-full w-full" aria-hidden="true">
          <rect x="33" y="4" width="14" height="52" rx="3" fill={accent} opacity="0.85" />
          <rect x="25" y="14" width="30" height="32" rx="7" fill={ink} />
          <rect x="28" y="17" width="24" height="26" rx="5" fill={surface} />
          <circle cx="40" cy="30" r="6" fill="none" stroke={accent} strokeWidth="2.2" />
          <path d="M40 26v4l3 2" stroke={ink} strokeWidth="1.8" strokeLinecap="round" fill="none" />
        </svg>
      );
    case 'mobile-holders':
      return (
        <svg viewBox="0 0 80 60" className="h-full w-full" aria-hidden="true">
          <path d="M24 50h32" stroke={ink} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M40 50V32" stroke={ink} strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="40" cy="22" r="13" fill={surface} stroke={ink} strokeWidth="2.5" />
          <circle cx="40" cy="22" r="7" fill="none" stroke={accent} strokeWidth="2" strokeDasharray="3 2" />
        </svg>
      );
    case 'data-cables':
      return (
        <svg viewBox="0 0 80 60" className="h-full w-full" aria-hidden="true">
          <rect x="14" y="16" width="12" height="10" rx="2" fill={accent} />
          <rect x="54" y="34" width="12" height="10" rx="2" fill={accent} />
          <path
            d="M26 21h18c8 0 8 18 0 18H34c-6 0-6-9 0-9h20"
            fill="none"
            stroke={ink}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'mobile-pouches':
      return (
        <svg viewBox="0 0 80 60" className="h-full w-full" aria-hidden="true">
          <rect x="22" y="6" width="36" height="48" rx="6" fill={ink} />
          <rect x="26" y="10" width="28" height="40" rx="4" fill={surface} />
          <line x1="26" y1="21" x2="54" y2="21" stroke={accent} strokeWidth="2.5" />
          <rect x="46" y="18" width="5" height="6" rx="1" fill={accent} />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 80 60" className="h-full w-full" aria-hidden="true">
          <circle cx="28" cy="30" r="11" fill={surface} stroke={ink} strokeWidth="2.5" />
          <circle cx="28" cy="30" r="4" fill={accent} />
          <circle cx="52" cy="30" r="11" fill={surface} stroke={accent} strokeWidth="2.5" />
          <circle cx="52" cy="30" r="4" fill={ink} />
        </svg>
      );
  }
}

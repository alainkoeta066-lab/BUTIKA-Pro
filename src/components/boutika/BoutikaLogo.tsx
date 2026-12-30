import React from 'react';
import { Store } from 'lucide-react';
import { BoutiqueProfile } from '../../types/boutika';

export const BoutikaLogo: React.FC<{ dark?: boolean }> = ({ dark = false }) => {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <span
        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border"
        style={{
          backgroundColor: '#090B10',
          borderColor: 'rgba(212, 175, 55, 0.55)',
        }}
      >
        <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" aria-hidden="true">
          <path d="M4 7.5L12 3.5L20 7.5V16.5L12 20.5L4 16.5V7.5Z" stroke="#FFFFFF" strokeWidth="1.9" />
          <circle cx="12" cy="12" r="2.7" fill="#D4AF37" />
        </svg>
      </span>
      <span
        className="font-display font-bold tracking-tight text-base"
        style={{ color: dark ? '#FFFFFF' : '#090B10' }}
      >
        BOUTIKA
        <span style={{ color: dark ? '#E5C158' : '#1D5CA4' }}>-Pro</span>
      </span>
    </span>
  );
};

export const BoutiqueEmblem: React.FC<{
  preset: BoutiqueProfile['logoPreset'];
  photoDataUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
}> = ({ preset, photoDataUrl, size = 'md' }) => {
  const dims =
    size === 'sm' ? 'w-8 h-8 rounded-lg' : size === 'lg' ? 'w-12 h-12 rounded-xl' : 'w-10 h-10 rounded-lg';

  if (photoDataUrl) {
    return (
      <img
        src={photoDataUrl}
        alt="Photo boutique"
        className={`${dims} object-cover shrink-0 border border-[#D4AF37]`}
      />
    );
  }

  const palette: Record<BoutiqueProfile['logoPreset'], { bg: string; fg: string; border: string }> = {
    'gold-loom': { bg: '#090B10', fg: '#E5C158', border: '#D4AF37' },
    'electric-arch': { bg: '#1D5CA4', fg: '#FFFFFF', border: '#3574BD' },
    'emerald-crown': { bg: '#0F131B', fg: '#D4AF37', border: '#1D5CA4' },
    'midnight-seal': { bg: '#090B10', fg: '#FFFFFF', border: '#1D5CA4' },
  };
  const colors = palette[preset] ?? palette['midnight-seal'];

  return (
    <span
      className={`${dims} border inline-flex items-center justify-center shrink-0`}
      style={{
        backgroundColor: colors.bg,
        color: colors.fg,
        borderColor: colors.border,
      }}
    >
      <Store className={size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5'} />
    </span>
  );
};

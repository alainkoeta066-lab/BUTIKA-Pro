import React from 'react';
import { Store } from 'lucide-react';
import { BoutiqueProfile } from '../../types/boutika';

export const BoutikaLogo: React.FC<{ dark?: boolean }> = ({ dark = false }) => {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <span
        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border"
        style={{
          backgroundColor: dark ? '#1E3F61' : '#17324D',
          borderColor: dark ? '#2864A5' : '#17324D',
        }}
      >
        <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" aria-hidden="true">
          <path d="M4 7.5L12 3.5L20 7.5V16.5L12 20.5L4 16.5V7.5Z" stroke="#FFFFFF" strokeWidth="2" />
          <circle cx="12" cy="12" r="2.6" fill="#087E83" />
        </svg>
      </span>
      <span
        className="font-display font-bold tracking-tight text-base"
        style={{ color: dark ? '#FFFFFF' : '#17324D' }}
      >
        BOUTIKA-
        <span style={{ color: dark ? '#5EC9CD' : '#087E83' }}>GESTION</span>
      </span>
    </span>
  );
};

export const BoutiqueEmblem: React.FC<{
  preset: BoutiqueProfile['logoPreset'];
  size?: 'sm' | 'md' | 'lg';
}> = ({ preset, size = 'md' }) => {
  const dims =
    size === 'sm' ? 'w-8 h-8 rounded-lg' : size === 'lg' ? 'w-12 h-12 rounded-xl' : 'w-10 h-10 rounded-lg';

  const palette: Record<BoutiqueProfile['logoPreset'], { bg: string; fg: string; border: string }> = {
    'gold-loom': { bg: '#17324D', fg: '#FFFFFF', border: '#2864A5' },
    'electric-arch': { bg: '#2864A5', fg: '#FFFFFF', border: '#2864A5' },
    'emerald-crown': { bg: '#087E83', fg: '#FFFFFF', border: '#087E83' },
    'midnight-seal': { bg: '#172B3A', fg: '#FFFFFF', border: '#1E3F61' },
  };
  const colors = palette[preset];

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

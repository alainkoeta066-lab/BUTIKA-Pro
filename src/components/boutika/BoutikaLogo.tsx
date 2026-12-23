import React from 'react';
import { Store } from 'lucide-react';
import { BoutiqueProfile } from '../../types/boutika';

export const BoutikaLogo: React.FC<{ dark?: boolean }> = ({ dark = false }) => {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <span
        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border"
        style={{
          backgroundColor: dark ? '#132E4A' : '#0B1F33',
          borderColor: dark ? 'rgba(196, 154, 58, 0.45)' : '#0B1F33',
        }}
      >
        <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" aria-hidden="true">
          <path d="M4 7.5L12 3.5L20 7.5V16.5L12 20.5L4 16.5V7.5Z" stroke="#FFFFFF" strokeWidth="1.9" />
          <circle cx="12" cy="12" r="2.7" fill="#C49A3A" />
        </svg>
      </span>
      <span
        className="font-display font-bold tracking-tight text-base"
        style={{ color: dark ? '#FFFFFF' : '#0B1F33' }}
      >
        BOUTIKA
        <span style={{ color: dark ? '#DFBE6D' : '#1D5CA4' }}> AI</span>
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
    'gold-loom': { bg: '#0B1F33', fg: '#DFBE6D', border: '#B98E2F' },
    'electric-arch': { bg: '#1D5CA4', fg: '#FFFFFF', border: '#3574BD' },
    'emerald-crown': { bg: '#16794B', fg: '#FFFFFF', border: '#279361' },
    'midnight-seal': { bg: '#132E4A', fg: '#FFFFFF', border: '#274E78' },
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

import React from 'react';
import { Store } from 'lucide-react';
import { BoutiqueProfile } from '../../types/boutika';

export const BoutikaLogo: React.FC<{ dark?: boolean }> = ({ dark = false }) => {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <span className="w-8 h-8 rounded-lg bg-[#080E1E] border border-blue-500/40 flex items-center justify-center shrink-0">
        <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none">
          <path d="M4 7.5L12 3.5L20 7.5V16.5L12 20.5L4 16.5V7.5Z" stroke="#3B82F6" strokeWidth="2" />
          <circle cx="12" cy="12" r="2.6" fill="#F59E0B" />
        </svg>
      </span>
      <span
        className={`font-display font-bold tracking-tight text-base ${
          dark ? 'text-white' : 'text-[#080E1E]'
        }`}
      >
        BOUTIKA <span className="text-blue-600">AI</span>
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

  const palette: Record<BoutiqueProfile['logoPreset'], string> = {
    'gold-loom': 'bg-[#080E1E] text-amber-400 border-amber-500/40',
    'electric-arch': 'bg-blue-600 text-white border-blue-500',
    'emerald-crown': 'bg-emerald-700 text-white border-emerald-600',
    'midnight-seal': 'bg-slate-900 text-white border-slate-700',
  };

  return (
    <span
      className={`${dims} border inline-flex items-center justify-center shrink-0 ${palette[preset]}`}
    >
      <Store className={size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5'} />
    </span>
  );
};

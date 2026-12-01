import React from 'react';

interface ValidationSpinnerProps {
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ValidationSpinnerProps['size']>, string> = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-5 h-5',
};

/**
 * Icône de vérification / enregistrement rotative bicolore « bleu noir-dorée »
 * (#080E1E / #1E3A8A + #F59E0B / #FBBF24) avec médaillon clair discret
 * garantissant un contraste net sur tous les boutons (sombres, bleus, verts, rouges ou blancs).
 */
export const ValidationSpinner: React.FC<ValidationSpinnerProps> = ({
  size = 'sm',
  className = '',
}) => {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center shrink-0 rounded-full ${SIZE_CLASSES[size]} ${className}`}
      style={{
        backgroundColor: '#FFFBEB',
        boxShadow: '0 0 0 1px rgba(245, 158, 11, 0.55)',
      }}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className="w-full h-full animate-spin"
      >
        <circle
          cx="12"
          cy="12"
          r="8.5"
          stroke="#080E1E"
          strokeOpacity="0.18"
          strokeWidth="3"
        />
        {/* Arc principal bleu noir */}
        <path
          d="M12 3.5A8.5 8.5 0 0 1 20.5 12"
          stroke="#080E1E"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        {/* Accent bleu nuit profond */}
        <path
          d="M20.5 12A8.5 8.5 0 0 1 17 18.88"
          stroke="#1E3A8A"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        {/* Arc opposé doré */}
        <path
          d="M12 20.5A8.5 8.5 0 0 1 3.5 12"
          stroke="#D97706"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <path
          d="M3.5 12A8.5 8.5 0 0 1 7.2 4.96"
          stroke="#FBBF24"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
};

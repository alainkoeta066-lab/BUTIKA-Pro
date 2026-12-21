import React, { useMemo } from 'react';
import { CheckCircle2, Clock, Sparkles } from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import { formatCelebrationRemaining } from '../../utils/investmentGoal';

interface Props {
  boutiqueName: string;
  targetAmountFCFA: number;
  celebrationEndsAtMs: number;
  nowMs: number;
  messageDismissed: boolean;
  onDismissCard: () => void;
  onReopenCard?: () => void;
}

interface FlowerSpec {
  id: number;
  leftPct: number;
  size: number;
  durationSec: number;
  delaySec: number;
  petalColor: string;
  innerColor: string;
  centerColor: string;
  variant: 'blossom' | 'daisy' | 'lotus';
  swayPx: number;
}

const PALETTES = [
  { petal: '#E85D75', inner: '#F9A8B8', center: '#F6C445' },
  { petal: '#F29E4C', inner: '#FAD4A0', center: '#8C4A0B' },
  { petal: '#E6B33E', inner: '#FCE7A2', center: '#B75D19' },
  { petal: '#2BA876', inner: '#9DE0C3', center: '#F6C445' },
  { petal: '#D96B98', inner: '#F4BDD3', center: '#FFE066' },
];

const FlowerSvg: React.FC<{
  size: number;
  petalColor: string;
  innerColor: string;
  centerColor: string;
  variant: 'blossom' | 'daisy' | 'lotus';
}> = ({ size, petalColor, innerColor, centerColor, variant }) => {
  if (variant === 'lotus') {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
        <path d="M20 4 C25 12, 26 22, 20 28 C14 22, 15 12, 20 4 Z" fill={petalColor} />
        <path d="M8 14 C16 14, 21 20, 20 28 C13 26, 8 21, 8 14 Z" fill={innerColor} />
        <path d="M32 14 C24 14, 19 20, 20 28 C27 26, 32 21, 32 14 Z" fill={innerColor} />
        <path d="M5 24 C13 22, 19 24, 20 30 C13 31, 7 29, 5 24 Z" fill={petalColor} />
        <path d="M35 24 C27 22, 21 24, 20 30 C27 31, 33 29, 35 24 Z" fill={petalColor} />
        <circle cx="20" cy="24" r="4" fill={centerColor} />
      </svg>
    );
  }
  if (variant === 'daisy') {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
          <ellipse
            key={deg}
            cx="20"
            cy="10"
            rx="4.2"
            ry="7.5"
            fill={deg % 90 === 0 ? petalColor : innerColor}
            transform={`rotate(${deg} 20 20)`}
          />
        ))}
        <circle cx="20" cy="20" r="5.5" fill={centerColor} />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      {[0, 72, 144, 216, 288].map((deg) => (
        <circle
          key={deg}
          cx="20"
          cy="11"
          r="7.2"
          fill={petalColor}
          transform={`rotate(${deg} 20 20)`}
        />
      ))}
      <circle cx="20" cy="20" r="6" fill={innerColor} />
      <circle cx="20" cy="20" r="3.6" fill={centerColor} />
    </svg>
  );
};

export const InvestmentCelebrationOverlay: React.FC<Props> = ({
  boutiqueName,
  targetAmountFCFA,
  celebrationEndsAtMs,
  nowMs,
  messageDismissed,
  onDismissCard,
  onReopenCard,
}) => {
  const remainingText = formatCelebrationRemaining(celebrationEndsAtMs, nowMs);

  const flowers = useMemo<FlowerSpec[]>(() => {
    const items: FlowerSpec[] = [];
    const variants: ('blossom' | 'daisy' | 'lotus')[] = ['blossom', 'daisy', 'lotus'];
    for (let i = 0; i < 18; i += 1) {
      const palette = PALETTES[i % PALETTES.length];
      items.push({
        id: i,
        leftPct: (i * 5.7 + (i % 3) * 1.9) % 94,
        size: 24 + (i % 4) * 7,
        durationSec: 11 + (i % 5) * 2.4,
        delaySec: -(i * 1.15),
        petalColor: palette.petal,
        innerColor: palette.inner,
        centerColor: palette.center,
        variant: variants[i % variants.length],
        swayPx: i % 2 === 0 ? 18 : -18,
      });
    }
    return items;
  }, []);

  if (!remainingText) return null;

  return (
    <>
      <style>{`
        @keyframes btkFlowerFall {
          0% {
            transform: translate3d(0, -12vh, 0) rotate(0deg);
            opacity: 0;
          }
          10% {
            opacity: 0.92;
          }
          50% {
            transform: translate3d(var(--btk-sway, 16px), 48vh, 0) rotate(180deg);
            opacity: 0.9;
          }
          90% {
            opacity: 0.85;
          }
          100% {
            transform: translate3d(0, 108vh, 0) rotate(360deg);
            opacity: 0;
          }
        }
        @keyframes btkGarlandSway {
          0%, 100% {
            transform: rotate(-3deg);
          }
          50% {
            transform: rotate(3deg);
          }
        }
      `}</style>

      {/* Couche de fleurs flottantes persistante pendant 5h (ne bloque jamais les clics) */}
      <div
        className="fixed top-0 right-0 bottom-0 left-0 pointer-events-none overflow-hidden"
        style={{ zIndex: 60 }}
        aria-hidden="true"
      >
        {/* Bouquets d'angle discrets en haut */}
        <div
          className="fixed top-2 left-2 flex items-center gap-1 opacity-90"
          style={{ animation: 'btkGarlandSway 5s ease-in-out infinite' }}
        >
          <FlowerSvg size={34} petalColor="#E85D75" innerColor="#F9A8B8" centerColor="#F6C445" variant="blossom" />
          <FlowerSvg size={26} petalColor="#E6B33E" innerColor="#FCE7A2" centerColor="#B75D19" variant="daisy" />
        </div>
        <div
          className="fixed top-2 right-2 flex items-center gap-1 opacity-90"
          style={{ animation: 'btkGarlandSway 6s ease-in-out infinite reverse' }}
        >
          <FlowerSvg size={26} petalColor="#2BA876" innerColor="#9DE0C3" centerColor="#F6C445" variant="lotus" />
          <FlowerSvg size={34} petalColor="#D96B98" innerColor="#F4BDD3" centerColor="#FFE066" variant="blossom" />
        </div>

        {/* Pluie douce de fleurs */}
        {flowers.map((f) => (
          <div
            key={f.id}
            style={
              {
                position: 'absolute',
                top: 0,
                left: `${f.leftPct}%`,
                '--btk-sway': `${f.swayPx}px`,
                animation: `btkFlowerFall ${f.durationSec}s linear ${f.delaySec}s infinite`,
                willChange: 'transform, opacity',
              } as React.CSSProperties
            }
          >
            <FlowerSvg
              size={f.size}
              petalColor={f.petalColor}
              innerColor={f.innerColor}
              centerColor={f.centerColor}
              variant={f.variant}
            />
          </div>
        ))}
      </div>

      {/* Message de félicitations principal (ou ruban compact si réduit) */}
      {!messageDismissed ? (
        <div
          className="fixed top-0 right-0 bottom-0 left-0 flex items-center justify-center p-4 pointer-events-none"
          style={{ zIndex: 65 }}
          role="dialog"
          aria-modal="false"
          aria-labelledby="btk-celebration-title"
        >
          <div
            className="pointer-events-auto w-full max-w-md rounded-2xl border-2 border-[#E6B33E] bg-white p-6 shadow-2xl text-center space-y-4"
            style={{ backgroundColor: '#FFFDF7' }}
          >
            <div className="flex items-center justify-center gap-2">
              <FlowerSvg size={34} petalColor="#E85D75" innerColor="#F9A8B8" centerColor="#F6C445" variant="blossom" />
              <div className="w-12 h-12 rounded-2xl bg-[#EDF8F2] border border-[#BCE3CE] text-[#218653] flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <FlowerSvg size={34} petalColor="#2BA876" innerColor="#9DE0C3" centerColor="#F6C445" variant="lotus" />
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wide text-[#B7791F] inline-flex items-center gap-1 justify-center">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Somme investie atteinte</span>
              </p>
              <h2
                id="btk-celebration-title"
                className="text-xl sm:text-2xl font-display font-bold text-[#17324D]"
              >
                Félicitations !
              </h2>
              <p className="text-sm text-[#172B3A] leading-relaxed">
                Bravo <strong>{boutiqueName}</strong> ! Vous avez atteint votre somme investie en
                marchandises de{' '}
                <strong className="font-mono text-[#218653]">
                  {formatFCFA(targetAmountFCFA)}
                </strong>
                . Continuez sur cette belle lancée !
              </p>
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#EDD4A2] bg-[#FDF7EC] px-3 py-1.5 text-xs font-semibold text-[#8C5B12]">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>Fleurs &amp; félicitations affichées encore {remainingText}</span>
            </div>

            <button
              type="button"
              onClick={onDismissCard}
              className="w-full py-2.5 px-4 min-h-[44px] rounded-xl bg-[#218653] hover:bg-[#1B6E44] text-white text-sm font-bold transition-colors"
            >
              Continuer à vendre (garder les fleurs)
            </button>
          </div>
        </div>
      ) : (
        <div
          className="fixed bottom-4 left-1/2 pointer-events-none px-3 w-full max-w-md"
          style={{ zIndex: 62, transform: 'translateX(-50%)' }}
        >
          <div className="pointer-events-auto rounded-xl border border-[#E6B33E] bg-[#FFFDF7] px-3.5 py-2.5 shadow-lg flex items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={onReopenCard}
              className="flex items-center gap-2 min-w-0 text-left"
            >
              <FlowerSvg size={22} petalColor="#E85D75" innerColor="#F9A8B8" centerColor="#F6C445" variant="blossom" />
              <div className="min-w-0">
                <p className="text-xs font-display font-bold text-[#17324D] truncate">
                  Félicitations ! Objectif atteint ({formatFCFA(targetAmountFCFA)})
                </p>
                <p className="text-[11px] font-semibold text-[#B7791F] inline-flex items-center gap-1">
                  <Clock className="w-3 h-3 shrink-0" />
                  <span>Fleurs actives encore {remainingText}</span>
                </p>
              </div>
            </button>
            {onReopenCard && (
              <button
                type="button"
                onClick={onReopenCard}
                aria-label="Afficher le message de félicitations"
                className="text-xs font-bold text-[#218653] shrink-0 px-2 py-1 rounded-lg hover:bg-[#EDF8F2]"
              >
                Voir
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
};

import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  ChevronDown,
  Download,
  Loader2,
  Lock,
  Megaphone,
  Menu,
  MessageCircle,
  PackageCheck,
  ShieldCheck,
  Smartphone,
  Store,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { BOUTIKA_HERO_IMAGE, formatFCFA, resolveBoutikaImageUrl } from '../../data/boutikaSeed';
import {
  type GlobalRemoteConfig,
  PlanId,
  type PublicPaymentConfig,
  SubscriptionPlan,
} from '../../types/boutika';
import {
  APP_VERSION,
  type AppReleaseInfo,
  isUpdateAvailable,
  sanitizeUpdateUrl,
} from '../../utils/appVersion';
import {
  derivePublicTariffSummary,
  formatPlanDurationLabel,
  type PublicTariffSummary,
} from '../../utils/publicTariffs';
import {
  buildOwnerWhatsAppUrl,
  OFFICIAL_MAXIT_QR_PATH,
  OFFICIAL_ORANGE_MONEY_CODE,
  OFFICIAL_ORANGE_MONEY_NUMBER,
  OFFICIAL_OWNER_PHONE_DISPLAY,
} from '../../utils/lifetimeLicensePublicKey';
import { getNewYearPromoSnapshot } from '../../utils/newYearPromo';
import { BoutikaLogo } from './BoutikaLogo';

export interface PublicAutoUpdateBanner {
  version: string;
  status: 'preparing' | 'downloading' | 'reloading' | 'ready' | 'completed';
  mode: 'pwa' | 'apk';
  message: string;
  downloadUrl: string | null;
  releaseNotes?: string;
  canReturnToShop: boolean;
}

interface Props {
  plans: SubscriptionPlan[];
  globalRemoteConfig?: GlobalRemoteConfig | null;
  publicPaymentConfig?: PublicPaymentConfig | null;
  onStartAuth: (mode: 'register' | 'login', planId?: PlanId) => void;
  onEnterMerchantSpace: () => void;
  onSecurityBadgeClick?: () => void;
  appRelease?: AppReleaseInfo | null;
  currentAppVersion?: string;
  onTriggerPublicUpdate?: (release: AppReleaseInfo) => void;
  pendingUpdate?: PublicAutoUpdateBanner | null;
  onRetryApkDownload?: () => void;
  onReturnToShopAfterUpdate?: () => void;
  onDismissUpdateBanner?: () => void;
}

function buildActiveOperatorsSummary(
  _paymentConfig?: PublicPaymentConfig | null,
  promo?: ReturnType<typeof getNewYearPromoSnapshot>,
): {
  headline: string;
  subline: string;
  faqDetails: string;
} {
  const effectivePrice = promo?.effectivePriceFCFA ?? 3000;
  const effectiveCode = promo?.orangeMoneyUssdCode ?? OFFICIAL_ORANGE_MONEY_CODE;
  const promoNote = promo?.active
    ? ` (${formatFCFA(effectivePrice)} au lieu de ${formatFCFA(promo.originalPriceFCFA)} — Offre Nouvel An 2027 -${promo.discountPercent} %, jusqu’au ${promo.endDateLabel}, ${promo.maxSlots} premiers inscrits et payeurs)`
    : '';
  return {
    headline: 'Orange Money · Max it',
    subline: `N° ${OFFICIAL_ORANGE_MONEY_NUMBER} · ${effectiveCode}`,
    faqDetails: `Réglez votre accès à vie en un seul paiement de ${formatFCFA(effectivePrice)}${promoNote} par Orange Money (${OFFICIAL_ORANGE_MONEY_NUMBER} / ${effectiveCode}) ou en scannant le QR code Max it Burkina officiel. Envoyez votre référence sur WhatsApp (${OFFICIAL_OWNER_PHONE_DISPLAY}) pour recevoir votre code d’activation personnel.`,
  };
}

function buildFaqItems(
  _summary: PublicTariffSummary,
  operatorsSummary: ReturnType<typeof buildActiveOperatorsSummary>,
  promo?: ReturnType<typeof getNewYearPromoSnapshot>,
) {
  const effectivePrice = promo?.effectivePriceFCFA ?? 3000;
  const promoText = promo?.active
    ? ` (${formatFCFA(effectivePrice)} au lieu de ${formatFCFA(promo.originalPriceFCFA)} grâce à l’offre Nouvel An 2027 -${promo.discountPercent} %, valable jusqu’au ${promo.endDateLabel} pour les ${promo.maxSlots} premiers inscrits et payeurs)`
    : '';
  return [
    {
      q: 'Puis-je tester BOUTIKA-Pro gratuitement avant de payer ?',
      a: `Oui. Dès votre inscription locale (nom, boutique, téléphone, ville et code PIN), un essai gratuit de 48 heures s’active automatiquement sans compte Google ni serveur Cloud. Ensuite, débloquez l’accès à vie en un seul paiement unique de ${formatFCFA(effectivePrice)}${promoText}.`,
    },
    {
      q: 'Y a-t-il un abonnement mensuel ou un renouvellement automatique ?',
      a: `Non. BOUTIKA-Pro fonctionne désormais avec un paiement unique de ${formatFCFA(effectivePrice)}${promoText} pour un accès à vie sur votre appareil — sans prélèvement mensuel ni renouvellement automatique.`,
    },
    {
      q: 'Comment payer par Orange Money ou Max it Burkina ?',
      a: operatorsSummary.faqDetails,
    },
    {
      q: 'Que deviennent mes produits et mes ventes après les 48 heures d’essai ?',
      a: 'Toutes vos données commerciales restent conservées en sécurité sur votre appareil. Vous pouvez toujours consulter vos produits, ventes, bilans et exporter votre sauvegarde chiffrée (.boutika).',
    },
    {
      q: 'Dois-je avoir Internet ou un compte Google pour utiliser BOUTIKA-Pro ?',
      a: 'Non. L’inscription, la connexion par code PIN, les ventes, le stock, les crédits clients, les dépenses, les bilans et l’activation par code fonctionnent 100 % hors ligne sur votre téléphone.',
    },
  ];
}

export const PublicLanding: React.FC<Props> = ({
  plans,
  globalRemoteConfig = null,
  publicPaymentConfig = null,
  onStartAuth,
  onEnterMerchantSpace,
  onSecurityBadgeClick,
  appRelease = null,
  currentAppVersion = APP_VERSION,
  onTriggerPublicUpdate,
  pendingUpdate,
  onRetryApkDownload,
  onReturnToShopAfterUpdate,
  onDismissUpdateBanner,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [previewTab, setPreviewTab] = useState<'overview' | 'ai' | 'pos'>('overview');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const heroImageSrc = resolveBoutikaImageUrl(BOUTIKA_HERO_IMAGE);
  const tariffSummary = derivePublicTariffSummary(plans);
  const newYearPromo = getNewYearPromoSnapshot();
  const operatorsSummary = buildActiveOperatorsSummary(publicPaymentConfig, newYearPromo);
  const faqItems = buildFaqItems(tariffSummary, operatorsSummary, newYearPromo);
  const liveWelcomeMessage = globalRemoteConfig?.welcomeMessage?.trim() || '';
  const hasLiveMaintenance = Boolean(globalRemoteConfig?.maintenanceMode);
  const hasLiveAnnouncement = Boolean(
    globalRemoteConfig?.announcementActive &&
      (globalRemoteConfig.announcementTitle?.trim() ||
        globalRemoteConfig.announcementMessage?.trim()),
  );
  const hasPublicReleaseUpdate = Boolean(
    !pendingUpdate &&
      appRelease &&
      isUpdateAvailable(currentAppVersion, appRelease.latestAppVersion),
  );
  const publicSafeApkUrl = sanitizeUpdateUrl(appRelease?.apkDownloadUrl);

  return (
    <div className="min-h-screen bg-[#F1F5F9] text-[#0F2336] overflow-x-hidden">
      {/* A. Barre de navigation (3-zone contract) */}
      <header className="sticky top-0 z-40 bg-white border-b border-[#DCE4ED] shadow-xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-6">
          <div className="flex items-center gap-1.5 whitespace-nowrap shrink-0">
            <a href="#accueil" className="whitespace-nowrap shrink-0">
              <BoutikaLogo />
            </a>
            {onSecurityBadgeClick && (
              <button
                type="button"
                onClick={onSecurityBadgeClick}
                aria-label="Indicateur d’intégrité"
                className="p-1 bg-transparent border-0 text-[#218653] cursor-default focus:outline-none select-none shrink-0"
              >
                <ShieldCheck className="w-4 h-4 pointer-events-none" />
              </button>
            )}
          </div>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-[#5A6B7C]">
            <a href="#accueil" className="hover:text-[#0B1F33] transition-colors whitespace-nowrap shrink-0">
              Accueil
            </a>
            <a href="#fonctionnalites" className="hover:text-[#0B1F33] transition-colors whitespace-nowrap shrink-0">
              Fonctionnalités
            </a>
            <a href="#tarifs" className="hover:text-[#0B1F33] transition-colors whitespace-nowrap shrink-0">
              Tarifs
            </a>
            <a href="#comment-ca-marche" className="hover:text-[#0B1F33] transition-colors whitespace-nowrap shrink-0">
              Comment ça marche
            </a>
            <button
              type="button"
              onClick={() => onStartAuth('login')}
              className="hover:text-[#0B1F33] transition-colors whitespace-nowrap shrink-0"
            >
              Connexion
            </button>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onStartAuth('register', tariffSummary.defaultRegisterPlanId)}
              className="px-2.5 sm:px-4 py-2 sm:py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              <span className="min-[380px]:hidden">Créer</span>
              <span className="hidden min-[380px]:inline">Créer ma boutique</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#DCE4ED] text-[#0B1F33] bg-white shrink-0"
              aria-label="Menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-[#DCE4ED] bg-white px-4 py-4 space-y-1.5 text-sm font-medium">
            <a
              href="#accueil"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2.5 text-[#0F2336] hover:text-[#0B1F33]"
            >
              Accueil
            </a>
            <a
              href="#fonctionnalites"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2.5 text-[#0F2336] hover:text-[#0B1F33]"
            >
              Fonctionnalités
            </a>
            <a
              href="#tarifs"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2.5 text-[#0F2336] hover:text-[#0B1F33]"
            >
              Tarifs
            </a>
            <a
              href="#comment-ca-marche"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2.5 text-[#0F2336] hover:text-[#0B1F33]"
            >
              Comment ça marche
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onStartAuth('login');
              }}
              className="block w-full text-left py-2.5 text-[#1D5CA4] font-semibold"
            >
              Connexion à mon espace
            </button>
            <div className="pt-2 border-t border-[#DCE4ED] space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onEnterMerchantSpace();
                }}
                className="w-full py-2.5 px-3 min-h-[44px] text-xs font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] rounded-xl text-center"
              >
                Ouvrir mon espace Commerçant
              </button>
            </div>
          </div>
        )}
      </header>

      {pendingUpdate && (
        <section
          role="status"
          aria-live="polite"
          className={
            pendingUpdate.status === 'completed' || pendingUpdate.status === 'ready'
              ? 'bg-[#ECF7F1] border-b border-[#B6DFCA] text-[#0F2336]'
              : 'bg-[#EDF4FC] border-b border-[#C1D7EE] text-[#0F2336]'
          }
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="flex items-start gap-3">
              <div
                className={
                  pendingUpdate.status === 'completed' || pendingUpdate.status === 'ready'
                    ? 'w-10 h-10 rounded-xl bg-white border border-[#B6DFCA] text-[#16794B] flex items-center justify-center shrink-0'
                    : 'w-10 h-10 rounded-xl bg-white border border-[#C1D7EE] text-[#1D5CA4] flex items-center justify-center shrink-0'
                }
              >
                {pendingUpdate.status === 'completed' || pendingUpdate.status === 'ready' ? (
                  <Check className="w-5 h-5" />
                ) : (
                  <Loader2 className="w-5 h-5 animate-spin" />
                )}
              </div>
              <div className="space-y-1">
                <p className="text-sm font-display font-bold text-[#0B1F33]">
                  {pendingUpdate.status === 'completed'
                    ? `BOUTIKA-GESTION v${pendingUpdate.version} mise à jour avec succès`
                    : pendingUpdate.status === 'ready'
                      ? `Téléchargement de BOUTIKA-GESTION v${pendingUpdate.version} lancé`
                      : `Mise à jour BOUTIKA-GESTION v${pendingUpdate.version} en cours…`}
                </p>
                <p className="text-xs leading-relaxed text-[#0F2336]">{pendingUpdate.message}</p>
                <p className="text-[11px] font-medium text-[#16794B]">
                  Vos produits, ventes, clients et votre compte local (téléphone + code PIN) restent intacts — aucune réinscription requise.
                </p>
                {pendingUpdate.releaseNotes && pendingUpdate.releaseNotes.trim() && (
                  <p className="text-[11px] text-[#5A6B7C]">
                    Nouveautés : {pendingUpdate.releaseNotes.trim()}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {pendingUpdate.mode === 'apk' &&
                pendingUpdate.downloadUrl &&
                (pendingUpdate.status === 'ready' || pendingUpdate.status === 'downloading') && (
                  <a
                    href={pendingUpdate.downloadUrl}
                    download
                    rel="noopener noreferrer"
                    onClick={() => onRetryApkDownload?.()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-[#1D5CA4] hover:bg-[#1F538C] text-white text-xs font-semibold transition-colors"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>Relancer le téléchargement</span>
                  </a>
                )}
              {pendingUpdate.canReturnToShop &&
                onReturnToShopAfterUpdate &&
                (pendingUpdate.status === 'completed' || pendingUpdate.status === 'ready') && (
                  <button
                    type="button"
                    onClick={onReturnToShopAfterUpdate}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0B1F33] hover:bg-[#1E4163] text-white text-xs font-semibold transition-colors"
                  >
                    <span>Retourner à ma boutique</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                )}
              {onDismissUpdateBanner &&
                (pendingUpdate.status === 'completed' || pendingUpdate.status === 'ready') && (
                  <button
                    type="button"
                    onClick={onDismissUpdateBanner}
                    aria-label="Fermer le bandeau de mise à jour"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#B6DFCA] bg-white text-[#5A6B7C] hover:bg-[#F1F5F9] transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
            </div>
          </div>
        </section>
      )}

      {hasPublicReleaseUpdate && appRelease && (
        <section
          role="region"
          aria-label="Mise à jour disponible"
          className="bg-[#EDF4FC] border-b border-[#C1D7EE] text-[#0F2336]"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-white border border-[#C1D7EE] text-[#1D5CA4] flex items-center justify-center shrink-0">
                <Download className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-display font-bold text-[#0B1F33]">
                  Mise à jour BOUTIKA-GESTION v{appRelease.latestAppVersion} disponible
                </p>
                <p className="text-xs text-[#0F2336]">
                  {appRelease.releaseNotes?.trim()
                    ? appRelease.releaseNotes.trim()
                    : `Nouvelle version publiée par l’administrateur (version actuelle : v${currentAppVersion}).`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onTriggerPublicUpdate ? (
                <button
                  type="button"
                  onClick={() => onTriggerPublicUpdate(appRelease)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#1D5CA4] hover:bg-[#06696D] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>
                    {publicSafeApkUrl
                      ? `Télécharger l’APK v${appRelease.latestAppVersion}`
                      : `Mettre à jour v${appRelease.latestAppVersion}`}
                  </span>
                </button>
              ) : publicSafeApkUrl ? (
                <a
                  href={publicSafeApkUrl}
                  download
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#1D5CA4] hover:bg-[#06696D] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Télécharger l’APK v{appRelease.latestAppVersion}</span>
                </a>
              ) : null}
            </div>
          </div>
        </section>
      )}

      {hasLiveMaintenance && (
        <section
          role="status"
          aria-live="polite"
          className="bg-[#FCF6EA] border-b border-[#EAD3A1] text-[#0F2336]"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#A67617] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="text-xs sm:text-sm font-display font-bold text-[#0B1F33]">
                Maintenance planifiée des services distants
              </p>
              <p className="text-xs text-[#5A6B7C]">
                {globalRemoteConfig?.maintenanceMessage?.trim() ||
                  'Opérations techniques en cours sur les services en ligne. Vos boutiques hors ligne restent fonctionnelles.'}
              </p>
            </div>
          </div>
        </section>
      )}

      {hasLiveAnnouncement && globalRemoteConfig && (
        <section
          role="region"
          aria-label="Annonce officielle"
          className={
            globalRemoteConfig.announcementSeverity === 'critical'
              ? 'bg-[#FDF2F2] border-b border-[#F3BABA] text-[#0F2336]'
              : globalRemoteConfig.announcementSeverity === 'warning'
                ? 'bg-[#FCF6EA] border-b border-[#EAD3A1] text-[#0F2336]'
                : 'bg-[#EDF4FC] border-b border-[#C1D7EE] text-[#0F2336]'
          }
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-start gap-3">
            <Megaphone
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                globalRemoteConfig.announcementSeverity === 'critical'
                  ? 'text-[#C34242]'
                  : globalRemoteConfig.announcementSeverity === 'warning'
                    ? 'text-[#A67617]'
                    : 'text-[#1D5CA4]'
              }`}
            />
            <div className="text-xs sm:text-sm">
              {globalRemoteConfig.announcementTitle?.trim() && (
                <span className="font-display font-bold text-[#0B1F33] mr-2">
                  {globalRemoteConfig.announcementTitle.trim()} —
                </span>
              )}
              <span className="text-[#0F2336]">
                {globalRemoteConfig.announcementMessage?.trim()}
              </span>
            </div>
          </div>
        </section>
      )}

      {newYearPromo.active && (
        <section
          role="region"
          aria-label="Offre Spéciale Nouvel An 2027"
          className="bg-gradient-to-r from-[#090B10] via-[#102847] to-[#090B10] border-b border-[#D4AF37]/60 text-white"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
            <div className="space-y-0.5 text-xs sm:text-sm">
              <p className="font-display font-bold text-[#F3D97A]">
                {newYearPromo.title} · −{newYearPromo.discountPercent} % sur l’accès à vie
              </p>
              <p className="text-[#DCE8F5]">
                <span className="line-through text-[#9DB4CA] mr-1.5">
                  {formatFCFA(newYearPromo.originalPriceFCFA)}
                </span>
                <strong className="text-white font-mono">
                  {formatFCFA(newYearPromo.promoPriceFCFA)}
                </strong>{' '}
                paiement unique · {newYearPromo.eligibilityLabel} · Fin le{' '}
                <strong>{newYearPromo.endDateLabel}</strong> (reste{' '}
                <strong className="font-mono text-[#F3D97A]">{newYearPromo.remainingLabel}</strong>)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onStartAuth('register', tariffSummary.defaultRegisterPlanId)}
              className="px-4 py-2 min-h-[40px] rounded-xl bg-[#D4AF37] hover:bg-[#F3D97A] text-[#090B10] font-bold text-xs shrink-0 transition-colors self-start md:self-auto"
            >
              Profiter de l’offre (−50 %)
            </button>
          </div>
        </section>
      )}

      {/* B. Section principale (Hero) */}
      <section id="accueil" className="bg-[#090B10] text-white border-b border-[#1E2430]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#C6DAEE]">
                <span className="font-semibold text-[#D4AF37]">BOUTIKA-Pro · Version autonome</span>
                <span aria-hidden="true">·</span>
                <span className="text-white font-semibold">100 % hors ligne</span>
                <span aria-hidden="true">·</span>
                <span>Sans compte Google ni Cloud</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-display font-bold tracking-tight leading-[1.1] [text-wrap:balance]">
                Pilotez votre boutique en toute autonomie, sans abonnement mensuel.
              </h1>

              <p className="text-base sm:text-lg text-[#D5E1EC] leading-relaxed max-w-xl">
                Encaissez vite, maîtrisez vos stocks au franc près, suivez vos crédits clients et générez vos bilans PDF quotidiens — essai gratuit 48 h puis <strong>accès à vie à 3 000 F CFA</strong>.
              </p>
              {liveWelcomeMessage && (
                <p className="text-xs sm:text-sm text-[#D4AF37] font-medium max-w-xl">
                  {liveWelcomeMessage}
                </p>
              )}

              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onStartAuth('register', tariffSummary.defaultRegisterPlanId)}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3.5 min-h-[48px] text-sm font-bold text-[#090B10] bg-[#D4AF37] hover:bg-[#c19c2e] rounded-xl transition-colors whitespace-nowrap"
                >
                  <span>Démarrer mon essai gratuit 48 h</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
                <a
                  href={buildOwnerWhatsAppUrl(
                    'Bonjour, je viens de découvrir BOUTIKA-Pro et je souhaite plus d’informations.',
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-5 py-3.5 min-h-[48px] text-sm font-semibold text-white bg-[#16794B] hover:bg-[#12623D] rounded-xl transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>WhatsApp {OFFICIAL_OWNER_PHONE_DISPLAY}</span>
                </a>
                <a
                  href="#tarifs"
                  className="inline-flex items-center justify-center gap-2 px-5 py-3.5 min-h-[48px] text-sm font-semibold text-white border border-[#1D5CA4] hover:bg-[#1D5CA4]/20 rounded-xl transition-colors whitespace-nowrap"
                >
                  <span>Voir l’accès à vie</span>
                </a>
              </div>

              <div className="pt-6 border-t border-[#1E2430] grid grid-cols-1 min-[400px]:grid-cols-3 gap-3 sm:gap-4 text-xs text-[#D5E1EC]">
                <div>
                  <p className="font-mono text-base font-bold text-[#D4AF37] tabular-nums">
                    3 000 F CFA
                  </p>
                  <p className="text-[#9DB4CA] mt-0.5">
                    Accès à vie · Paiement unique
                  </p>
                </div>
                <div>
                  <p className="font-mono text-base font-bold text-white">{operatorsSummary.headline}</p>
                  <p className="text-[#9DB4CA] mt-0.5">{operatorsSummary.subline}</p>
                </div>
                <div>
                  <p className="font-mono text-base font-bold text-[#72D6A3]">Essai 48 h gratuit</p>
                  <p className="text-[#9DB4CA] mt-0.5">Téléphone + code PIN</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[300px] lg:min-h-[440px] rounded-xl overflow-hidden border border-[#25476B] bg-[#102438] relative">
                {!heroImgFailed && heroImageSrc ? (
                  <img
                    src={heroImageSrc}
                    alt="Commerçante utilisant BOUTIKA-GESTION sur tablette dans sa boutique"
                    referrerPolicy="no-referrer"
                    decoding="async"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[300px] lg:min-h-[440px] bg-gradient-to-br from-[#0B1F33] via-[#102438] to-[#0B1A2A] flex flex-col items-center justify-center p-8 pb-28 text-center">
                    <div className="w-16 h-16 rounded-2xl border border-[#1D5CA4] bg-[#0B1F33] flex items-center justify-center mb-3 text-[#7FD4D7]">
                      <Store className="w-8 h-8" />
                    </div>
                    <p className="text-sm font-display font-bold text-white">
                      Tableau de bord BOUTIKA-GESTION
                    </p>
                    <p className="text-xs text-[#9DB4CA] mt-1 max-w-xs">
                      Caisse, stocks, commandes et crédits clients prêts 100 % hors ligne ; assistant IA et synchro cloud dès que vous êtes connecté.
                    </p>
                  </div>
                )}
                <div
                  className="absolute inset-x-0 bottom-0 p-6"
                  style={{ backgroundColor: 'rgba(16, 36, 56, 0.90)' }}
                >
                  <p className="text-xs text-[#7FD4D7] font-semibold">
                    Espace boutique isolé · Numéro + code PIN personnel
                  </p>
                  <p className="text-sm sm:text-base font-medium text-white mt-1">
                    Suivi des ventes, alertes de rupture et assistant conversationnel sur smartphone, tablette ou PC.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* C. Présentation des fonctionnalités */}
      <section id="fonctionnalites" className="bg-white border-b border-[#DCE4ED]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-20 space-y-10">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-semibold text-[#1D5CA4]">Fonctionnalités métier</p>
            <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#0B1F33] [text-wrap:balance]">
              Conçue pour le rythme réel des commerçants, sans complexité technique.
            </h2>
            <p className="text-sm sm:text-base text-[#5A6B7C] leading-relaxed">
              Fini les cahiers perdus et les calculs approximatifs. Chaque vente, dépense et entrée de stock est structurée automatiquement.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            <div className="md:col-span-7 rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-6 sm:p-7 space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[#0B1F33] text-[#7FD4D7] flex items-center justify-center">
                <Bot className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-display font-bold text-[#0B1F33]">
                Assistant commercial en langage naturel
              </h3>
              <p className="text-sm text-[#5A6B7C] leading-relaxed">
                Parlez à BOUTIKA-GESTION comme à un gérant adjoint : « Ajoute 10 pagnes à 12 000 F », « Combien de sacs reste-t-il ? » ou « Fais-moi le bilan de la journée ». L’assistant vérifie toujours vos chiffres réels et demande confirmation avant de modifier votre stock.
              </p>
              <div className="pt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-[#5A6B7C]">
                <span>Français actif</span>
                <span aria-hidden="true">·</span>
                <span>Mooré prévu</span>
                <span aria-hidden="true">·</span>
                <span>Dioula prévu</span>
              </div>
            </div>

            <div className="md:col-span-5 rounded-xl border border-[#DCE4ED] bg-white p-6 sm:p-7 shadow-xs space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[#EDF4FC] text-[#1D5CA4] border border-[#C1D7EE] flex items-center justify-center">
                <PackageCheck className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-display font-bold text-[#0B1F33]">
                Produits, entrées/sorties &amp; alertes
              </h3>
              <p className="text-sm text-[#5A6B7C] leading-relaxed">
                Chaque article possède son prix d’achat, son prix de vente et son seuil d’alerte. Le stock n’est déduit qu’après validation réelle de la vente ou commande.
              </p>
            </div>

            <div className="md:col-span-5 rounded-xl border border-[#DCE4ED] bg-white p-6 sm:p-7 shadow-xs space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[#ECF7F1] text-[#16794B] border border-[#B6DFCA] flex items-center justify-center">
                <Wallet className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-display font-bold text-[#0B1F33]">
                Caisse multi-paiements Burkina Faso
              </h3>
              <p className="text-sm text-[#5A6B7C] leading-relaxed">
                Enregistrez vos encaissements en Espèces, Orange Money, Moov Money ou Carte bancaire avec suivi des remises et annulations tracées.
              </p>
            </div>

            <div className="md:col-span-7 rounded-xl border border-[#25476B] bg-[#0B1F33] text-white p-6 sm:p-7 space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[#102438] text-[#7FD4D7] border border-[#25476B] flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-display font-bold">
                Isolation stricte &amp; contrôle des accès
              </h3>
              <p className="text-sm text-[#D5E1EC] leading-relaxed">
                Chaque boutique dispose d’un identifiant unique. Contrôle d’abonnement actif côté serveur, limitation des appareils simultanés, historique des connexions et déconnexion des autres sessions en un clic.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* D. Aperçu visuel du tableau de bord */}
      <section id="apercu" className="bg-[#F1F5F9] border-b border-[#DCE4ED] py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold text-[#1D5CA4]">Aperçu de l’interface commerçant</p>
              <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#0B1F33]">
                Exemple d’organisation d’une boutique sur BOUTIKA-GESTION
              </h2>
              <p className="text-sm text-[#5A6B7C]">
                À l’inscription, vous choisissez votre numéro et votre code PIN personnel pour ouvrir un espace vierge (0 produit, 0 vente) enregistré directement sur votre appareil.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onStartAuth('register', tariffSummary.defaultRegisterPlanId)}
                className="px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] rounded-xl transition-colors whitespace-nowrap"
              >
                Créer ma boutique vierge
              </button>
              <button
                type="button"
                onClick={() => onStartAuth('login')}
                className="px-4 py-2.5 min-h-[44px] text-sm font-semibold text-[#0B1F33] bg-white border border-[#DCE4ED] hover:bg-[#EDF4FC] rounded-xl transition-colors whitespace-nowrap"
              >
                Connexion commerçant
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[#DCE4ED] bg-white shadow-xs overflow-hidden">
            <div className="bg-[#0B1F33] text-white px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-sm font-display font-bold">Exemple · Boutique connectée</p>
                <p className="text-xs text-[#C6DAEE]">
                  Aperçu illustratif · Votre propre boutique démarre vierge et fonctionne hors ligne
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-[#102438] rounded-xl border border-[#25476B]">
                <button
                  type="button"
                  onClick={() => setPreviewTab('overview')}
                  className={`px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg transition-colors ${
                    previewTab === 'overview' ? 'bg-[#1D5CA4] text-white' : 'text-[#C6DAEE] hover:text-white'
                  }`}
                >
                  Chiffres du jour
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('ai')}
                  className={`px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg transition-colors ${
                    previewTab === 'ai' ? 'bg-[#1D5CA4] text-white' : 'text-[#C6DAEE] hover:text-white'
                  }`}
                >
                  Assistant IA
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('pos')}
                  className={`px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg transition-colors ${
                    previewTab === 'pos' ? 'bg-[#1D5CA4] text-white' : 'text-[#C6DAEE] hover:text-white'
                  }`}
                >
                  Caisse &amp; Stock
                </button>
              </div>
            </div>

            <div className="p-6">
              {previewTab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="p-4 rounded-xl border border-[#DCE4ED] bg-[#F1F5F9]">
                      <p className="text-xs text-[#5A6B7C]">Chiffre d’affaires du jour</p>
                      <p className="text-xl font-display font-bold text-[#0B1F33] font-mono tabular-nums mt-1">
                        45 000 F CFA
                      </p>
                      <p className="text-xs text-[#16794B] font-medium mt-1">2 ventes validées</p>
                    </div>
                    <div className="p-4 rounded-xl border border-[#DCE4ED] bg-[#F1F5F9]">
                      <p className="text-xs text-[#5A6B7C]">Marge brute du jour</p>
                      <p className="text-xl font-display font-bold text-[#16794B] font-mono tabular-nums mt-1">
                        +13 500 F CFA
                      </p>
                      <p className="text-xs text-[#5A6B7C] mt-1">CA 45 000 − Coût d’achat 31 500 F CFA</p>
                    </div>
                    <div className="p-4 rounded-xl border border-[#DCE4ED] bg-[#F1F5F9]">
                      <p className="text-xs text-[#5A6B7C]">Commandes en cours</p>
                      <p className="text-xl font-display font-bold text-[#0B1F33] font-mono tabular-nums mt-1">
                        2
                      </p>
                      <p className="text-xs text-[#5A6B7C] mt-1">1 en préparation · 1 en attente</p>
                    </div>
                    <div className="p-4 rounded-xl border border-[#DCE4ED] bg-[#F1F5F9]">
                      <p className="text-xs text-[#5A6B7C]">Alertes de stock</p>
                      <p className="text-xl font-display font-bold text-[#A67617] font-mono tabular-nums mt-1">
                        2 produits
                      </p>
                      <p className="text-xs text-[#5A6B7C] mt-1">Boubou Brodé, Sac Cabas</p>
                    </div>
                  </div>
                </div>
              )}

              {previewTab === 'ai' && (
                <div className="space-y-3 max-w-2xl">
                  <div className="flex justify-end">
                    <div className="bg-[#0B1F33] text-white text-sm px-4 py-2.5 rounded-xl">
                      « Quels produits sont presque terminés et quelles sont mes ventes aujourd’hui ? »
                    </div>
                  </div>
                  <div className="bg-[#F1F5F9] border border-[#DCE4ED] text-[#0F2336] text-sm px-4 py-3 rounded-xl space-y-2">
                    <p className="font-semibold text-[#0B1F33]">BOUTIKA-GESTION (exemple de réponse sur votre boutique) :</p>
                    <p>
                      Aujourd’hui, vous avez réalisé 2 ventes pour un total de <strong>45 000 F CFA</strong> (30 000 F CFA via Orange Money et 15 000 F CFA via Moov Money).
                    </p>
                    <p>
                      Deux articles sont sous le seuil d’alerte : <strong>Boubou Brodé Royal</strong> (4 restants) et <strong>Sac Cabas Cuir Ouaga</strong> (3 restants).
                    </p>
                  </div>
                </div>
              )}

              {previewTab === 'pos' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                  <div className="p-4 rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] space-y-1">
                    <p className="font-semibold text-[#0B1F33]">Pagne Wax Prestige</p>
                    <p className="text-xs text-[#5A6B7C]">Tissus &amp; Pagnes · 28 en stock</p>
                    <p className="font-mono font-bold text-[#1D5CA4] tabular-nums pt-1">12 000 F CFA</p>
                  </div>
                  <div className="p-4 rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] space-y-1">
                    <p className="font-semibold text-[#0B1F33]">Sac à main Élégance</p>
                    <p className="text-xs text-[#5A6B7C]">Maroquinerie · 6 en stock</p>
                    <p className="font-mono font-bold text-[#1D5CA4] tabular-nums pt-1">15 000 F CFA</p>
                  </div>
                  <div className="p-4 rounded-xl border border-[#EAD3A1] bg-[#FCF6EA] space-y-1">
                    <p className="font-semibold text-[#0B1F33]">Boubou Brodé Royal</p>
                    <p className="text-xs text-[#A67617] font-semibold">Stock faible · 4 restants</p>
                    <p className="font-mono font-bold text-[#1D5CA4] tabular-nums pt-1">28 000 F CFA</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* E. Section des tarifs — Essai gratuit 48h & Accès à vie */}
      <section id="tarifs" className="bg-white border-b border-[#DCE4ED]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-20 space-y-10">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-semibold text-[#1D5CA4]">
              Offre simple &amp; transparente · Zéro abonnement mensuel
            </p>
            <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#090B10] [text-wrap:balance]">
              {newYearPromo.active ? (
                <>
                  Testez gratuitement 48 h, puis activez votre accès à vie à{' '}
                  <span className="text-[#1D5CA4]">
                    {formatFCFA(newYearPromo.promoPriceFCFA)}
                  </span>{' '}
                  <span className="text-lg line-through text-[#94A3B8] font-normal">
                    {formatFCFA(newYearPromo.originalPriceFCFA)}
                  </span>
                  .
                </>
              ) : (
                'Testez gratuitement 48 h, puis activez votre accès à vie à 3 000 F CFA.'
              )}
            </h2>
            <p className="text-sm sm:text-base text-[#5A6B7C]">
              {newYearPromo.active
                ? `${newYearPromo.title} (−${newYearPromo.discountPercent} %) : ${newYearPromo.eligibilityLabel}, valable jusqu’au ${newYearPromo.endDateLabel} (reste ${newYearPromo.remainingLabel}). `
                : ''}
              Un seul paiement unique par Orange Money ou Max it Burkina. Aucun prélèvement mensuel,
              aucun renouvellement automatique et toutes vos données restent sur votre téléphone.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
            {plans.map((plan) => {
              const isHighlighted = Boolean(plan.highlighted) || plan.id === 'lifetime';
              const showPromoPrice = isHighlighted && newYearPromo.active && plan.priceFCFA > 0;
              return (
                <div
                  key={plan.id}
                  className={`rounded-2xl p-6 flex flex-col justify-between border shadow-xs ${
                    isHighlighted
                      ? 'bg-[#090B10] text-white border-[#D4AF37]'
                      : 'bg-white text-[#090B10] border-[#DCE4ED]'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-display font-bold">{plan.name}</h3>
                        {isHighlighted && (
                          <span className="text-xs font-bold text-[#D4AF37]">
                            {showPromoPrice ? `−${newYearPromo.discountPercent} % Nouvel An` : 'Paiement unique'}
                          </span>
                        )}
                      </div>
                      <p className={`text-xs leading-relaxed ${isHighlighted ? 'text-[#C6DAEE]' : 'text-[#5A6B7C]'}`}>
                        {plan.tagline}
                      </p>
                    </div>

                    <div className={`pt-3 border-t ${isHighlighted ? 'border-[#1E2430]' : 'border-[#DCE4ED]'}`}>
                      {showPromoPrice ? (
                        <div className="space-y-1">
                          <div className="flex items-baseline gap-2.5 flex-wrap">
                            <p className="text-2xl font-display font-bold font-mono tabular-nums text-[#D4AF37]">
                              {formatFCFA(newYearPromo.promoPriceFCFA)}
                            </p>
                            <span className="text-sm font-mono line-through text-[#9DB4CA]">
                              {formatFCFA(plan.priceFCFA)}
                            </span>
                          </div>
                          <p className="text-[11px] font-semibold text-[#F3D97A]">
                            {newYearPromo.eligibilityLabel} · jusqu’au {newYearPromo.endDateLabel}
                          </p>
                        </div>
                      ) : (
                        <p className={`text-2xl font-display font-bold font-mono tabular-nums ${isHighlighted ? 'text-[#D4AF37]' : 'text-[#090B10]'}`}>
                          {formatFCFA(plan.priceFCFA)}
                        </p>
                      )}
                      <p className={`text-xs mt-0.5 ${isHighlighted ? 'text-[#C6DAEE]' : 'text-[#5A6B7C]'}`}>
                        {plan.priceFCFA === 0
                          ? '48 heures gratuites à la 1re installation · valable 1 seule fois'
                          : 'Paiement unique · Accès à vie sans abonnement'}
                      </p>
                    </div>

                    <ul className="space-y-2.5 text-xs pt-2">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              isHighlighted ? 'text-[#D4AF37]' : 'text-[#16794B]'
                            }`}
                          />
                          <span className={isHighlighted ? 'text-[#DCE4ED]' : 'text-[#0F2336]'}>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="pt-6">
                    <button
                      type="button"
                      onClick={() => onStartAuth('register', plan.id)}
                      className={`w-full py-2.5 min-h-[44px] text-sm font-bold rounded-xl transition-colors ${
                        isHighlighted
                          ? 'bg-[#D4AF37] hover:bg-[#c19c2e] text-[#090B10]'
                          : 'bg-[#1D5CA4] hover:bg-[#174A85] text-white'
                      }`}
                    >
                      {plan.priceFCFA === 0
                        ? 'Démarrer l’essai gratuit 48 h'
                        : 'Créer ma boutique & activer'}
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Carte Paiement Mobile & QR Max it Burkina */}
            <div className="rounded-2xl p-6 border border-[#DCE4ED] bg-[#F8FAFC] flex flex-col justify-between gap-4 shadow-xs">
              <div className="space-y-3 text-center">
                <p className="text-xs font-bold text-[#1D5CA4]">
                  Paiement officiel · Orange Money &amp; Max it
                </p>
                <div className="rounded-xl bg-white border border-[#DCE4ED] p-3 flex flex-col items-center gap-2">
                  <img
                    src={OFFICIAL_MAXIT_QR_PATH}
                    alt="QR code officiel Max it Burkina Orange Money BOUTIKA-Pro"
                    className="w-44 h-auto rounded-lg object-contain"
                  />
                  <p className="text-xs font-mono font-bold text-[#090B10]">
                    Orange Money : {OFFICIAL_ORANGE_MONEY_NUMBER}
                  </p>
                  <p className="text-[11px] font-mono text-[#1D5CA4]">
                    {OFFICIAL_ORANGE_MONEY_CODE}
                  </p>
                </div>
                <p className="text-[11px] text-[#5A6B7C] leading-relaxed">
                  Ouvrez votre application Max it Burkina, scannez ce QR code et vérifiez le montant
                  avant de confirmer votre paiement.
                </p>
              </div>

              <a
                href={buildOwnerWhatsAppUrl(
                  'Bonjour, je viens de découvrir BOUTIKA-Pro et je souhaite activer mon accès à vie (3 000 F CFA).',
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#16794B] hover:bg-[#12623D] text-white text-xs font-bold transition-colors"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>Écrire sur WhatsApp ({OFFICIAL_OWNER_PHONE_DISPLAY})</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* F. Section des avantages & Comment ça marche */}
      <section id="comment-ca-marche" className="bg-[#F1F5F9] border-b border-[#DCE4ED] py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-semibold text-[#1D5CA4]">Comment ça marche</p>
              <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#0B1F33]">
                Ouvrez votre boutique en 4 étapes claires.
              </h2>
              <p className="text-sm text-[#5A6B7C] leading-relaxed">
                Un parcours pensé pour aller vite sur téléphone Android comme sur ordinateur, avec validation fiable du paiement avant ouverture de l’espace privé.
              </p>
              <div className="pt-2 space-y-3 text-sm text-[#0F2336]">
                <div className="flex items-center gap-2.5">
                  <Smartphone className="w-4 h-4 text-[#1D5CA4] shrink-0" />
                  <span>Ergonomie tactile pensée pour les smartphones des gérants</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <TrendingUp className="w-4 h-4 text-[#16794B] shrink-0" />
                  <span>Calcul automatique du bénéfice estimé et des alertes stock</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                {
                  step: '01. Téléphone & code PIN',
                  desc: 'Renseignez votre identité (nom, téléphone, ville) et choisissez votre code PIN personnel — sans compte Google ni Internet requis.',
                },
                {
                  step: '02. Choisir votre formule',
                  desc: tariffSummary.trialAvailable
                    ? `Démarrez avec ${tariffSummary.trialDays} jours gratuits (${tariffSummary.trialMaxDailySales} ventes/jour) ou choisissez dès ${tariffSummary.entryPaidPriceFormatted}.`
                    : `Choisissez directement la formule adaptée à votre boutique dès ${tariffSummary.entryPaidPriceFormatted}.`,
                },
                {
                  step: '03. Créer votre boutique vierge',
                  desc: 'Votre espace s’ouvre vierge (0 produit, 0 vente), prêt pour enregistrer vos articles réels.',
                },
                {
                  step: '04. Sauvegarde chiffrée (.boutika)',
                  desc: 'Vos données restent privées sur votre appareil et peuvent être exportées à tout moment dans un fichier .boutika protégé par mot de passe.',
                },
              ].map((item) => (
                <div key={item.step} className="rounded-xl border border-[#DCE4ED] bg-white shadow-xs p-5 space-y-2">
                  <h3 className="text-sm font-display font-bold text-[#0B1F33]">{item.step}</h3>
                  <p className="text-xs text-[#5A6B7C] leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* G. Questions fréquentes */}
      <section className="bg-white">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-16 lg:py-20 space-y-8">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#1D5CA4]">Questions fréquentes</p>
            <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#0B1F33]">
              Tout savoir avant de démarrer
            </h2>
          </div>

          <div className="divide-y divide-[#DCE4ED] border-y border-[#DCE4ED]">
            {faqItems.map((item, idx) => {
              const open = openFaq === idx;
              return (
                <div key={item.q} className="py-4">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(open ? null : idx)}
                    className="w-full min-h-[44px] flex items-center justify-between gap-4 text-left py-1"
                  >
                    <span className="text-sm sm:text-base font-semibold text-[#0B1F33]">{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#5A6B7C] shrink-0 transition-transform ${
                        open ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {open && (
                    <p className="pt-2.5 text-sm text-[#5A6B7C] leading-relaxed">{item.a}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* H. Pied de page */}
      <footer className="bg-[#090B10] text-[#D5E1EC] border-t border-[#1E2430]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-5 space-y-3">
            <BoutikaLogo dark />
            <p className="text-xs text-[#C6DAEE] leading-relaxed max-w-sm">
              Application autonome de gestion commerciale conçue pour les commerçants du Burkina Faso et d’Afrique francophone — sans compte Google ni serveur Cloud.
            </p>
          </div>

          <div className="md:col-span-3 space-y-2 text-xs">
            <p className="font-semibold text-white">Navigation</p>
            <div className="space-y-1.5 text-[#C6DAEE]">
              <a href="#accueil" className="block hover:text-white">Accueil</a>
              <a href="#fonctionnalites" className="block hover:text-white">Fonctionnalités</a>
              <a href="#tarifs" className="block hover:text-white">Accès à vie</a>
              <a href="#comment-ca-marche" className="block hover:text-white">Comment ça marche</a>
            </div>
          </div>

          <div className="md:col-span-4 space-y-2 text-xs">
            <p className="font-semibold text-white">Accès rapides</p>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={onEnterMerchantSpace}
                className="block text-left text-[#D4AF37] hover:text-white font-medium"
              >
                Ouvrir mon espace Commerçant
              </button>
              <button
                type="button"
                onClick={() => onStartAuth('login')}
                className="block text-left text-[#C6DAEE] hover:text-white font-medium"
              >
                Connexion (téléphone + code PIN)
              </button>
              <a
                href={buildOwnerWhatsAppUrl(
                  'Bonjour, je viens de découvrir BOUTIKA-Pro et j’ai une question.',
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[#72D6A3] hover:text-white font-medium"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp {OFFICIAL_OWNER_PHONE_DISPLAY}</span>
              </a>
            </div>
          </div>
        </div>

        <div className="border-t border-[#1E2430]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#9DB4CA]">
            <span>© 2026 BOUTIKA-Pro · Tous droits réservés</span>
            <span>Ouagadougou, Burkina Faso · Paiement unique 3 000 F CFA</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

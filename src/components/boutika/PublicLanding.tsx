import React, { useState } from 'react';
import {
  ArrowRight,
  Bot,
  Check,
  ChevronDown,
  Download,
  Loader2,
  Lock,
  Menu,
  PackageCheck,
  ShieldCheck,
  Smartphone,
  Store,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { BOUTIKA_HERO_IMAGE, formatFCFA, resolveBoutikaImageUrl } from '../../data/boutikaSeed';
import { PlanId, SubscriptionPlan } from '../../types/boutika';
import {
  APP_VERSION,
  type AppReleaseInfo,
  isUpdateAvailable,
  sanitizeUpdateUrl,
} from '../../utils/appVersion';
import { derivePublicTariffSummary, type PublicTariffSummary } from '../../utils/publicTariffs';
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

function buildFaqItems(summary: PublicTariffSummary) {
  return [
    {
      q: 'Puis-je tester BOUTIKA-GESTION gratuitement avant de payer ?',
      a: summary.trialAvailable
        ? `Oui. L’Essai Gratuit vous donne accès à votre boutique pendant ${summary.trialDays} jours (limité à ${summary.trialMaxDailySales} ventes par jour) pour tester en conditions réelles. Ensuite, passez à une formule mensuelle dès ${summary.entryPaidPriceFormatted}.`
        : `L’accès démarre avec nos formules d’abonnement dès ${summary.entryPaidPriceFormatted}. Consultez les tarifs ci-dessus pour choisir la formule adaptée à votre boutique.`,
    },
    {
      q: 'Comment fonctionnent les paiements Orange Money et Moov Money ?',
      a: 'Lors de la souscription ou du renouvellement, le commerçant règle via Orange Money, Moov Money ou un agrégateur compatible UEMOA. La validation finale dépend exclusivement d’une confirmation serveur vérifiée (jamais d’une simple capture d’écran).',
    },
    {
      q: 'Que deviennent mes produits et mes ventes si mon abonnement expire ?',
      a: 'Toutes les données de votre boutique sont conservées en sécurité. L’accès au tableau de bord est simplement bloqué jusqu’au renouvellement de votre formule.',
    },
    {
      q: 'L’assistant IA fonctionne-t-il en mooré et en dioula ?',
      a: 'La première version est entièrement conçue en français simple et naturel. L’architecture prévoit l’ajout progressif des commandes vocales et textuelles en mooré et en dioula pour accompagner un maximum de commerçants.',
    },
    {
      q: 'Un autre commerçant peut-il voir les chiffres de ma boutique ?',
      a: 'Non. Chaque boutique dispose d’un identifiant unique et d’une isolation stricte au niveau de la base de données. Même en modifiant une URL, aucun utilisateur ne peut consulter les données d’une autre boutique.',
    },
  ];
}

export const PublicLanding: React.FC<Props> = ({
  plans,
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
  const faqItems = buildFaqItems(tariffSummary);
  const hasPublicReleaseUpdate = Boolean(
    !pendingUpdate &&
      appRelease &&
      isUpdateAvailable(currentAppVersion, appRelease.latestAppVersion),
  );
  const publicSafeApkUrl = sanitizeUpdateUrl(appRelease?.apkDownloadUrl);

  return (
    <div className="min-h-screen bg-[#F4F7FA] text-[#172B3A] overflow-x-hidden">
      {/* A. Barre de navigation (3-zone contract) */}
      <header className="sticky top-0 z-40 bg-white border-b border-[#E1E8EF] shadow-xs">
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

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-[#617282]">
            <a href="#accueil" className="hover:text-[#17324D] transition-colors whitespace-nowrap shrink-0">
              Accueil
            </a>
            <a href="#fonctionnalites" className="hover:text-[#17324D] transition-colors whitespace-nowrap shrink-0">
              Fonctionnalités
            </a>
            <a href="#tarifs" className="hover:text-[#17324D] transition-colors whitespace-nowrap shrink-0">
              Tarifs
            </a>
            <a href="#comment-ca-marche" className="hover:text-[#17324D] transition-colors whitespace-nowrap shrink-0">
              Comment ça marche
            </a>
            <button
              type="button"
              onClick={() => onStartAuth('login')}
              className="hover:text-[#17324D] transition-colors whitespace-nowrap shrink-0"
            >
              Connexion
            </button>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onStartAuth('register', tariffSummary.defaultRegisterPlanId)}
              className="px-2.5 sm:px-4 py-2 sm:py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              <span className="min-[380px]:hidden">Créer</span>
              <span className="hidden min-[380px]:inline">Créer ma boutique</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#E1E8EF] text-[#17324D] bg-white shrink-0"
              aria-label="Menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-[#E1E8EF] bg-white px-4 py-4 space-y-1.5 text-sm font-medium">
            <a
              href="#accueil"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2.5 text-[#172B3A] hover:text-[#17324D]"
            >
              Accueil
            </a>
            <a
              href="#fonctionnalites"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2.5 text-[#172B3A] hover:text-[#17324D]"
            >
              Fonctionnalités
            </a>
            <a
              href="#tarifs"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2.5 text-[#172B3A] hover:text-[#17324D]"
            >
              Tarifs
            </a>
            <a
              href="#comment-ca-marche"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2.5 text-[#172B3A] hover:text-[#17324D]"
            >
              Comment ça marche
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onStartAuth('login');
              }}
              className="block w-full text-left py-2.5 text-[#2864A5] font-semibold"
            >
              Connexion à mon espace
            </button>
            <div className="pt-2 border-t border-[#E1E8EF] space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onEnterMerchantSpace();
                }}
                className="w-full py-2.5 px-3 min-h-[44px] text-xs font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] rounded-xl text-center"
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
              ? 'bg-[#EDF8F2] border-b border-[#BCE3CE] text-[#172B3A]'
              : 'bg-[#EEF5FC] border-b border-[#C4D9EE] text-[#172B3A]'
          }
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="flex items-start gap-3">
              <div
                className={
                  pendingUpdate.status === 'completed' || pendingUpdate.status === 'ready'
                    ? 'w-10 h-10 rounded-xl bg-white border border-[#BCE3CE] text-[#218653] flex items-center justify-center shrink-0'
                    : 'w-10 h-10 rounded-xl bg-white border border-[#C4D9EE] text-[#2864A5] flex items-center justify-center shrink-0'
                }
              >
                {pendingUpdate.status === 'completed' || pendingUpdate.status === 'ready' ? (
                  <Check className="w-5 h-5" />
                ) : (
                  <Loader2 className="w-5 h-5 animate-spin" />
                )}
              </div>
              <div className="space-y-1">
                <p className="text-sm font-display font-bold text-[#17324D]">
                  {pendingUpdate.status === 'completed'
                    ? `BOUTIKA-GESTION v${pendingUpdate.version} mise à jour avec succès`
                    : pendingUpdate.status === 'ready'
                      ? `Téléchargement de BOUTIKA-GESTION v${pendingUpdate.version} lancé`
                      : `Mise à jour BOUTIKA-GESTION v${pendingUpdate.version} en cours…`}
                </p>
                <p className="text-xs leading-relaxed text-[#172B3A]">{pendingUpdate.message}</p>
                <p className="text-[11px] font-medium text-[#218653]">
                  Vos produits, ventes, clients et votre compte local (téléphone + code PIN) restent intacts — aucune réinscription requise.
                </p>
                {pendingUpdate.releaseNotes && pendingUpdate.releaseNotes.trim() && (
                  <p className="text-[11px] text-[#617282]">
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
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-[#2864A5] hover:bg-[#1F538C] text-white text-xs font-semibold transition-colors"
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
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#17324D] hover:bg-[#1E4163] text-white text-xs font-semibold transition-colors"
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
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#BCE3CE] bg-white text-[#617282] hover:bg-[#F4F7FA] transition-colors"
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
          className="bg-[#EEF5FC] border-b border-[#C4D9EE] text-[#172B3A]"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-white border border-[#C4D9EE] text-[#2864A5] flex items-center justify-center shrink-0">
                <Download className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-display font-bold text-[#17324D]">
                  Mise à jour BOUTIKA-GESTION v{appRelease.latestAppVersion} disponible
                </p>
                <p className="text-xs text-[#172B3A]">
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
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#087E83] hover:bg-[#06696D] text-white text-xs font-semibold transition-colors whitespace-nowrap"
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
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#087E83] hover:bg-[#06696D] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Télécharger l’APK v{appRelease.latestAppVersion}</span>
                </a>
              ) : null}
            </div>
          </div>
        </section>
      )}

      {/* B. Section principale (Hero) */}
      <section id="accueil" className="bg-[#17324D] text-white border-b border-[#25476B]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#C6DAEE]">
                <span className="font-semibold text-white">Burkina Faso &amp; Espace UEMOA</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#7FD4D7] font-semibold">Gestion commerciale hors ligne</span>
                <span aria-hidden="true">·</span>
                <span>Devise F CFA</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-display font-bold tracking-tight leading-[1.1] [text-wrap:balance]">
                Pilotez votre boutique avec la rigueur d’une grande enseigne.
              </h1>

              <p className="text-base sm:text-lg text-[#D5E1EC] leading-relaxed max-w-xl">
                Encaissez vite, maîtrisez vos stocks au franc près, suivez vos crédits clients et recevez vos bilans PDF quotidiens — accompagné par BOUTIKA-GESTION.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onStartAuth('register', tariffSummary.defaultRegisterPlanId)}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3.5 min-h-[48px] text-sm font-semibold text-white bg-[#087E83] hover:bg-[#06696D] rounded-xl transition-colors whitespace-nowrap"
                >
                  <span>
                    {tariffSummary.trialAvailable
                      ? `Créer ma boutique (Essai ${tariffSummary.trialDays} jours)`
                      : 'Créer ma boutique'}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
                <a
                  href="#tarifs"
                  className="inline-flex items-center justify-center gap-2 px-5 py-3.5 min-h-[48px] text-sm font-semibold text-white border border-[#3E648B] hover:border-[#7FD4D7] hover:text-[#7FD4D7] rounded-xl transition-colors whitespace-nowrap"
                >
                  <span>Comparer les formules</span>
                </a>
              </div>

              <div className="pt-6 border-t border-[#25476B] grid grid-cols-1 min-[400px]:grid-cols-3 gap-3 sm:gap-4 text-xs text-[#D5E1EC]">
                <div>
                  <p className="font-mono text-base font-bold text-white tabular-nums">
                    {tariffSummary.entryPaidPriceFormatted}
                  </p>
                  <p className="text-[#9DB4CA] mt-0.5">
                    {tariffSummary.entryPaidPlan?.name || 'Formule Standard'} /{' '}
                    {tariffSummary.entryPaidPlan?.durationDays || 30} j
                  </p>
                </div>
                <div>
                  <p className="font-mono text-base font-bold text-[#7FD4D7]">Orange · Moov</p>
                  <p className="text-[#9DB4CA] mt-0.5">Paiement mobile intégré</p>
                </div>
                <div>
                  <p className="font-mono text-base font-bold text-[#72D6A3]">Mode 100 % local</p>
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
                  <div className="w-full h-full min-h-[300px] lg:min-h-[440px] bg-gradient-to-br from-[#17324D] via-[#102438] to-[#0B1A2A] flex flex-col items-center justify-center p-8 pb-28 text-center">
                    <div className="w-16 h-16 rounded-2xl border border-[#2864A5] bg-[#17324D] flex items-center justify-center mb-3 text-[#7FD4D7]">
                      <Store className="w-8 h-8" />
                    </div>
                    <p className="text-sm font-display font-bold text-white">
                      Tableau de bord BOUTIKA-GESTION
                    </p>
                    <p className="text-xs text-[#9DB4CA] mt-1 max-w-xs">
                      Caisse, stocks, crédits clients et assistant commercial prêts 100 % hors ligne.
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
      <section id="fonctionnalites" className="bg-white border-b border-[#E1E8EF]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-20 space-y-10">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-semibold text-[#087E83]">Fonctionnalités métier</p>
            <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#17324D] [text-wrap:balance]">
              Conçue pour le rythme réel des commerçants, sans complexité technique.
            </h2>
            <p className="text-sm sm:text-base text-[#617282] leading-relaxed">
              Fini les cahiers perdus et les calculs approximatifs. Chaque vente, dépense et entrée de stock est structurée automatiquement.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            <div className="md:col-span-7 rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-6 sm:p-7 space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[#17324D] text-[#7FD4D7] flex items-center justify-center">
                <Bot className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-display font-bold text-[#17324D]">
                Assistant commercial en langage naturel
              </h3>
              <p className="text-sm text-[#617282] leading-relaxed">
                Parlez à BOUTIKA-GESTION comme à un gérant adjoint : « Ajoute 10 pagnes à 12 000 F », « Combien de sacs reste-t-il ? » ou « Fais-moi le bilan de la journée ». L’assistant vérifie toujours vos chiffres réels et demande confirmation avant de modifier votre stock.
              </p>
              <div className="pt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-[#617282]">
                <span>Français actif</span>
                <span aria-hidden="true">·</span>
                <span>Mooré prévu</span>
                <span aria-hidden="true">·</span>
                <span>Dioula prévu</span>
              </div>
            </div>

            <div className="md:col-span-5 rounded-xl border border-[#E1E8EF] bg-white p-6 sm:p-7 shadow-xs space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[#EEF5FC] text-[#2864A5] border border-[#C4D9EE] flex items-center justify-center">
                <PackageCheck className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-display font-bold text-[#17324D]">
                Produits, entrées/sorties &amp; alertes
              </h3>
              <p className="text-sm text-[#617282] leading-relaxed">
                Chaque article possède son prix d’achat, son prix de vente et son seuil d’alerte. Le stock n’est déduit qu’après validation réelle de la vente ou commande.
              </p>
            </div>

            <div className="md:col-span-5 rounded-xl border border-[#E1E8EF] bg-white p-6 sm:p-7 shadow-xs space-y-4">
              <div className="w-10 h-10 rounded-xl bg-[#EDF8F2] text-[#218653] border border-[#BCE3CE] flex items-center justify-center">
                <Wallet className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-display font-bold text-[#17324D]">
                Caisse multi-paiements Burkina Faso
              </h3>
              <p className="text-sm text-[#617282] leading-relaxed">
                Enregistrez vos encaissements en Espèces, Orange Money, Moov Money ou Carte bancaire avec suivi des remises et annulations tracées.
              </p>
            </div>

            <div className="md:col-span-7 rounded-xl border border-[#25476B] bg-[#17324D] text-white p-6 sm:p-7 space-y-4">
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
      <section id="apercu" className="bg-[#F4F7FA] border-b border-[#E1E8EF] py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold text-[#2864A5]">Aperçu de l’interface commerçant</p>
              <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#17324D]">
                Exemple d’organisation d’une boutique sur BOUTIKA-GESTION
              </h2>
              <p className="text-sm text-[#617282]">
                À l’inscription, vous choisissez votre numéro et votre code PIN personnel pour ouvrir un espace vierge (0 produit, 0 vente) enregistré directement sur votre appareil.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onStartAuth('register', tariffSummary.defaultRegisterPlanId)}
                className="px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] rounded-xl transition-colors whitespace-nowrap"
              >
                Créer ma boutique vierge
              </button>
              <button
                type="button"
                onClick={() => onStartAuth('login')}
                className="px-4 py-2.5 min-h-[44px] text-sm font-semibold text-[#17324D] bg-white border border-[#E1E8EF] hover:bg-[#EEF5FC] rounded-xl transition-colors whitespace-nowrap"
              >
                Connexion commerçant
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[#E1E8EF] bg-white shadow-xs overflow-hidden">
            <div className="bg-[#17324D] text-white px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
                    previewTab === 'overview' ? 'bg-[#087E83] text-white' : 'text-[#C6DAEE] hover:text-white'
                  }`}
                >
                  Chiffres du jour
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('ai')}
                  className={`px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg transition-colors ${
                    previewTab === 'ai' ? 'bg-[#087E83] text-white' : 'text-[#C6DAEE] hover:text-white'
                  }`}
                >
                  Assistant IA
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('pos')}
                  className={`px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg transition-colors ${
                    previewTab === 'pos' ? 'bg-[#087E83] text-white' : 'text-[#C6DAEE] hover:text-white'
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
                    <div className="p-4 rounded-xl border border-[#E1E8EF] bg-[#F4F7FA]">
                      <p className="text-xs text-[#617282]">Chiffre d’affaires du jour</p>
                      <p className="text-xl font-display font-bold text-[#17324D] font-mono tabular-nums mt-1">
                        45 000 F CFA
                      </p>
                      <p className="text-xs text-[#218653] font-medium mt-1">2 ventes validées</p>
                    </div>
                    <div className="p-4 rounded-xl border border-[#E1E8EF] bg-[#F4F7FA]">
                      <p className="text-xs text-[#617282]">Marge brute du jour</p>
                      <p className="text-xl font-display font-bold text-[#218653] font-mono tabular-nums mt-1">
                        +13 500 F CFA
                      </p>
                      <p className="text-xs text-[#617282] mt-1">CA 45 000 − Coût d’achat 31 500 F CFA</p>
                    </div>
                    <div className="p-4 rounded-xl border border-[#E1E8EF] bg-[#F4F7FA]">
                      <p className="text-xs text-[#617282]">Commandes en cours</p>
                      <p className="text-xl font-display font-bold text-[#17324D] font-mono tabular-nums mt-1">
                        2
                      </p>
                      <p className="text-xs text-[#617282] mt-1">1 en préparation · 1 en attente</p>
                    </div>
                    <div className="p-4 rounded-xl border border-[#E1E8EF] bg-[#F4F7FA]">
                      <p className="text-xs text-[#617282]">Alertes de stock</p>
                      <p className="text-xl font-display font-bold text-[#B7791F] font-mono tabular-nums mt-1">
                        2 produits
                      </p>
                      <p className="text-xs text-[#617282] mt-1">Boubou Brodé, Sac Cabas</p>
                    </div>
                  </div>
                </div>
              )}

              {previewTab === 'ai' && (
                <div className="space-y-3 max-w-2xl">
                  <div className="flex justify-end">
                    <div className="bg-[#17324D] text-white text-sm px-4 py-2.5 rounded-xl">
                      « Quels produits sont presque terminés et quelles sont mes ventes aujourd’hui ? »
                    </div>
                  </div>
                  <div className="bg-[#F4F7FA] border border-[#E1E8EF] text-[#172B3A] text-sm px-4 py-3 rounded-xl space-y-2">
                    <p className="font-semibold text-[#17324D]">BOUTIKA-GESTION (exemple de réponse sur votre boutique) :</p>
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
                  <div className="p-4 rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] space-y-1">
                    <p className="font-semibold text-[#17324D]">Pagne Wax Prestige</p>
                    <p className="text-xs text-[#617282]">Tissus &amp; Pagnes · 28 en stock</p>
                    <p className="font-mono font-bold text-[#2864A5] tabular-nums pt-1">12 000 F CFA</p>
                  </div>
                  <div className="p-4 rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] space-y-1">
                    <p className="font-semibold text-[#17324D]">Sac à main Élégance</p>
                    <p className="text-xs text-[#617282]">Maroquinerie · 6 en stock</p>
                    <p className="font-mono font-bold text-[#2864A5] tabular-nums pt-1">15 000 F CFA</p>
                  </div>
                  <div className="p-4 rounded-xl border border-[#EDD4A2] bg-[#FDF7EC] space-y-1">
                    <p className="font-semibold text-[#17324D]">Boubou Brodé Royal</p>
                    <p className="text-xs text-[#B7791F] font-semibold">Stock faible · 4 restants</p>
                    <p className="font-mono font-bold text-[#2864A5] tabular-nums pt-1">28 000 F CFA</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* E. Section des tarifs */}
      <section id="tarifs" className="bg-white border-b border-[#E1E8EF]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-20 space-y-10">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-semibold text-[#087E83]">
              {tariffSummary.trialAvailable
                ? `Abonnements SaaS · Essai gratuit ${tariffSummary.trialDays} jours`
                : `Abonnements SaaS · Dès ${tariffSummary.entryPaidPriceFormatted}`}
            </p>
            <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#17324D] [text-wrap:balance]">
              Des formules transparentes en F CFA, adaptées à chaque taille de boutique.
            </h2>
            <p className="text-sm sm:text-base text-[#617282]">
              {tariffSummary.trialAvailable
                ? `Testez gratuitement pendant ${tariffSummary.trialDays} jours (${tariffSummary.trialMaxDailySales} ventes/jour max), puis activez une formule mensuelle dès ${tariffSummary.entryPaidPriceFormatted}.`
                : `Choisissez une formule mensuelle transparente en F CFA dès ${tariffSummary.entryPaidPriceFormatted}.`}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
            {plans.map((plan) => {
              const isHighlighted = Boolean(plan.highlighted);
              return (
                <div
                  key={plan.id}
                  className={`rounded-xl p-6 flex flex-col justify-between border shadow-xs ${
                    isHighlighted
                      ? 'bg-[#17324D] text-white border-[#087E83]'
                      : 'bg-white text-[#172B3A] border-[#E1E8EF]'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-display font-bold">{plan.name}</h3>
                        {isHighlighted && (
                          <span className="text-xs font-semibold text-[#7FD4D7]">Recommandée</span>
                        )}
                      </div>
                      <p className={`text-xs leading-relaxed ${isHighlighted ? 'text-[#C6DAEE]' : 'text-[#617282]'}`}>
                        {plan.tagline}
                      </p>
                    </div>

                    <div className={`pt-3 border-t ${isHighlighted ? 'border-[#25476B]' : 'border-[#E1E8EF]'}`}>
                      <p className="text-2xl font-display font-bold font-mono tabular-nums">
                        {formatFCFA(plan.priceFCFA)}
                      </p>
                      <p className={`text-xs mt-0.5 ${isHighlighted ? 'text-[#C6DAEE]' : 'text-[#617282]'}`}>
                        {plan.priceFCFA === 0
                          ? plan.dashboardAccess
                            ? `${plan.durationDays} jours gratuits · ${plan.maxDailySales ?? 100} ventes/jour max`
                            : 'Présentation publique uniquement'
                          : `Pour ${plan.durationDays} jours`}
                      </p>
                    </div>

                    <ul className="space-y-2.5 text-xs pt-2">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          {plan.dashboardAccess ? (
                            <Check
                              className={`w-4 h-4 shrink-0 mt-0.5 ${
                                isHighlighted ? 'text-[#7FD4D7]' : 'text-[#218653]'
                              }`}
                            />
                          ) : (
                            <Lock className="w-4 h-4 text-[#617282] shrink-0 mt-0.5" />
                          )}
                          <span className={isHighlighted ? 'text-[#E1E8EF]' : 'text-[#172B3A]'}>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="pt-6">
                    {plan.dashboardAccess ? (
                      <button
                        type="button"
                        onClick={() => onStartAuth('register', plan.id)}
                        className={`w-full py-2.5 min-h-[44px] text-sm font-semibold rounded-xl transition-colors ${
                          isHighlighted
                            ? 'bg-[#087E83] hover:bg-[#06696D] text-white'
                            : 'bg-[#17324D] hover:bg-[#1E4163] text-white'
                        }`}
                      >
                        {plan.priceFCFA === 0
                          ? `Tester ${plan.durationDays} jours gratuits`
                          : `Choisir ${plan.name.replace('Formule ', '')}`}
                      </button>
                    ) : (
                      <a
                        href="#apercu"
                        className="w-full py-2.5 min-h-[44px] text-sm font-semibold rounded-xl border border-[#E1E8EF] text-[#17324D] hover:bg-[#F4F7FA] flex items-center justify-center"
                      >
                        Voir l’aperçu public
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* F. Section des avantages & Comment ça marche */}
      <section id="comment-ca-marche" className="bg-[#F4F7FA] border-b border-[#E1E8EF] py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-semibold text-[#2864A5]">Comment ça marche</p>
              <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#17324D]">
                Ouvrez votre boutique en 4 étapes claires.
              </h2>
              <p className="text-sm text-[#617282] leading-relaxed">
                Un parcours pensé pour aller vite sur téléphone Android comme sur ordinateur, avec validation fiable du paiement avant ouverture de l’espace privé.
              </p>
              <div className="pt-2 space-y-3 text-sm text-[#172B3A]">
                <div className="flex items-center gap-2.5">
                  <Smartphone className="w-4 h-4 text-[#2864A5] shrink-0" />
                  <span>Ergonomie tactile pensée pour les smartphones des gérants</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <TrendingUp className="w-4 h-4 text-[#218653] shrink-0" />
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
                <div key={item.step} className="rounded-xl border border-[#E1E8EF] bg-white shadow-xs p-5 space-y-2">
                  <h3 className="text-sm font-display font-bold text-[#17324D]">{item.step}</h3>
                  <p className="text-xs text-[#617282] leading-relaxed">{item.desc}</p>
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
            <p className="text-xs font-semibold text-[#087E83]">Questions fréquentes</p>
            <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#17324D]">
              Tout savoir avant de démarrer
            </h2>
          </div>

          <div className="divide-y divide-[#E1E8EF] border-y border-[#E1E8EF]">
            {faqItems.map((item, idx) => {
              const open = openFaq === idx;
              return (
                <div key={item.q} className="py-4">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(open ? null : idx)}
                    className="w-full min-h-[44px] flex items-center justify-between gap-4 text-left py-1"
                  >
                    <span className="text-sm sm:text-base font-semibold text-[#17324D]">{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#617282] shrink-0 transition-transform ${
                        open ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {open && (
                    <p className="pt-2.5 text-sm text-[#617282] leading-relaxed">{item.a}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* H. Pied de page */}
      <footer className="bg-[#17324D] text-[#D5E1EC] border-t border-[#25476B]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-5 space-y-3">
            <BoutikaLogo dark />
            <p className="text-xs text-[#C6DAEE] leading-relaxed max-w-sm">
              Plateforme SaaS de gestion commerciale intelligente conçue pour les commerçants du Burkina Faso et d’Afrique francophone.
            </p>
          </div>

          <div className="md:col-span-3 space-y-2 text-xs">
            <p className="font-semibold text-white">Navigation</p>
            <div className="space-y-1.5 text-[#C6DAEE]">
              <a href="#accueil" className="block hover:text-white">Accueil</a>
              <a href="#fonctionnalites" className="block hover:text-white">Fonctionnalités</a>
              <a href="#tarifs" className="block hover:text-white">Tarifs</a>
              <a href="#comment-ca-marche" className="block hover:text-white">Comment ça marche</a>
            </div>
          </div>

          <div className="md:col-span-4 space-y-2 text-xs">
            <p className="font-semibold text-white">Accès rapides</p>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={onEnterMerchantSpace}
                className="block text-left text-[#7FD4D7] hover:text-white font-medium"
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
              <button
                type="button"
                onClick={() => onStartAuth('register', tariffSummary.defaultRegisterPlanId)}
                className="block text-left text-[#D5E1EC] hover:text-white"
              >
                {tariffSummary.trialAvailable
                  ? `Créer ma boutique vierge (Essai ${tariffSummary.trialDays} jours)`
                  : 'Créer ma boutique vierge'}
              </button>
            </div>
          </div>
        </div>

        <div className="border-t border-[#25476B]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#9DB4CA]">
            <span>© 2026 BOUTIKA-GESTION · Tous droits réservés</span>
            <span>Ouagadougou, Burkina Faso · Paiements F CFA</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

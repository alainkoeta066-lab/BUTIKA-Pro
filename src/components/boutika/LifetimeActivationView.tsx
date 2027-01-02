import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Lock,
  MessageCircle,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import type {
  BoutiqueProfile,
  InstallationLicenseSnapshot,
  LifetimePaymentMethod,
  SubscriptionRecord,
} from '../../types/boutika';
import {
  buildOwnerWhatsAppUrl,
  getOfficialOwnerWhatsAppNumber,
  LIFETIME_OFFER_NAME,
  LIFETIME_PRICE_FCFA,
  OFFICIAL_MAXIT_QR_MERCHANT_ID,
  OFFICIAL_MAXIT_QR_PATH,
  OFFICIAL_ORANGE_MONEY_CODE,
  OFFICIAL_ORANGE_MONEY_DISPLAY,
  OFFICIAL_ORANGE_MONEY_NUMBER,
  OFFICIAL_OWNER_PHONE_DISPLAY,
  OFFICIAL_OWNER_PHONE_E164,
} from '../../utils/lifetimeLicensePublicKey';
import { createEncryptedPaymentProofRequest } from '../../services/installationLicense';
import { getNewYearPromoSnapshot } from '../../utils/newYearPromo';
import {
  shareEncryptedProofPdfForWhatsApp,
  type GeneratedEncryptedProofPdf,
} from '../../utils/paymentProofPdf';
import { formatSubscriptionDateTime } from '../../utils/trialLimits';
import { StatusBadge } from './ui/TrustPrimitives';

export interface LifetimeActivationViewProps {
  boutique: BoutiqueProfile;
  subscription: SubscriptionRecord;
  licenseSnapshot: InstallationLicenseSnapshot;
  onRecordOrangeMoneyPayment: (
    reference: string,
    proofFileName?: string | null,
    paymentMethod?: LifetimePaymentMethod,
  ) => Promise<{ ok: boolean; error?: string }>;
  onActivateWithCode: (code: string) => Promise<{ ok: boolean; error?: string }>;
  onCheckRemoteActivation?: () => Promise<{ ok: boolean; error?: string }>;
  onRefreshLicense?: () => Promise<void> | void;
  onExportBackup?: () => void;
}

export const LifetimeActivationView: React.FC<LifetimeActivationViewProps> = ({
  boutique,
  subscription,
  licenseSnapshot,
  onRecordOrangeMoneyPayment,
  onActivateWithCode,
  onCheckRemoteActivation,
  onRefreshLicense,
  onExportBackup,
}) => {
  const pendingMethod: LifetimePaymentMethod =
    licenseSnapshot.pendingPaymentDeclaration?.paymentMethod === 'MAX_IT'
      ? 'MAX_IT'
      : 'ORANGE_MONEY';
  const [activeTab, setActiveTab] = useState<'orange' | 'maxit' | 'code'>('orange');
  const [omRef, setOmRef] = useState(
    pendingMethod === 'ORANGE_MONEY'
      ? licenseSnapshot.pendingPaymentDeclaration?.transactionReference ?? ''
      : '',
  );
  const [proofName, setProofName] = useState<string | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const proofInputRef = useRef<HTMLInputElement | null>(null);
  const [omSubmitting, setOmSubmitting] = useState(false);
  const [omFeedback, setOmFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [maxItRef, setMaxItRef] = useState(
    pendingMethod === 'MAX_IT'
      ? licenseSnapshot.pendingPaymentDeclaration?.transactionReference ?? ''
      : '',
  );
  const [maxItProofName, setMaxItProofName] = useState<string | null>(null);
  const [maxItProofPreview, setMaxItProofPreview] = useState<string | null>(null);
  const maxItProofInputRef = useRef<HTMLInputElement | null>(null);
  const [maxItSubmitting, setMaxItSubmitting] = useState(false);
  const [maxItFeedback, setMaxItFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [activationCodeInput, setActivationCodeInput] = useState('');
  const [codeSubmitting, setCodeSubmitting] = useState(false);
  const [remoteChecking, setRemoteChecking] = useState(false);
  const [codeFeedback, setCodeFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [omProofBusy, setOmProofBusy] = useState(false);
  const [omProofReady, setOmProofReady] = useState<{
    fileName: string;
    requestId: string;
    whatsAppUrl: string;
    message: string;
  } | null>(null);

  const [maxItProofBusy, setMaxItProofBusy] = useState(false);
  const [maxItProofReady, setMaxItProofReady] = useState<{
    fileName: string;
    requestId: string;
    whatsAppUrl: string;
    message: string;
  } | null>(null);
  const proofCacheRef = useRef<Record<string, GeneratedEncryptedProofPdf>>({});

  const [copiedKey, setCopiedKey] = useState<'inst' | 'num' | 'ussd' | null>(null);

  const isLifetime = licenseSnapshot.status === 'lifetime_active';
  const isCloneLocked = licenseSnapshot.status === 'clone_locked';
  const isTrialActive = licenseSnapshot.status === 'trial_active';
  const isTrialExpired = licenseSnapshot.status === 'trial_expired';
  const trialLowTime = isTrialActive && licenseSnapshot.remainingMs > 0 && licenseSnapshot.remainingMs <= 12 * 3600 * 1000;

  const newYearPromo = getNewYearPromoSnapshot();
  const effectivePriceFCFA = newYearPromo.effectivePriceFCFA;
  const effectiveOrangeMoneyCode = newYearPromo.orangeMoneyUssdCode;

  const ownerWhatsAppNumber = getOfficialOwnerWhatsAppNumber();
  const shopLabel = boutique.name?.trim() || 'Ma Boutique';
  const whatsappNewMerchantUrl = buildOwnerWhatsAppUrl(
    newYearPromo.active
      ? `Bonjour, je découvre BOUTIKA-Pro et je souhaite profiter de l’offre Nouvel An 2027 (−${newYearPromo.discountPercent} %, ${formatFCFA(effectivePriceFCFA)} au lieu de ${formatFCFA(LIFETIME_PRICE_FCFA)}, réservée aux ${newYearPromo.maxSlots} premiers inscrits et payeurs). Mon ID installation : ${licenseSnapshot.installationId}.`
      : `Bonjour, je découvre BOUTIKA-Pro et je souhaite obtenir des informations / activer mon accès à vie (${formatFCFA(LIFETIME_PRICE_FCFA)}). Mon ID installation : ${licenseSnapshot.installationId}.`,
    ownerWhatsAppNumber,
  );

  const copyValue = (key: 'inst' | 'num' | 'ussd', text: string) => {
    try {
      void navigator.clipboard?.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Clipboard indisponible sur WebView ancien
    }
  };

  const handleProofFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setOmFeedback({
        ok: false,
        text: 'Le fichier joint est trop volumineux (max. 4 Mo).',
      });
      return;
    }
    setProofName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && file.type.startsWith('image/')) {
        setProofPreview(reader.result);
      } else {
        setProofPreview(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleMaxItProofFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setMaxItFeedback({
        ok: false,
        text: 'Le fichier joint est trop volumineux (max. 4 Mo).',
      });
      return;
    }
    setMaxItProofName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && file.type.startsWith('image/')) {
        setMaxItProofPreview(reader.result);
      } else {
        setMaxItProofPreview(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const getOrCreateLockedProof = async (
    method: LifetimePaymentMethod,
    refValue: string,
    attachedName: string | null,
  ): Promise<{ ok: true; proof: GeneratedEncryptedProofPdf } | { ok: false; error: string }> => {
    const cacheKey = `${method}|${refValue}`;
    const cached = proofCacheRef.current[cacheKey];
    if (cached) {
      return { ok: true, proof: cached };
    }
    const created = await createEncryptedPaymentProofRequest({
      boutiqueId: boutique.id,
      boutiqueName: shopLabel,
      boutiqueCity: boutique.city || '',
      boutiqueLocation: boutique.address || '',
      merchantName: boutique.ownerName || '',
      merchantPhone: boutique.phone || '',
      photoDataUrl: boutique.photoDataUrl ?? null,
      paymentMethod: method,
      reference: refValue,
      proofFileName: attachedName,
      ownerWhatsAppNumber,
    });
    if (!created.ok) {
      return created;
    }
    proofCacheRef.current[cacheKey] = created.proof;
    if (onRefreshLicense) {
      await onRefreshLicense();
    }
    return { ok: true, proof: created.proof };
  };

  const handlePrepareAndShareProof = async (method: LifetimePaymentMethod) => {
    const isMaxIt = method === 'MAX_IT';
    const refValue = (isMaxIt ? maxItRef : omRef).trim();
    const attachedName = isMaxIt ? maxItProofName : proofName;
    const setBusy = isMaxIt ? setMaxItProofBusy : setOmProofBusy;
    const setFeedback = isMaxIt ? setMaxItFeedback : setOmFeedback;
    const setReady = isMaxIt ? setMaxItProofReady : setOmProofReady;

    if (refValue.length < 4) {
      setFeedback({
        ok: false,
        text: `Veuillez d’abord saisir votre référence de paiement ${
          isMaxIt ? 'Max it Burkina' : 'Orange Money'
        } (au moins 4 caractères) avant d’envoyer votre confirmation de paiement.`,
      });
      return;
    }

    setFeedback(null);
    setBusy(true);
    try {
      const prepared = await getOrCreateLockedProof(method, refValue, attachedName);
      if (!prepared.ok) {
        setFeedback({ ok: false, text: prepared.error });
        return;
      }

      const outcome = await shareEncryptedProofPdfForWhatsApp({
        fileName: prepared.proof.fileName,
        wrapperPdfBytes: prepared.proof.wrapperPdfBytes,
        whatsAppMessage: prepared.proof.whatsAppMessage,
        whatsAppUrl: prepared.proof.whatsAppUrl,
      });

      if (outcome.status === 'error') {
        setReady({
          fileName: prepared.proof.fileName,
          requestId: prepared.proof.requestId,
          whatsAppUrl: prepared.proof.whatsAppUrl,
          message: outcome.message,
        });
        setFeedback({ ok: false, text: outcome.message });
        return;
      }

      setReady({
        fileName: prepared.proof.fileName,
        requestId: prepared.proof.requestId,
        whatsAppUrl: outcome.whatsAppUrl,
        message: outcome.message,
      });
      setFeedback({
        ok: true,
        text: outcome.message,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleOmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (omSubmitting) return;
    const refValue = omRef.trim();
    if (refValue.length < 4) {
      setOmFeedback({
        ok: false,
        text: 'Veuillez saisir votre référence Orange Money (au moins 4 caractères).',
      });
      return;
    }
    setOmFeedback(null);
    setOmSubmitting(true);
    try {
      const prepared = await getOrCreateLockedProof('ORANGE_MONEY', refValue, proofName);
      if (prepared.ok) {
        setOmProofReady({
          fileName: prepared.proof.fileName,
          requestId: prepared.proof.requestId,
          whatsAppUrl: prepared.proof.whatsAppUrl,
          message:
            'Votre document sécurisé de paiement est prêt. Envoyez-le sur WhatsApp Business (+226 45 02 30 40) avec le message déjà préparé.',
        });
        setOmFeedback({
          ok: true,
          text: 'Votre paiement Orange Money est enregistré en attente de validation. Appuyez sur « ENVOYER MA PREUVE SUR WHATSAPP » pour envoyer votre document au propriétaire.',
        });
      } else {
        setOmFeedback({ ok: false, text: prepared.error || 'Référence Orange Money invalide.' });
      }
    } finally {
      setOmSubmitting(false);
    }
  };

  const handleMaxItSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (maxItSubmitting) return;
    const refValue = maxItRef.trim();
    if (refValue.length < 4) {
      setMaxItFeedback({
        ok: false,
        text: 'Veuillez saisir votre référence Max it Burkina (au moins 4 caractères).',
      });
      return;
    }
    setMaxItFeedback(null);
    setMaxItSubmitting(true);
    try {
      const prepared = await getOrCreateLockedProof('MAX_IT', refValue, maxItProofName);
      if (prepared.ok) {
        setMaxItProofReady({
          fileName: prepared.proof.fileName,
          requestId: prepared.proof.requestId,
          whatsAppUrl: prepared.proof.whatsAppUrl,
          message:
            'Votre document sécurisé de paiement est prêt. Envoyez-le sur WhatsApp Business (+226 45 02 30 40) avec le message déjà préparé.',
        });
        setMaxItFeedback({
          ok: true,
          text: 'Votre paiement Max it Burkina est enregistré (type MAX_IT) en attente de validation. Appuyez sur « ENVOYER MA PREUVE SUR WHATSAPP » pour envoyer votre document au propriétaire.',
        });
      } else {
        setMaxItFeedback({ ok: false, text: prepared.error || 'Référence Max it Burkina invalide.' });
      }
    } finally {
      setMaxItSubmitting(false);
    }
  };

  const handleCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (codeSubmitting) return;
    setCodeFeedback(null);
    setCodeSubmitting(true);
    try {
      const res = await onActivateWithCode(activationCodeInput);
      if (res.ok) {
        setCodeFeedback({
          ok: true,
          text: 'Félicitations ! Votre ACCÈS À VIE BOUTIKA-Pro est activé définitivement sur cette installation. Aucun abonnement mensuel ni renouvellement ne vous sera demandé.',
        });
        setActivationCodeInput('');
      } else {
        setCodeFeedback({
          ok: false,
          text: res.error || 'Code d’activation invalide ou non lié à cette installation.',
        });
      }
    } finally {
      setCodeSubmitting(false);
    }
  };

  const handleRemoteCheck = async () => {
    if (!onCheckRemoteActivation || remoteChecking) return;
    setCodeFeedback(null);
    setRemoteChecking(true);
    try {
      const res = await onCheckRemoteActivation();
      if (res.ok) {
        setCodeFeedback({
          ok: true,
          text: 'Activation à distance réussie ! Votre licence individuelle signée a été vérifiée et activée sur cette installation.',
        });
      } else {
        setCodeFeedback({
          ok: false,
          text:
            res.error ||
            'Aucune licence signée disponible à distance pour cette installation.',
        });
      }
    } finally {
      setRemoteChecking(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      {/* En-tête officiel : ACTIVER MON ACCÈS À VIE */}
      <section className="rounded-2xl bg-[#090B10] text-white p-6 sm:p-8 shadow-xl border border-[#25476B] relative overflow-hidden">
        <div className="absolute -top-16 -right-16 w-72 h-72 bg-[#1D5CA4]/25 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-16 -left-16 w-56 h-56 bg-[#D4AF37]/15 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#D4AF37]/20 border border-[#D4AF37]/50 text-[#F3D97A] text-xs font-bold uppercase tracking-wider">
              <Award className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{LIFETIME_OFFER_NAME}</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-display font-extrabold tracking-tight text-white">
              ACTIVER MON ACCÈS À VIE
            </h1>

            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="text-3xl sm:text-4xl font-display font-black text-[#D4AF37]">
                {formatFCFA(effectivePriceFCFA)}
              </span>
              {newYearPromo.active && (
                <span className="text-lg sm:text-xl font-mono line-through text-[#9DB4CA]">
                  {formatFCFA(LIFETIME_PRICE_FCFA)}
                </span>
              )}
              <span className="text-sm font-semibold text-white">
                Paiement unique · Licence à vie
              </span>
            </div>

            {newYearPromo.active && (
              <div className="rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/50 px-3.5 py-2.5 text-xs text-[#F8E7A6] space-y-0.5 max-w-xl">
                <p className="font-bold text-[#F3D97A]">
                  {newYearPromo.title} · −{newYearPromo.discountPercent} % (reste{' '}
                  <span className="font-mono">{newYearPromo.remainingLabel}</span>)
                </p>
                <p className="text-[#DCE8F5]">
                  {newYearPromo.eligibilityLabel} · {newYearPromo.termsNote}
                </p>
              </div>
            )}

            <div className="flex flex-wrap gap-2 text-xs text-[#DCE8F5]">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 border border-white/15">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Aucun abonnement mensuel</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 border border-white/15">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Aucun renouvellement automatique</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 border border-white/15">
                <ShieldCheck className="w-3.5 h-3.5 text-[#67E8A8]" />
                <span>100 % autonome hors ligne</span>
              </span>
            </div>
          </div>

          <div className="bg-[#0F172A]/90 rounded-2xl p-5 border border-[#25476B] min-w-[270px] space-y-3 shrink-0">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#9DB4CA] font-medium">Statut licence</span>
              <StatusBadge
                tone={
                  isLifetime
                    ? 'success'
                    : isCloneLocked || isTrialExpired
                      ? 'danger'
                      : 'warning'
                }
              >
                {isLifetime
                  ? 'Actif · À vie'
                  : isCloneLocked
                    ? 'Verrouillé (Copie)'
                    : isTrialActive
                      ? `Essai · ${licenseSnapshot.remainingLabel}`
                      : 'Essai expiré'}
              </StatusBadge>
            </div>

            <div className="space-y-1 text-[11px] text-[#C6DAEE]">
              <div className="flex items-center justify-between gap-2">
                <span>Début d’essai :</span>
                <span className="font-mono text-white">
                  {formatSubscriptionDateTime(
                    licenseSnapshot.trialStartedAt ?? subscription.startDate,
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>{isLifetime ? 'Activé le :' : 'Fin d’essai :'}</span>
                <span className="font-mono text-white">
                  {isLifetime
                    ? formatSubscriptionDateTime(licenseSnapshot.lifetimeActivatedAt)
                    : formatSubscriptionDateTime(
                        licenseSnapshot.trialEndsAt ?? subscription.expirationDate,
                      )}
                </span>
              </div>
              {isTrialActive && (
                <div className="flex items-center justify-between gap-2 pt-1 text-[#F3D97A]">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    Temps restant :
                  </span>
                  <span className="font-mono font-bold">{licenseSnapshot.remainingLabel}</span>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-white/10 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#9DB4CA]">
                <span>ID d’installation</span>
                <button
                  type="button"
                  onClick={() => copyValue('inst', licenseSnapshot.installationId)}
                  className="text-[#D4AF37] hover:underline inline-flex items-center gap-1 font-semibold"
                >
                  {copiedKey === 'inst' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'inst' ? 'Copié' : 'Copier'}</span>
                </button>
              </div>
              <div className="bg-[#090B10] border border-[#25476B] rounded-lg px-2.5 py-1.5 font-mono text-xs text-white select-all truncate">
                {licenseSnapshot.installationId}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Alertes d'état (données toujours conservées) */}
      {isTrialExpired && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 sm:p-5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs sm:text-sm text-amber-950">
            <p className="font-bold">Votre essai gratuit de 48 heures est terminé</p>
            <p className="text-amber-900">
              Rassurez-vous : <strong>aucun produit, vente, dépense ou client n’a été supprimé</strong>. Vous pouvez toujours consulter vos données et exporter une sauvegarde. Activez votre accès à vie ({formatFCFA(effectivePriceFCFA)}) pour reprendre l’enregistrement de nouvelles opérations.
            </p>
          </div>
        </div>
      )}

      {trialLowTime && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3">
          <Clock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <p className="text-xs sm:text-sm text-amber-950">
            <strong>Bientôt la fin de votre essai :</strong> il vous reste{' '}
            <strong>{licenseSnapshot.remainingLabel}</strong>. Pensez à régler les{' '}
            {formatFCFA(effectivePriceFCFA)} par Orange Money ou Max it Burkina pour conserver l’accès continu sans perte de données.
          </p>
        </div>
      )}

      {isCloneLocked && (
        <div className="rounded-xl border border-red-300 bg-red-50 p-4 sm:p-5 flex items-start gap-3">
          <Lock className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs sm:text-sm text-red-950">
            <p className="font-bold">Licence non valide pour cette installation</p>
            <p>{licenseSnapshot.lockReason}</p>
            <p className="text-red-900">
              Vos données commerciales restent intactes sur cet appareil. Contactez le propriétaire au{' '}
              <strong>{OFFICIAL_OWNER_PHONE_DISPLAY}</strong> avec votre ID installation ({licenseSnapshot.installationId}) pour activer ou transférer légitimement votre licence.
            </p>
          </div>
        </div>
      )}

      {isLifetime && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 sm:p-5 flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs sm:text-sm text-emerald-950">
            <p className="font-bold">Licence Accès à Vie active et vérifiée hors ligne</p>
            <p className="text-emerald-900">
              Cette installation ({licenseSnapshot.installationId}) est définitivement activée. Conservez régulièrement une sauvegarde chiffrée (`.boutika`) pour protéger vos données en cas de changement de téléphone.
            </p>
          </div>
        </div>
      )}

      {/* Bandeau WhatsApp 1 clic pour nouveaux commerçants */}
      <div className="rounded-2xl bg-gradient-to-r from-[#090B10] to-[#1D5CA4] text-white p-5 border border-[#25476B] shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#D4AF37]/20 border border-[#D4AF37]/40 text-[#D4AF37] flex items-center justify-center shrink-0">
            <MessageCircle className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <h2 className="text-sm sm:text-base font-display font-bold text-white">
              Nouveau commerçant ou besoin d’un code d’activation ?
            </h2>
            <p className="text-xs text-[#DCE8F5]">
              Contactez directement le propriétaire sur WhatsApp au{' '}
              <strong className="text-[#F3D97A]">{OFFICIAL_OWNER_PHONE_E164}</strong> en 1 clic pour utiliser ou activer BOUTIKA-Pro.
            </p>
          </div>
        </div>
        <a
          href={whatsappNewMerchantUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-xl bg-[#25D366] hover:bg-[#1FB858] text-[#052E16] font-bold text-xs shadow-md transition-colors shrink-0"
        >
          <MessageCircle className="w-4 h-4" />
          <span>WhatsApp 1 clic</span>
        </a>
      </div>

      {/* Déclaration en attente */}
      {licenseSnapshot.pendingPaymentDeclaration && !isLifetime && (
        <div className="rounded-xl border border-[#C6DAEE] bg-[#EFF5FB] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-[#0B1F33] space-y-0.5">
            <p className="font-bold">
              Paiement{' '}
              {licenseSnapshot.pendingPaymentDeclaration.paymentMethod === 'MAX_IT'
                ? 'Max it Burkina'
                : 'Orange Money'}{' '}
              déclaré en attente de validation du propriétaire
            </p>
            <p className="text-[#334155]">
              Référence :{' '}
              <strong className="font-mono">
                {licenseSnapshot.pendingPaymentDeclaration.transactionReference}
              </strong>{' '}
              · Type :{' '}
              <strong className="font-mono">
                {licenseSnapshot.pendingPaymentDeclaration.paymentMethod === 'MAX_IT'
                  ? 'MAX_IT'
                  : 'ORANGE_MONEY'}
              </strong>{' '}
              · Montant : {formatFCFA(licenseSnapshot.pendingPaymentDeclaration.amountFCFA)}
              {licenseSnapshot.pendingPaymentDeclaration.requestId && (
                <>
                  {' '}· ID demande :{' '}
                  <strong className="font-mono">
                    {licenseSnapshot.pendingPaymentDeclaration.requestId}
                  </strong>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('code')}
            className="px-4 py-2 min-h-[40px] rounded-xl bg-[#090B10] text-[#F3D97A] text-xs font-bold hover:bg-[#17324D] transition-colors shrink-0"
          >
            J’ai reçu mon code
          </button>
        </div>
      )}

      {/* Onglets de paiement et d'activation */}
      <div className="rounded-2xl bg-white border border-[#DCE4ED] shadow-sm overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-3 border-b border-[#DCE4ED] bg-[#F8FAFC]">
          <button
            type="button"
            onClick={() => setActiveTab('orange')}
            className={`py-4 px-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 border-b-2 transition-colors min-h-[52px] ${
              activeTab === 'orange'
                ? 'border-[#FF7900] text-[#C2410C] bg-white'
                : 'border-transparent text-[#5A6B7C] hover:text-[#090B10]'
            }`}
          >
            <Smartphone className="w-4 h-4 text-[#FF7900] shrink-0" />
            <span>Option A · Orange Money</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('maxit')}
            className={`py-4 px-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 border-b-2 transition-colors min-h-[52px] ${
              activeTab === 'maxit'
                ? 'border-[#1D5CA4] text-[#1D5CA4] bg-white'
                : 'border-transparent text-[#5A6B7C] hover:text-[#090B10]'
            }`}
          >
            <QrCode className="w-4 h-4 text-[#1D5CA4] shrink-0" />
            <span>Option B · Max it Burkina</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('code')}
            className={`py-4 px-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 border-b-2 transition-colors min-h-[52px] ${
              activeTab === 'code'
                ? 'border-[#D4AF37] text-[#8A6D14] bg-white'
                : 'border-transparent text-[#5A6B7C] hover:text-[#090B10]'
            }`}
          >
            <KeyRound className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span>Activer mon code</span>
          </button>
        </div>

        <div className="p-5 sm:p-8 space-y-6">
          {/* OPTION A : ORANGE MONEY */}
          {activeTab === 'orange' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 space-y-4">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-50 border border-orange-200 text-[#C2410C] font-bold text-xs">
                    <span>OPTION A — ORANGE MONEY</span>
                  </div>
                  <h2 className="text-xl font-display font-bold text-[#090B10]">
                    Payer {formatFCFA(effectivePriceFCFA)} par Orange Money
                  </h2>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl border border-[#DCE4ED] bg-[#F8FAFC] p-3">
                      <p className="text-[#5A6B7C]">Service</p>
                      <p className="font-bold text-[#090B10] mt-0.5">BOUTIKA-Pro</p>
                    </div>
                    <div className="rounded-xl border border-[#DCE4ED] bg-[#F8FAFC] p-3">
                      <p className="text-[#5A6B7C]">Montant exact</p>
                      <p className="font-bold text-[#090B10] mt-0.5">
                        {formatFCFA(effectivePriceFCFA)} (unique)
                        {newYearPromo.active && (
                          <span className="ml-1.5 text-[#94A3B8] line-through font-normal">
                            {formatFCFA(LIFETIME_PRICE_FCFA)}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <ol className="list-decimal list-inside space-y-2 text-xs sm:text-sm text-[#334155] leading-relaxed">
                    <li>
                      Composez le code USSD marchand{' '}
                      <strong className="font-mono text-[#090B10]">{effectiveOrangeMoneyCode}</strong>{' '}
                      ou ouvrez Orange Money.
                    </li>
                    <li>
                      Vérifiez le numéro officiel du propriétaire :{' '}
                      <strong className="font-mono text-[#C2410C]">{OFFICIAL_ORANGE_MONEY_NUMBER}</strong>{' '}
                      ({OFFICIAL_OWNER_PHONE_DISPLAY}).
                    </li>
                    <li>
                      Validez le paiement de <strong>{formatFCFA(effectivePriceFCFA)}</strong>.
                    </li>
                    <li>
                      Notez la référence reçue par SMS, saisissez-la ci-dessous puis appuyez sur{' '}
                      <strong>« J’ai effectué mon paiement »</strong>.
                    </li>
                  </ol>
                </div>

                <div className="lg:col-span-5 rounded-2xl border border-[#DCE4ED] bg-[#090B10] text-white p-5 space-y-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#F3D97A]">
                    Numéro commercial officiel
                  </p>
                  <div className="rounded-xl bg-white/10 border border-white/15 p-3.5 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] text-[#C6DAEE]">Orange Money / Compte marchand</p>
                      <p className="font-mono text-lg font-bold text-white">
                        {OFFICIAL_ORANGE_MONEY_NUMBER}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyValue('num', OFFICIAL_ORANGE_MONEY_NUMBER)}
                      className="px-3 py-2 min-h-[40px] rounded-lg bg-[#D4AF37] text-[#090B10] text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      {copiedKey === 'num' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'num' ? 'Copié' : 'Copier'}</span>
                    </button>
                  </div>

                  <div className="rounded-xl bg-white/10 border border-white/15 p-3.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] text-[#C6DAEE]">Syntaxe USSD directe</p>
                      <p className="font-mono text-sm font-bold text-[#F3D97A] truncate">
                        {effectiveOrangeMoneyCode}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyValue('ussd', effectiveOrangeMoneyCode)}
                      className="px-3 py-2 min-h-[40px] rounded-lg bg-[#1D5CA4] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                    >
                      {copiedKey === 'ussd' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'ussd' ? 'Copié' : 'Copier'}</span>
                    </button>
                  </div>

                  <a
                    href={`tel:${encodeURIComponent(effectiveOrangeMoneyCode)}`}
                    className="w-full py-3 min-h-[44px] rounded-xl bg-[#FF7900] hover:bg-[#EA580C] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>Composer {effectiveOrangeMoneyCode}</span>
                  </a>
                </div>
              </div>

              {/* Confirmation manuelle du paiement */}
              <form
                onSubmit={(e) => void handleOmSubmit(e)}
                className="border-t border-[#DCE4ED] pt-6 space-y-4 max-w-2xl"
              >
                <div className="space-y-1">
                  <h3 className="text-base font-display font-bold text-[#090B10]">
                    Confirmation du paiement (vérification manuelle)
                  </h3>
                  <p className="text-xs text-[#5A6B7C]">
                    Le paiement n’active jamais la licence automatiquement. Le propriétaire vérifie votre référence avant de vous délivrer votre code individuel.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="lifetime-om-ref"
                    className="block text-xs font-semibold text-[#090B10] mb-1"
                  >
                    Référence de transaction *
                  </label>
                  <input
                    id="lifetime-om-ref"
                    type="text"
                    required
                    value={omRef}
                    onChange={(e) => setOmRef(e.target.value)}
                    placeholder="Ex. MP261230.1234.A56789"
                    className="w-full px-4 py-3 min-h-[46px] rounded-xl border border-[#DCE4ED] text-sm font-mono text-[#090B10] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[#090B10]">
                    Preuve de paiement / capture SMS (facultatif)
                  </label>
                  <input
                    ref={proofInputRef}
                    type="file"
                    accept="image/*,.pdf"
                    onChange={handleProofFileChange}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => proofInputRef.current?.click()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] bg-[#F8FAFC] hover:bg-[#EFF5FB] text-xs font-semibold text-[#090B10]"
                    >
                      <Upload className="w-4 h-4 text-[#1D5CA4]" />
                      <span>{proofName ? 'Changer la preuve' : 'Joindre une preuve'}</span>
                    </button>
                    {proofName && (
                      <span className="text-xs text-[#334155] font-medium truncate max-w-[260px]">
                        {proofName}
                      </span>
                    )}
                  </div>
                  {proofPreview && (
                    <img
                      src={proofPreview}
                      alt="Aperçu de la preuve de paiement"
                      className="max-h-40 rounded-xl border border-[#DCE4ED] object-contain bg-[#F8FAFC]"
                    />
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={omSubmitting || omRef.trim().length < 4}
                    className="px-6 py-3 min-h-[46px] rounded-xl bg-[#090B10] hover:bg-[#1D5CA4] text-[#F3D97A] font-bold text-xs uppercase tracking-wider shadow-sm transition-colors disabled:opacity-50"
                  >
                    {omSubmitting ? 'Enregistrement…' : "J'ai effectué mon paiement"}
                  </button>

                  <button
                    type="button"
                    disabled={omProofBusy || omRef.trim().length < 4}
                    onClick={() => void handlePrepareAndShareProof('ORANGE_MONEY')}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] rounded-xl bg-[#25D366] hover:bg-[#1FB858] text-[#052E16] font-bold text-xs uppercase tracking-wider shadow-sm transition-colors disabled:opacity-50"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>
                      {omProofBusy ? 'Préparation de la note…' : 'ENVOYER MA PREUVE SUR WHATSAPP'}
                    </span>
                  </button>
                </div>

                {omProofReady && (
                  <div className="rounded-xl border border-[#25D366]/40 bg-emerald-50/70 p-4 space-y-2.5 text-xs text-[#052E16]">
                    <p className="font-bold">
                      Document de paiement prêt — en attente de votre confirmation d’envoi
                    </p>
                    <p className="text-[#064E3B]">
                      Suivi <strong className="font-mono">{omProofReady.requestId}</strong> · Votre
                      document protégé est prêt. Partagez-le sur WhatsApp Business avec la phrase
                      déjà préparée et confirmez manuellement l’envoi au propriétaire.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={omProofBusy}
                        onClick={() => void handlePrepareAndShareProof('ORANGE_MONEY')}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#090B10] hover:bg-[#1D5CA4] text-[#F3D97A] font-bold disabled:opacity-50"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Partager le document sur WhatsApp</span>
                      </button>
                      <a
                        href={omProofReady.whatsAppUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#25D366] hover:bg-[#1FB858] text-[#052E16] font-bold"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Ouvrir WhatsApp Business (+{ownerWhatsAppNumber})</span>
                      </a>
                    </div>
                  </div>
                )}

                {omFeedback && (
                  <div
                    role="status"
                    className={`rounded-xl border p-4 text-xs leading-relaxed ${
                      omFeedback.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-red-50 border-red-200 text-red-900'
                    }`}
                  >
                    {omFeedback.text}
                  </div>
                )}
              </form>
            </div>
          )}

          {/* OPTION B : MAX IT BURKINA (QR CODE ORIGINAL EXACT) */}
          {activeTab === 'maxit' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                <div className="lg:col-span-6 flex flex-col items-center justify-center bg-[#F8FAFC] border border-[#DCE4ED] rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="bg-white p-3 rounded-2xl shadow-md border border-[#DCE4ED] w-full max-w-[340px]">
                    <img
                      src={OFFICIAL_MAXIT_QR_PATH}
                      alt="QR Code officiel Max it Burkina Orange Money BOUTIKA-Pro"
                      className="w-full h-auto max-h-[420px] object-contain rounded-xl select-none"
                    />
                  </div>

                  {/* Phrase obligatoire sous le QR code */}
                  <p className="text-xs sm:text-sm text-center text-[#090B10] font-medium max-w-sm leading-relaxed">
                    « Ouvrez votre application Max it Burkina, scannez ce QR code et vérifiez le montant avant de confirmer votre paiement. »
                  </p>

                  {/* Numéro à saisir directement sous le QR code */}
                  <div className="w-full max-w-sm rounded-xl bg-[#090B10] text-white p-4 border border-[#D4AF37]/40 space-y-2">
                    <p className="text-[11px] uppercase tracking-wider font-bold text-[#F3D97A] text-center">
                      Numéro Orange Money inscrit sous le QR code
                    </p>
                    <div className="flex items-center justify-between gap-2 bg-white/10 rounded-lg px-3 py-2">
                      <span className="font-mono text-base font-bold text-white">
                        {OFFICIAL_ORANGE_MONEY_NUMBER}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyValue('num', OFFICIAL_ORANGE_MONEY_NUMBER)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#D4AF37] text-[#090B10] text-xs font-bold inline-flex items-center gap-1"
                      >
                        {copiedKey === 'num' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedKey === 'num' ? 'Copié' : 'Copier'}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-[#C6DAEE] text-center font-mono">
                      Code marchand : {OFFICIAL_MAXIT_QR_MERCHANT_ID} · USSD : {OFFICIAL_ORANGE_MONEY_DISPLAY}
                    </p>
                  </div>
                </div>

                <div className="lg:col-span-6 space-y-4">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EFF5FB] border border-[#C6DAEE] text-[#1D5CA4] font-bold text-xs">
                    <span>OPTION B — MAX IT BURKINA</span>
                  </div>
                  <h2 className="text-xl font-display font-bold text-[#090B10]">
                    Payer avec Max it Burkina
                  </h2>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl border border-[#DCE4ED] bg-[#F8FAFC] p-3">
                      <p className="text-[#5A6B7C]">Moyen de paiement</p>
                      <p className="font-bold text-[#090B10] mt-0.5">Max it Burkina (QR)</p>
                    </div>
                    <div className="rounded-xl border border-[#DCE4ED] bg-[#F8FAFC] p-3">
                      <p className="text-[#5A6B7C]">Montant exact</p>
                      <p className="font-bold text-[#090B10] mt-0.5">
                        {formatFCFA(effectivePriceFCFA)} (unique)
                        {newYearPromo.active && (
                          <span className="ml-1.5 text-[#94A3B8] line-through font-normal">
                            {formatFCFA(LIFETIME_PRICE_FCFA)}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <ol className="list-decimal list-inside space-y-2 text-xs sm:text-sm text-[#334155] leading-relaxed">
                    <li>Ouvrez votre application <strong>Max it Burkina</strong>.</li>
                    <li>Sélectionnez <strong>Scanner / Payer par QR code</strong>.</li>
                    <li>Scannez le QR code original affiché ci-contre.</li>
                    <li>
                      Vérifiez impérativement que le montant est de{' '}
                      <strong>{formatFCFA(effectivePriceFCFA)}</strong> avant de confirmer votre paiement.
                    </li>
                    <li>
                      Saisissez votre référence Max it Burkina ci-dessous puis appuyez sur{' '}
                      <strong>« J&apos;ai effectué mon paiement »</strong>.
                    </li>
                  </ol>
                </div>
              </div>

              {/* Confirmation manuelle indépendante Max it Burkina */}
              <form
                onSubmit={(e) => void handleMaxItSubmit(e)}
                className="border-t border-[#DCE4ED] pt-6 space-y-4 max-w-2xl"
              >
                <div className="space-y-1">
                  <h3 className="text-base font-display font-bold text-[#090B10]">
                    Déclarer mon paiement Max it Burkina (vérification manuelle)
                  </h3>
                  <p className="text-xs text-[#5A6B7C]">
                    Cette déclaration est enregistrée avec le type distinct{' '}
                    <strong className="font-mono text-[#1D5CA4]">MAX_IT</strong> et reste en attente de vérification par le propriétaire. Elle n&apos;active jamais la licence automatiquement.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="lifetime-maxit-ref"
                    className="block text-xs font-semibold text-[#090B10] mb-1"
                  >
                    Référence de paiement Max it Burkina *
                  </label>
                  <input
                    id="lifetime-maxit-ref"
                    type="text"
                    required
                    value={maxItRef}
                    onChange={(e) => setMaxItRef(e.target.value)}
                    placeholder="Ex. MX261230.9876.B12345"
                    className="w-full px-4 py-3 min-h-[46px] rounded-xl border border-[#DCE4ED] text-sm font-mono text-[#090B10] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[#090B10]">
                    Preuve de paiement Max it (facultatif)
                  </label>
                  <input
                    ref={maxItProofInputRef}
                    type="file"
                    accept="image/*,.pdf"
                    onChange={handleMaxItProofFileChange}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => maxItProofInputRef.current?.click()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] bg-[#F8FAFC] hover:bg-[#EFF5FB] text-xs font-semibold text-[#090B10]"
                    >
                      <Upload className="w-4 h-4 text-[#1D5CA4]" />
                      <span>{maxItProofName ? 'Changer la preuve' : 'Joindre une preuve'}</span>
                    </button>
                    {maxItProofName && (
                      <span className="text-xs text-[#334155] font-medium truncate max-w-[260px]">
                        {maxItProofName}
                      </span>
                    )}
                  </div>
                  {maxItProofPreview && (
                    <img
                      src={maxItProofPreview}
                      alt="Aperçu de la preuve de paiement Max it Burkina"
                      className="max-h-40 rounded-xl border border-[#DCE4ED] object-contain bg-[#F8FAFC]"
                    />
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={maxItSubmitting || maxItRef.trim().length < 4}
                    className="px-6 py-3 min-h-[46px] rounded-xl bg-[#090B10] hover:bg-[#1D5CA4] text-[#F3D97A] font-bold text-xs uppercase tracking-wider shadow-sm transition-colors disabled:opacity-50"
                  >
                    {maxItSubmitting ? 'Enregistrement…' : "J'ai effectué mon paiement"}
                  </button>
                  <button
                    type="button"
                    disabled={maxItProofBusy || maxItRef.trim().length < 4}
                    onClick={() => void handlePrepareAndShareProof('MAX_IT')}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] rounded-xl bg-[#25D366] hover:bg-[#1FB858] text-[#052E16] font-bold text-xs uppercase tracking-wider shadow-sm transition-colors disabled:opacity-50"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>
                      {maxItProofBusy ? 'Préparation de la note…' : 'ENVOYER MA PREUVE SUR WHATSAPP'}
                    </span>
                  </button>
                </div>

                {maxItProofReady && (
                  <div className="rounded-xl border border-[#25D366]/40 bg-emerald-50/70 p-4 space-y-2.5 text-xs text-[#052E16]">
                    <p className="font-bold">
                      Document de paiement prêt — en attente de votre confirmation d’envoi
                    </p>
                    <p className="text-[#064E3B]">
                      Suivi <strong className="font-mono">{maxItProofReady.requestId}</strong> ·
                      Votre document protégé est prêt. Partagez-le sur WhatsApp Business avec la
                      phrase déjà préparée et confirmez manuellement l’envoi au propriétaire.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={maxItProofBusy}
                        onClick={() => void handlePrepareAndShareProof('MAX_IT')}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#090B10] hover:bg-[#1D5CA4] text-[#F3D97A] font-bold disabled:opacity-50"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Partager le document sur WhatsApp</span>
                      </button>
                      <a
                        href={maxItProofReady.whatsAppUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#25D366] hover:bg-[#1FB858] text-[#052E16] font-bold"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Ouvrir WhatsApp Business (+{ownerWhatsAppNumber})</span>
                      </a>
                    </div>
                  </div>
                )}

                {maxItFeedback && (
                  <div
                    role="status"
                    className={`rounded-xl border p-4 text-xs leading-relaxed ${
                      maxItFeedback.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-red-50 border-red-200 text-red-900'
                    }`}
                  >
                    {maxItFeedback.text}
                  </div>
                )}
              </form>
            </div>
          )}

          {/* SAISIE DU CODE D'ACTIVATION INDIVIDUEL */}
          {activeTab === 'code' && (
            <div className="space-y-6 max-w-2xl mx-auto">
              <div className="text-center space-y-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 border border-[#D4AF37]/50 text-[#8A6D14] font-bold text-xs">
                  <KeyRound className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>ACTIVATION HORS LIGNE PERSONNELLE & SIGNÉE</span>
                </div>
                <h2 className="text-xl font-display font-bold text-[#090B10]">
                  Saisir votre code individuel d’activation
                </h2>
                <p className="text-xs sm:text-sm text-[#5A6B7C] leading-relaxed">
                  Après vérification de votre paiement de {formatFCFA(effectivePriceFCFA)}, le propriétaire vous renvoie sur WhatsApp Business votre code d’activation personnel lié à votre ID installation (
                  <strong className="font-mono text-[#090B10]">{licenseSnapshot.installationId}</strong>
                  ) ou un code signé <strong className="font-mono text-[#090B10]">BTK1.</strong>. La validation fonctionne 100 % hors ligne.
                </p>
              </div>

              <form onSubmit={(e) => void handleCodeSubmit(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="lifetime-code-input"
                    className="block text-xs font-semibold text-[#090B10] mb-1.5"
                  >
                    Code d’activation personnel (ou code signé BTK1.)
                  </label>
                  <textarea
                    id="lifetime-code-input"
                    value={activationCodeInput}
                    onChange={(e) => setActivationCodeInput(e.target.value)}
                    placeholder="Ex. A1B2C3D4-E5F67890-12345678-9ABCDEF0 ou BTK1.eyJ2Ijox..."
                    rows={4}
                    required
                    className="w-full rounded-xl border border-[#DCE4ED] p-3.5 text-xs font-mono text-[#090B10] bg-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#D4AF37] resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={codeSubmitting || !activationCodeInput.trim()}
                  className="w-full py-3.5 min-h-[48px] rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#B89425] hover:from-[#C7A12E] hover:to-[#A6831E] text-[#090B10] font-display font-extrabold text-xs sm:text-sm uppercase tracking-wider shadow-md transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-2"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>
                    {codeSubmitting
                      ? 'Vérification cryptographique…'
                      : 'Valider et activer mon accès à vie'}
                  </span>
                </button>

                {onCheckRemoteActivation && (
                  <div className="rounded-xl border border-[#C6DAEE] bg-[#EFF5FB] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-[#0B1F33] space-y-0.5">
                      <p className="font-bold">Activation individuelle à distance (optionnelle)</p>
                      <p className="text-[#334155]">
                        Si le propriétaire a déjà signé et publié votre licence pour cet ID installation, récupérez-la sans synchronisation Cloud.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={remoteChecking}
                      onClick={() => void handleRemoteCheck()}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#1D5CA4] hover:bg-[#174A85] text-white text-xs font-bold shrink-0 disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${remoteChecking ? 'animate-spin' : ''}`} />
                      <span>
                        {remoteChecking ? 'Vérification…' : 'Vérifier à distance'}
                      </span>
                    </button>
                  </div>
                )}

                {codeFeedback && (
                  <div
                    role="status"
                    className={`rounded-xl border p-4 text-xs sm:text-sm leading-relaxed ${
                      codeFeedback.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-red-50 border-red-200 text-red-900'
                    }`}
                  >
                    {codeFeedback.text}
                  </div>
                )}
              </form>

              <div className="rounded-xl border border-[#DCE4ED] bg-[#F8FAFC] p-4 space-y-2 text-xs text-[#334155]">
                <p className="font-bold text-[#090B10] flex items-center gap-1.5">
                  <RefreshCw className="w-4 h-4 text-[#1D5CA4]" />
                  <span>Changement de téléphone ou réinstallation ?</span>
                </p>
                <p className="leading-relaxed">
                  Pour protéger votre licence contre le partage non autorisé, chaque code est lié à une installation unique. Si vous changez légitimement de téléphone, exportez votre sauvegarde chiffrée (`.boutika`), installez BOUTIKA-Pro sur le nouvel appareil, puis contactez le propriétaire au{' '}
                  <strong>{OFFICIAL_OWNER_PHONE_E164}</strong> avec votre ancien reçu et votre nouvel ID installation pour obtenir un code de transfert.
                </p>
                {onExportBackup && (
                  <button
                    type="button"
                    onClick={onExportBackup}
                    className="inline-flex items-center gap-1.5 text-[#1D5CA4] font-semibold hover:underline pt-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Exporter une sauvegarde de ma boutique maintenant</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

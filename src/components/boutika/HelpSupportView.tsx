import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarOff,
  Check,
  Clock,
  Copy,
  HelpCircle,
  LifeBuoy,
  MessageSquare,
  Send,
  Settings,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import {
  BoutiqueProfile,
  SubscriptionRecord,
  SupportMessage,
  SupportMessageTopic,
  SupportThreadSummary,
} from '../../types/boutika';
import {
  evaluateSupportSchedule,
  SUPPORT_HOURS_HINT,
  SUPPORT_MESSAGE_MAX_LENGTH,
  SUPPORT_TOPIC_LABELS,
} from '../../utils/supportSchedule';

export interface HelpSupportViewProps {
  boutique: BoutiqueProfile;
  isCloudMode: boolean;
  isOnline: boolean;
  subscription: SubscriptionRecord;
  supportThread?: SupportThreadSummary | null;
  messages: SupportMessage[];
  messagesLoading?: boolean;
  onSendMessage: (params: { body: string; topic: SupportMessageTopic }) => Promise<void>;
  onMarkRead?: () => void;
  onGoToSettings?: () => void;
  onRequestGoogleReconnect?: () => void;
}

const TOPIC_OPTIONS: SupportMessageTopic[] = [
  'general',
  'trial_limit',
  'payment',
  'subscription',
  'bug',
];

function formatMessageTime(iso: string): string {
  if (!iso) return '';
  if (iso.length >= 16) {
    return `${iso.slice(0, 10)} à ${iso.slice(11, 16)} UTC`;
  }
  return iso;
}

export const HelpSupportView: React.FC<HelpSupportViewProps> = ({
  boutique,
  isCloudMode,
  isOnline,
  subscription,
  supportThread,
  messages,
  messagesLoading = false,
  onSendMessage,
  onMarkRead,
  onGoToSettings,
  onRequestGoogleReconnect,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [topic, setTopic] = useState<SupportMessageTopic>('general');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendSuccess, setSendSuccess] = useState<string | null>(null);
  const [copiedLocalDraft, setCopiedLocalDraft] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!isCloudMode || !onMarkRead) return;
    if ((supportThread?.unreadByMerchant ?? 0) > 0 || messages.length > 0) {
      onMarkRead();
    }
  }, [isCloudMode, onMarkRead, supportThread?.unreadByMerchant, messages.length]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const schedule = useMemo(() => evaluateSupportSchedule(nowMs), [nowMs]);

  const unreadCount = supportThread?.unreadByMerchant ?? 0;

  const handleSubmitCloud = async (e: React.FormEvent) => {
    e.preventDefault();
    const liveSchedule = evaluateSupportSchedule(Date.now());
    if (!liveSchedule.isOpen) {
      setSendError(`${liveSchedule.headline}. ${liveSchedule.detail}`);
      return;
    }
    const trimmed = body.trim();
    if (!trimmed || sending) return;
    if (!isOnline) {
      setSendError(
        'Connexion Internet requise pour envoyer votre message à l’administrateur.',
      );
      return;
    }

    setSending(true);
    setSendError(null);
    setSendSuccess(null);
    try {
      await onSendMessage({ body: trimmed, topic });
      setBody('');
      setSendSuccess(
        'Message envoyé en privé à l’administrateur. Vous recevrez la réponse ici.',
      );
      window.setTimeout(() => setSendSuccess(null), 5000);
    } catch (err) {
      setSendError(
        err instanceof Error
          ? err.message
          : 'Impossible d’envoyer le message pour le moment. Réessayez.',
      );
    } finally {
      setSending(false);
    }
  };

  const handleCopyLocalInquiry = async () => {
    const trimmed = body.trim() || 'Bonjour Admin, j’ai besoin d’assistance pour ma boutique.';
    const formatted = [
      `[Demande d'aide BOUTIKA-GESTION]`,
      `Boutique : ${boutique.name} (${boutique.id})`,
      `Gérant : ${boutique.ownerName}`,
      `Téléphone : ${boutique.phone || 'Non renseigné'}`,
      `Ville : ${boutique.city || 'Burkina Faso'}`,
      `Sujet : ${SUPPORT_TOPIC_LABELS[topic]}`,
      `Message : ${trimmed}`,
    ].join('\n');
    try {
      await navigator.clipboard?.writeText(formatted);
      setCopiedLocalDraft(true);
      window.setTimeout(() => setCopiedLocalDraft(false), 3000);
    } catch {
      setSendError('Copie automatique indisponible sur cet appareil.');
    }
  };

  const bannerTone = schedule.isOpen
    ? {
        bg: 'bg-[#EDF8F2]',
        border: 'border-[#BCE3CE]',
        badgeBg: 'bg-[#218653]',
        iconBg: 'bg-[#218653]',
      }
    : schedule.isSunday
      ? {
          bg: 'bg-[#FDF1F1]',
          border: 'border-[#EFC2C2]',
          badgeBg: 'bg-[#C34242]',
          iconBg: 'bg-[#C34242]',
        }
      : {
          bg: 'bg-[#FFFBEB]',
          border: 'border-[#F2DAA3]',
          badgeBg: 'bg-[#B7791F]',
          iconBg: 'bg-[#B7791F]',
        };

  return (
    <div className="space-y-5">
      {/* En-tête + Indicateur horaire explicite (en indice) */}
      <section className={`rounded-xl border ${bannerTone.border} ${bannerTone.bg} p-4 sm:p-5 space-y-3`}>
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl ${bannerTone.iconBg} text-white flex items-center justify-center shrink-0`}
            >
              {schedule.isSunday ? (
                <CalendarOff className="w-5 h-5" />
              ) : (
                <LifeBuoy className="w-5 h-5" />
              )}
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-display font-bold text-[#17324D]">
                  Aide &amp; Contacter l’Admin
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-md text-xs font-bold text-white ${bannerTone.badgeBg}`}
                >
                  {schedule.badgeLabel}
                </span>
              </div>
              <p className="text-xs sm:text-sm font-semibold text-[#172B3A]">
                {schedule.headline}
              </p>
              <p className="text-xs text-[#3C5165] leading-relaxed">{schedule.detail}</p>
            </div>
          </div>

          <div className="rounded-lg border border-[#D4DFE9] bg-white px-3 py-2 text-xs shrink-0 space-y-0.5">
            <p className="font-semibold text-[#17324D] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#087E83]" />
              <span>{schedule.burkinaTimeLabel}</span>
            </p>
            <p className="text-[#617282] font-medium">Lundi – Samedi · 08h00 à 18h00</p>
            <p className="text-[#C34242] font-semibold">Repos dominical</p>
          </div>
        </div>

        <div className="rounded-lg border border-[#D4DFE9] bg-white/90 px-3.5 py-2 text-xs text-[#17324D] flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">{SUPPORT_HOURS_HINT}</span>
          <span className="text-[#617282] font-mono">
            Boutique : {boutique.name} ({boutique.id})
          </span>
        </div>
      </section>

      {isCloudMode ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Fil de discussion privé avec l'Admin */}
          <section className="lg:col-span-8 rounded-xl border border-[#E1E8EF] bg-white overflow-hidden flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#E1E8EF] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#087E83]" />
                <h3 className="text-sm font-display font-bold text-[#17324D]">
                  Messagerie privée avec l’Administrateur
                </h3>
                {unreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-[#C34242] text-white text-xs font-bold">
                    {unreadCount} nouveau(x)
                  </span>
                )}
              </div>
              <span className="text-xs text-[#617282] flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-[#218653]" />
                <span>Canal privé boutique</span>
              </span>
            </div>

            {!isOnline && (
              <div className="mx-4 mt-3 rounded-lg border border-[#F2DAA3] bg-[#FFFBEB] px-3.5 py-2 text-xs text-[#172B3A] flex items-center gap-2">
                <WifiOff className="w-4 h-4 text-[#B7791F] shrink-0" />
                <span>
                  Vous êtes hors ligne. Les anciens messages chargés restent lisibles, mais
                  l’envoi nécessite une connexion Internet.
                </span>
              </div>
            )}

            <div className="p-4 sm:p-5 space-y-3 max-h-[420px] min-h-[240px] overflow-y-auto bg-[#F4F7FA]">
              {messagesLoading && messages.length === 0 ? (
                <div className="py-12 flex items-center justify-center gap-2.5 text-xs text-[#617282]">
                  <div className="w-4 h-4 rounded-full border-2 border-[#17324D] border-t-[#087E83] animate-spin" />
                  <span>Chargement de vos échanges privés…</span>
                </div>
              ) : messages.length === 0 ? (
                <div className="rounded-xl border border-[#E1E8EF] bg-white p-5 text-center space-y-1.5">
                  <p className="text-sm font-semibold text-[#17324D]">
                    Aucun message échangé pour le moment
                  </p>
                  <p className="text-xs text-[#617282] max-w-md mx-auto">
                    Posez votre question ci-dessous (paiement Mobile Money, abonnement, problème
                    technique, sauvegarde). L’administrateur vous répond du lundi au samedi, de
                    08h00 à 18h00.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isAdmin = msg.senderRole === 'admin';
                  const isTrialWarning = msg.topic === 'trial_limit';
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isAdmin ? 'justify-start' : 'justify-end'}`}
                    >
                      <div
                        className={`max-w-[88%] sm:max-w-[78%] rounded-xl border px-3.5 py-2.5 space-y-1.5 text-xs shadow-xs ${
                          isAdmin
                            ? isTrialWarning
                              ? 'bg-[#FDF1F1] border-[#EFC2C2] text-[#172B3A]'
                              : 'bg-[#17324D] border-[#1E3F61] text-white'
                            : 'bg-white border-[#C4D9EE] text-[#172B3A]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`font-bold ${
                              isAdmin
                                ? isTrialWarning
                                  ? 'text-[#C34242]'
                                  : 'text-[#7FD4D7]'
                                : 'text-[#087E83]'
                            }`}
                          >
                            {isAdmin ? msg.senderLabel || 'Administration BOUTIKA' : 'Vous'}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                              isTrialWarning
                                ? 'bg-[#C34242] text-white'
                                : isAdmin
                                  ? 'bg-[#1E3F61] text-[#D5E1EC]'
                                  : 'bg-[#EEF5FC] text-[#2864A5]'
                            }`}
                          >
                            {SUPPORT_TOPIC_LABELS[msg.topic] ?? 'Message'}
                          </span>
                        </div>

                        {isTrialWarning && (
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#C34242]">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>Message important sur les limites de votre formule</span>
                          </div>
                        )}

                        <p className="whitespace-pre-wrap leading-relaxed">{msg.body}</p>

                        <p
                          className={`text-[11px] font-mono ${
                            isAdmin && !isTrialWarning ? 'text-[#A9C2DA]' : 'text-[#617282]'
                          }`}
                        >
                          {formatMessageTime(msg.createdAtStr)}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Formulaire d'envoi */}
            <form
              onSubmit={(e) => void handleSubmitCloud(e)}
              className="p-4 sm:p-5 border-t border-[#E1E8EF] bg-white space-y-3"
            >
              {!schedule.isOpen && (
                <div className="rounded-lg border border-[#EFC2C2] bg-[#FDF1F1] px-3.5 py-2.5 text-xs text-[#172B3A] space-y-0.5">
                  <p className="font-bold text-[#C34242]">{schedule.headline}</p>
                  <p className="text-[#3C5165] leading-relaxed">{schedule.detail}</p>
                </div>
              )}
              {sendError && (
                <div className="rounded-lg border border-[#EFC2C2] bg-[#FDF1F1] px-3 py-2 text-xs text-[#C34242] font-medium">
                  {sendError}
                </div>
              )}
              {sendSuccess && (
                <div className="rounded-lg border border-[#BCE3CE] bg-[#EDF8F2] px-3 py-2 text-xs text-[#218653] font-medium">
                  {sendSuccess}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="merchant-support-topic"
                    className="block text-xs font-semibold text-[#17324D] mb-1"
                  >
                    Sujet de votre demande
                  </label>
                  <select
                    id="merchant-support-topic"
                    value={topic}
                    disabled={!schedule.isOpen || sending}
                    onChange={(e) => setTopic(e.target.value as SupportMessageTopic)}
                    className="w-full min-h-[42px] px-3 py-2 text-xs rounded-lg border border-[#D4DFE9] bg-white text-[#172B3A] disabled:bg-[#F4F7FA] disabled:text-[#617282]"
                  >
                    {TOPIC_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {SUPPORT_TOPIC_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <p className="text-xs text-[#617282]">
                    Statut boutique :{' '}
                    <strong className="text-[#17324D]">{subscription.status}</strong> · Formule{' '}
                    <strong className="text-[#17324D] uppercase">{subscription.planId}</strong>
                  </p>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="merchant-support-body"
                    className="text-xs font-semibold text-[#17324D]"
                  >
                    Votre message privé à l’Admin
                  </label>
                  <span className="text-[11px] font-mono text-[#617282]">
                    {body.length}/{SUPPORT_MESSAGE_MAX_LENGTH}
                  </span>
                </div>
                <textarea
                  id="merchant-support-body"
                  rows={3}
                  maxLength={SUPPORT_MESSAGE_MAX_LENGTH}
                  value={body}
                  disabled={!schedule.isOpen || sending}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={
                    schedule.isOpen
                      ? 'Expliquez clairement votre souci (référence paiement Mobile Money, blocage d’écran, question d’abonnement...)'
                      : 'Envoi momentanément bloqué en dehors des heures ouvrables (lundi – samedi, 08h00 à 18h00).'
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#D4DFE9] bg-white text-[#172B3A] focus:outline-none focus:border-[#087E83] disabled:bg-[#F4F7FA] disabled:text-[#617282]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-[#617282]">
                  {schedule.isOpen
                    ? 'L’Admin est dans sa plage de disponibilité (08h00–18h00).'
                    : schedule.headline}
                </p>
                <button
                  type="submit"
                  disabled={sending || !schedule.isOpen || !body.trim() || !isOnline}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg bg-[#087E83] hover:bg-[#06666A] text-white text-xs font-semibold disabled:opacity-55 disabled:cursor-not-allowed transition-colors"
                >
                  <Send className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {!schedule.isOpen
                      ? 'Envoi bloqué (hors horaires)'
                      : sending
                        ? 'Envoi en cours…'
                        : 'Envoyer à l’Admin'}
                  </span>
                </button>
              </div>
            </form>
          </section>

          {/* Conseils rapides */}
          <aside className="lg:col-span-4 rounded-xl border border-[#E1E8EF] bg-white p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-[#2864A5]" />
              <h3 className="text-sm font-display font-bold text-[#17324D]">
                Informations utiles avant d’écrire
              </h3>
            </div>
            <ul className="space-y-2.5 text-xs text-[#3C5165] leading-relaxed">
              <li className="rounded-lg border border-[#E1E8EF] bg-[#F8FAFC] p-3">
                <p className="font-semibold text-[#17324D]">Paiement Mobile Money en attente</p>
                <p className="mt-0.5">
                  Indiquez votre numéro de transfert Orange Money ou Moov Money ainsi que la
                  référence affichée dans « Mon abonnement ».
                </p>
              </li>
              <li className="rounded-lg border border-[#E1E8EF] bg-[#F8FAFC] p-3">
                <p className="font-semibold text-[#17324D]">Essai gratuit de 2 jours</p>
                <p className="mt-0.5">
                  La formule Découverte permet de tester l’application pendant 2 jours. Toutes vos
                  données restent conservées même après expiration.
                </p>
              </li>
              <li className="rounded-lg border border-[#E1E8EF] bg-[#F8FAFC] p-3">
                <p className="font-semibold text-[#17324D]">Heures de réponse</p>
                <p className="mt-0.5">
                  Du lundi au samedi, de <strong>08h00 à 18h00</strong> (heure du Burkina Faso).
                  Repos hebdomadaire le dimanche.
                </p>
              </li>
            </ul>
          </aside>
        </div>
      ) : (
        /* Mode local (+226) sans compte Google */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <section className="lg:col-span-7 rounded-xl border border-[#E1E8EF] bg-white p-4 sm:p-5 space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-display font-bold text-[#17324D]">
                Mode Compte Local (+226) — Préparer un message pour l’Admin
              </h3>
              <p className="text-xs text-[#617282] leading-relaxed">
                Votre boutique fonctionne actuellement hors Cloud (stockage local sur cet appareil).
                Pour recevoir des réponses privées directement dans l’application, connectez un
                compte Google, ou copiez ci-dessous votre fiche de demande prête à envoyer.
              </p>
            </div>

            {sendError && (
              <div className="rounded-lg border border-[#EFC2C2] bg-[#FDF1F1] px-3 py-2 text-xs text-[#C34242]">
                {sendError}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="local-support-topic"
                  className="block text-xs font-semibold text-[#17324D] mb-1"
                >
                  Sujet
                </label>
                <select
                  id="local-support-topic"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value as SupportMessageTopic)}
                  className="w-full min-h-[42px] px-3 py-2 text-xs rounded-lg border border-[#D4DFE9] bg-white text-[#172B3A]"
                >
                  {TOPIC_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {SUPPORT_TOPIC_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="local-support-body"
                  className="block text-xs font-semibold text-[#17324D] mb-1"
                >
                  Décrivez votre souci
                </label>
                <textarea
                  id="local-support-body"
                  rows={4}
                  maxLength={SUPPORT_MESSAGE_MAX_LENGTH}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Expliquez votre besoin (sauvegarde, transfert vers un nouveau téléphone, code PIN, paiement)..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#D4DFE9] bg-white text-[#172B3A] focus:outline-none focus:border-[#087E83]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleCopyLocalInquiry()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg bg-[#17324D] hover:bg-[#10253A] text-white text-xs font-semibold transition-colors"
                >
                  {copiedLocalDraft ? (
                    <Check className="w-4 h-4 text-[#6FE3C1]" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span>
                    {copiedLocalDraft
                      ? 'Message + ID boutique copiés'
                      : 'Copier mon message avec ID boutique'}
                  </span>
                </button>

                {onRequestGoogleReconnect && (
                  <button
                    type="button"
                    onClick={onRequestGoogleReconnect}
                    className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg bg-[#087E83] hover:bg-[#06666A] text-white text-xs font-semibold transition-colors"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>Connecter Google pour discuter en direct</span>
                  </button>
                )}

                {onGoToSettings && (
                  <button
                    type="button"
                    onClick={onGoToSettings}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-lg border border-[#D4DFE9] bg-white hover:bg-[#F4F7FA] text-[#17324D] text-xs font-semibold transition-colors"
                  >
                    <Settings className="w-4 h-4" />
                    <span>Sauvegarde &amp; Transfert</span>
                  </button>
                )}
              </div>
            </div>
          </section>

          <aside className="lg:col-span-5 rounded-xl border border-[#E1E8EF] bg-white p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-display font-bold text-[#17324D]">
              Dépannage rapide (Boutique locale)
            </h3>
            <div className="space-y-2.5 text-xs text-[#3C5165]">
              <div className="rounded-lg border border-[#E1E8EF] bg-[#F8FAFC] p-3">
                <p className="font-semibold text-[#17324D]">Changer de téléphone sans Internet</p>
                <p className="mt-0.5">
                  Ouvrez « Paramètres &amp; infos boutique » puis « Transférer ma boutique vers un
                  autre téléphone » pour envoyer toute votre boutique localement.
                </p>
              </div>
              <div className="rounded-lg border border-[#E1E8EF] bg-[#F8FAFC] p-3">
                <p className="font-semibold text-[#17324D]">Sauvegarder sur Google Cloud</p>
                <p className="mt-0.5">
                  Dans les Paramètres, vous pouvez aussi lier votre compte Google pour sauvegarder
                  et discuter en direct avec l’Admin dans cette page.
                </p>
              </div>
              <div className="rounded-lg border border-[#E1E8EF] bg-[#F8FAFC] p-3">
                <p className="font-semibold text-[#17324D]">Horaires d’assistance Admin</p>
                <p className="mt-0.5">
                  Lundi au samedi de <strong>08h00 à 18h00</strong> (repos hebdomadaire le
                  dimanche).
                </p>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};

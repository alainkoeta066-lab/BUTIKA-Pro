import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Bot,
  Boxes,
  Check,
  Copy,
  Database,
  Info,
  Mail,
  Package,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  User,
  Users,
  Wallet,
} from 'lucide-react';
import type { InstallationLicenseSnapshot } from '../../types/boutika';

export const PRODUCER_NAME = 'Alain Koeta';
export const PRODUCER_EMAIL = 'alainkoeta066@gmail.com';
export const ANDROID_APPLICATION_ID = 'com.boutika';

const GUIDE_ITEMS: Array<{
  title: string;
  description: string;
  icon: React.ReactNode;
}> = [
  {
    title: 'Inscription et configuration',
    description:
      'Créez votre profil local avec le nom de votre boutique, votre numéro, votre ville et votre code PIN personnel sans compte Google ni serveur Cloud obligatoire.',
    icon: <User className="w-4 h-4 text-[#1261C9]" />,
  },
  {
    title: 'Ajout des produits',
    description:
      'Ajoutez vos articles avec leur catégorie, prix d’achat, prix de vente, quantité disponible, seuil d’alerte et photo facultative.',
    icon: <Package className="w-4 h-4 text-[#1261C9]" />,
  },
  {
    title: 'Enregistrement des ventes',
    description:
      'Saisissez chaque vente en quelques secondes (espèces, Orange Money, Moov Money ou crédit client) avec déduction automatique du stock.',
    icon: <ShoppingCart className="w-4 h-4 text-[#1261C9]" />,
  },
  {
    title: 'Gestion des stocks',
    description:
      'Suivez les entrées, sorties, annulations et alertes de rupture afin de réapprovisionner vos meilleurs articles au bon moment.',
    icon: <Boxes className="w-4 h-4 text-[#1261C9]" />,
  },
  {
    title: 'Gestion des dépenses',
    description:
      'Enregistrez vos charges quotidiennes (loyer, transport, achats, salaires) pour connaître votre bénéfice net réel.',
    icon: <Wallet className="w-4 h-4 text-[#1261C9]" />,
  },
  {
    title: 'Gestion des clients',
    description:
      'Centralisez vos fiches clients, suivez les crédits en cours et enregistrez les remboursements en toute simplicité.',
    icon: <Users className="w-4 h-4 text-[#1261C9]" />,
  },
  {
    title: 'Consultation des statistiques',
    description:
      'Visualisez votre chiffre d’affaires, vos bénéfices, vos produits les plus vendus et exportez vos bilans en PDF ou vers WhatsApp.',
    icon: <BarChart3 className="w-4 h-4 text-[#1261C9]" />,
  },
];

const AI_EXAMPLE_QUESTIONS = [
  "Combien ai-je vendu aujourd'hui ?",
  'Quels sont mes produits les plus vendus ?',
  'Quels produits dois-je réapprovisionner ?',
  'Quel est le montant de mes dépenses ?',
  'Fais-moi un bilan commercial.',
];

function getLicenseStatusLabel(snapshot?: InstallationLicenseSnapshot): string {
  if (!snapshot) return 'Vérification locale en cours';
  switch (snapshot.status) {
    case 'lifetime_active':
      return 'Accès à vie actif';
    case 'trial_active':
      return `Essai gratuit actif (${snapshot.remainingLabel} restant)`;
    case 'trial_expired':
      return 'Essai gratuit expiré (données conservées)';
    case 'clone_locked':
      return 'Licence à vérifier sur cet appareil';
    default:
      return 'Mode local autonome';
  }
}

export interface AboutBoutikaViewProps {
  appVersion?: string;
  licenseSnapshot?: InstallationLicenseSnapshot;
  onGoToSettings?: () => void;
  onGoToSubscription?: () => void;
}

export const AboutBoutikaView: React.FC<AboutBoutikaViewProps> = ({
  appVersion = '1.1.4',
  licenseSnapshot,
  onGoToSettings,
  onGoToSubscription,
}) => {
  const [copiedEmail, setCopiedEmail] = useState(false);

  const handleCopyEmail = () => {
    try {
      void navigator.clipboard?.writeText(PRODUCER_EMAIL);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 2200);
    } catch {
      // Clipboard indisponible sur WebView ancien
    }
  };

  return (
    <div className="space-y-5 max-w-5xl mx-auto pb-10">
      {/* En-tête fidèle au design commercial existant (#071B3A / #FFD400 / #FFFFFF) */}
      <section className="rounded-2xl border border-[#DCE4ED] bg-white p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-[#071B3A] text-[#FFD400] flex items-center justify-center shrink-0">
            <Info className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-display font-extrabold text-[#071B3A]">
              À propos de BOUTIKA-Pro
            </h1>
            <p className="text-xs sm:text-sm text-[#5A6B7C] leading-relaxed max-w-2xl">
              BOUTIKA-Pro est une application de gestion commerciale conçue pour aider les
              commerçants à organiser leur boutique, suivre leurs ventes, gérer leurs stocks et
              mieux comprendre leurs activités.
            </p>
          </div>
        </div>
        {onGoToSubscription && (
          <button
            type="button"
            onClick={onGoToSubscription}
            className="px-4 py-2.5 min-h-[42px] rounded-xl bg-[#071B3A] hover:bg-[#102B50] text-[#FFD400] text-xs font-bold shrink-0 transition-colors"
          >
            Voir ma licence
          </button>
        )}
      </section>

      {/* Guide d'utilisation */}
      <section className="rounded-2xl border border-[#DCE4ED] bg-white p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-[#EFF5FB] border border-[#C6DAEE] text-[#1261C9] flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <h2 className="text-base sm:text-lg font-display font-bold text-[#071B3A]">
            Guide d&apos;utilisation
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {GUIDE_ITEMS.map((item) => (
            <div
              key={item.title}
              className="rounded-xl border border-[#E6ECF2] bg-[#F4F7FA] p-4 flex items-start gap-3"
            >
              <div className="w-8 h-8 rounded-lg bg-white border border-[#DCE4ED] flex items-center justify-center shrink-0 mt-0.5">
                {item.icon}
              </div>
              <div className="space-y-0.5">
                <h3 className="text-sm font-bold text-[#071B3A]">{item.title}</h3>
                <p className="text-xs text-[#5A6B7C] leading-relaxed">{item.description}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Assistant IA */}
      <section className="rounded-2xl border border-[#DCE4ED] bg-white p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-[#FFFBEB] border border-[#F2DAA3] text-[#071B3A] flex items-center justify-center shrink-0">
            <Bot className="w-5 h-5 text-[#1261C9]" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-display font-bold text-[#071B3A]">
              Assistant Boutika AI
            </h2>
            <p className="text-xs text-[#5A6B7C]">
              Posez vos questions en langage naturel pour piloter votre boutique rapidement.
            </p>
          </div>
        </div>

        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {AI_EXAMPLE_QUESTIONS.map((q) => (
            <li
              key={q}
              className="rounded-xl border border-[#C6DAEE] bg-[#EFF5FB] px-3.5 py-2.5 text-xs sm:text-sm font-medium text-[#071B3A]"
            >
              « {q} »
            </li>
          ))}
        </ul>

        <p className="text-xs text-[#5A6B7C] bg-[#FFFBEB] border border-[#F2DAA3] rounded-xl px-3.5 py-2.5">
          Note : certaines fonctionnalités avancées de l&apos;assistant IA nécessitent une connexion
          Internet. Toutes vos opérations commerciales courantes fonctionnent hors ligne.
        </p>
      </section>

      {/* Sauvegarde et transfert */}
      <section className="rounded-2xl border border-[#DCE4ED] bg-white p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-[#EDF8F2] border border-[#BCE3CE] text-[#078A32] flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-display font-bold text-[#071B3A]">
              Sauvegarde et transfert (.boutika)
            </h2>
            <p className="text-xs text-[#5A6B7C]">
              Protégez vos données et transférez votre boutique vers un autre téléphone.
            </p>
          </div>
        </div>

        <ol className="list-decimal list-inside space-y-2 text-xs sm:text-sm text-[#172B3A] leading-relaxed">
          <li>
            Ouvrez <strong>Paramètres</strong> puis créez une sauvegarde chiffrée au format{' '}
            <strong className="font-mono">.boutika</strong> protégée par votre mot de passe.
          </li>
          <li>
            Transférez le fichier <strong className="font-mono">.boutika</strong> vers votre nouveau
            téléphone (WhatsApp, câble USB, Bluetooth ou carte SD).
          </li>
          <li>
            Installez BOUTIKA-Pro sur le nouvel appareil, choisissez{' '}
            <strong>Restaurer une sauvegarde .boutika</strong> et saisissez votre mot de passe.
          </li>
          <li>
            Vérifiez que vos produits, ventes, dépenses et clients sont bien présents avant de
            continuer.
          </li>
        </ol>

        <div className="rounded-xl border border-[#F2DAA3] bg-[#FFFBEB] px-3.5 py-3 text-xs text-[#78350F] leading-relaxed">
          <strong>Important :</strong> la restauration des données{' '}
          <strong>ne transfère pas automatiquement une licence à vie</strong>. En cas de changement
          de téléphone, contactez le producteur avec votre nouvel identifiant d&apos;installation
          pour obtenir un code d&apos;activation individuel.
        </div>

        {onGoToSettings && (
          <button
            type="button"
            onClick={onGoToSettings}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl border border-[#DCE4ED] bg-[#F4F7FA] hover:bg-[#EFF5FB] text-xs font-bold text-[#071B3A] transition-colors"
          >
            <Database className="w-4 h-4 text-[#1261C9]" />
            <span>Ouvrir Paramètres &amp; Sauvegardes</span>
          </button>
        )}
      </section>

      {/* Producteur & Informations techniques */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-2xl border border-[#DCE4ED] bg-white p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#EFF5FB] border border-[#C6DAEE] text-[#1261C9] flex items-center justify-center shrink-0">
              <User className="w-5 h-5" />
            </div>
            <h2 className="text-base font-display font-bold text-[#071B3A]">Producteur</h2>
          </div>

          <div className="space-y-2 text-sm text-[#172B3A]">
            <p>
              <strong>Producteur : {PRODUCER_NAME}</strong>
            </p>
            <p className="break-all">
              <strong>E-mail : {PRODUCER_EMAIL}</strong>
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <a
              href={`mailto:${PRODUCER_EMAIL}?subject=${encodeURIComponent('BOUTIKA-Pro — Contact producteur')}`}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#1261C9] hover:bg-[#0D4FA6] text-white text-xs font-bold transition-colors"
            >
              <Mail className="w-4 h-4" />
              <span>Contacter le producteur</span>
            </a>
            <button
              type="button"
              onClick={handleCopyEmail}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl border border-[#DCE4ED] bg-[#F4F7FA] hover:bg-[#EFF5FB] text-[#071B3A] text-xs font-bold transition-colors"
            >
              {copiedEmail ? (
                <Check className="w-4 h-4 text-[#078A32]" />
              ) : (
                <Copy className="w-4 h-4 text-[#1261C9]" />
              )}
              <span>{copiedEmail ? 'Adresse copiée' : "Copier l'adresse"}</span>
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-[#DCE4ED] bg-white p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#EFF5FB] border border-[#C6DAEE] text-[#1261C9] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <h2 className="text-base font-display font-bold text-[#071B3A]">
              Informations techniques
            </h2>
          </div>

          <dl className="space-y-2.5 text-xs sm:text-sm">
            <div className="flex items-center justify-between gap-3 border-b border-[#E6ECF2] pb-2">
              <dt className="text-[#5A6B7C]">Nom</dt>
              <dd className="font-bold text-[#071B3A]">BOUTIKA-Pro</dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-[#E6ECF2] pb-2">
              <dt className="text-[#5A6B7C]">Version installée</dt>
              <dd className="font-mono font-bold text-[#071B3A]">{appVersion}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-[#E6ECF2] pb-2">
              <dt className="text-[#5A6B7C]">Identifiant Android</dt>
              <dd className="font-mono font-bold text-[#071B3A]">{ANDROID_APPLICATION_ID}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-[#5A6B7C]">État de la licence</dt>
              <dd className="font-bold text-[#071B3A] inline-flex items-center gap-1.5 text-right">
                <ShieldCheck className="w-4 h-4 text-[#078A32] shrink-0" />
                <span>{getLicenseStatusLabel(licenseSnapshot)}</span>
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
};

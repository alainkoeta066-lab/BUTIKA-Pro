import React, { useState } from 'react';
import {
  ArrowRight,
  Bot,
  Check,
  ChevronDown,
  Lock,
  Menu,
  PackageCheck,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { BOUTIKA_HERO_IMAGE, formatFCFA } from '../../data/boutikaSeed';
import { PlanId, SubscriptionPlan } from '../../types/boutika';
import { BoutikaLogo } from './BoutikaLogo';

interface Props {
  plans: SubscriptionPlan[];
  onStartAuth: (mode: 'register' | 'login', planId?: PlanId) => void;
  onEnterMerchantDemo: () => void;
  onEnterAdminDemo: () => void;
}

const FAQ_ITEMS = [
  {
    q: 'Puis-je tester Boutika AI gratuitement avant de payer ?',
    a: 'Oui. L’Essai Gratuit vous donne accès à votre boutique pendant 2 jours (limité à 100 ventes par jour) pour tester en conditions réelles. Ensuite, passez à une formule mensuelle dès 2 000 F CFA/mois.',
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

export const PublicLanding: React.FC<Props> = ({
  plans,
  onStartAuth,
  onEnterMerchantDemo,
  onEnterAdminDemo,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [demoTab, setDemoTab] = useState<'overview' | 'ai' | 'pos'>('overview');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="min-h-screen bg-white text-slate-900 overflow-x-hidden">
      {/* A. Barre de navigation (3-zone contract) */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-6">
          <a href="#accueil" className="whitespace-nowrap shrink-0">
            <BoutikaLogo />
          </a>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#accueil" className="hover:text-[#080E1E] transition-colors whitespace-nowrap shrink-0">
              Accueil
            </a>
            <a href="#fonctionnalites" className="hover:text-[#080E1E] transition-colors whitespace-nowrap shrink-0">
              Fonctionnalités
            </a>
            <a href="#tarifs" className="hover:text-[#080E1E] transition-colors whitespace-nowrap shrink-0">
              Tarifs
            </a>
            <a href="#comment-ca-marche" className="hover:text-[#080E1E] transition-colors whitespace-nowrap shrink-0">
              Comment ça marche
            </a>
            <button
              type="button"
              onClick={() => onStartAuth('login')}
              className="hover:text-[#080E1E] transition-colors whitespace-nowrap shrink-0"
            >
              Connexion
            </button>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onStartAuth('register', 'decouverte')}
              className="px-2.5 sm:px-4 py-2 sm:py-2.5 min-h-[42px] text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Créer ma boutique
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden min-h-[42px] min-w-[42px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-700 shrink-0"
              aria-label="Menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-2 text-sm font-medium">
            <a
              href="#accueil"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2 text-slate-700"
            >
              Accueil
            </a>
            <a
              href="#fonctionnalites"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2 text-slate-700"
            >
              Fonctionnalités
            </a>
            <a
              href="#tarifs"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2 text-slate-700"
            >
              Tarifs
            </a>
            <a
              href="#comment-ca-marche"
              onClick={() => setMobileMenuOpen(false)}
              className="block py-2 text-slate-700"
            >
              Comment ça marche
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onStartAuth('login');
              }}
              className="block w-full text-left py-2 text-blue-600 font-semibold"
            >
              Connexion à mon espace
            </button>
            <div className="pt-2 border-t border-slate-200 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onEnterMerchantDemo();
                }}
                className="w-full py-2.5 px-3 min-h-[42px] text-xs font-semibold text-white bg-[#080E1E] rounded-lg text-center"
              >
                Ouvrir mon espace Commerçant
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onEnterAdminDemo();
                }}
                className="w-full py-2.5 px-3 min-h-[42px] text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg text-center"
              >
                Console Admin Générale
              </button>
            </div>
          </div>
        )}
      </header>

      {/* B. Section principale (Hero) */}
      <section id="accueil" className="bg-[#080E1E] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="flex flex-wrap items-center gap-2 text-xs text-blue-200">
                <span>Burkina Faso &amp; Afrique francophone</span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-400 font-medium">Plateforme SaaS sur abonnement</span>
                <span aria-hidden="true">·</span>
                <span>Devise F CFA</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-display font-bold tracking-tight leading-[1.12] [text-wrap:balance]">
                Votre boutique mérite un assistant intelligent.
              </h1>

              <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-xl">
                Gérez vos stocks, vos ventes et vos clients. Laissez Boutika AI vous accompagner au quotidien.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                <a
                  href="#demonstration"
                  className="inline-flex items-center justify-center gap-2 px-5 py-3.5 min-h-[48px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
                >
                  <span>Découvrir Boutika AI</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </a>
                <a
                  href="#tarifs"
                  className="inline-flex items-center justify-center gap-2 px-5 py-3.5 min-h-[48px] text-sm font-semibold text-white border border-slate-600 hover:border-amber-400 hover:text-amber-300 rounded-lg transition-colors whitespace-nowrap"
                >
                  <span>Choisir mon abonnement</span>
                </a>
              </div>

              <div className="pt-6 border-t border-slate-800 grid grid-cols-3 gap-4 text-xs text-slate-300">
                <div>
                  <p className="font-mono text-base font-bold text-white tabular-nums">2 000 F CFA</p>
                  <p className="text-slate-400 mt-0.5">Abonnement dès / mois</p>
                </div>
                <div>
                  <p className="font-mono text-base font-bold text-amber-400">Orange · Moov</p>
                  <p className="text-slate-400 mt-0.5">Paiements adaptés BF</p>
                </div>
                <div>
                  <p className="font-mono text-base font-bold text-emerald-400">Français · IA</p>
                  <p className="text-slate-400 mt-0.5">Mooré &amp; Dioula prévus</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[300px] lg:min-h-[440px] rounded-2xl overflow-hidden border border-slate-800 bg-slate-900 relative">
                <img
                  src={BOUTIKA_HERO_IMAGE}
                  alt="Commerçante utilisant Boutika AI sur tablette dans sa boutique"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 p-6 bg-gradient-to-t from-[#080E1E] via-[#080E1E]/60 to-transparent">
                  <p className="text-xs text-amber-400 font-medium">Espace boutique isolé · Sauvegarde Cloud Google</p>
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
      <section id="fonctionnalites" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-20 space-y-10">
        <div className="max-w-2xl space-y-3">
          <p className="text-xs font-semibold text-blue-600">Fonctionnalités métier</p>
          <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#080E1E] [text-wrap:balance]">
            Conçue pour le rythme réel des commerçants, sans complexité technique.
          </h2>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            Fini les cahiers perdus et les calculs approximatifs. Chaque vente, dépense et entrée de stock est structurée automatiquement.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <div className="md:col-span-7 rounded-2xl border border-slate-200 bg-slate-50 p-6 sm:p-7 space-y-4">
            <div className="w-10 h-10 rounded-lg bg-[#080E1E] text-amber-400 flex items-center justify-center">
              <Bot className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-display font-bold text-[#080E1E]">
              Assistant commercial en langage naturel
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Parlez à Boutika AI comme à un gérant adjoint : « Ajoute 10 pagnes à 12 000 F », « Combien de sacs reste-t-il ? » ou « Fais-moi le bilan de la journée ». L’assistant vérifie toujours vos chiffres réels et demande confirmation avant de modifier votre stock.
            </p>
            <div className="pt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
              <span>Français actif</span>
              <span aria-hidden="true">·</span>
              <span>Mooré prévu</span>
              <span aria-hidden="true">·</span>
              <span>Dioula prévu</span>
            </div>
          </div>

          <div className="md:col-span-5 rounded-2xl border border-slate-200 bg-white p-6 sm:p-7 space-y-4">
            <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <PackageCheck className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-display font-bold text-[#080E1E]">
              Produits, entrées/sorties &amp; alertes
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Chaque article possède son prix d’achat, son prix de vente et son seuil d’alerte. Le stock n’est déduit qu’après validation réelle de la vente ou commande.
            </p>
          </div>

          <div className="md:col-span-5 rounded-2xl border border-slate-200 bg-white p-6 sm:p-7 space-y-4">
            <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <Wallet className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-display font-bold text-[#080E1E]">
              Caisse multi-paiements Burkina Faso
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Enregistrez vos encaissements en Espèces, Orange Money, Moov Money ou Carte bancaire avec suivi des remises et annulations tracées.
            </p>
          </div>

          <div className="md:col-span-7 rounded-2xl border border-slate-200 bg-[#080E1E] text-white p-6 sm:p-7 space-y-4">
            <div className="w-10 h-10 rounded-lg bg-blue-600/20 text-blue-400 border border-blue-500/30 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-display font-bold">
              Isolation stricte &amp; contrôle des accès
            </h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              Chaque boutique dispose d’un identifiant unique. Contrôle d’abonnement actif côté serveur, limitation des appareils simultanés, historique des connexions et déconnexion des autres sessions en un clic.
            </p>
          </div>
        </div>
      </section>

      {/* D. Démonstration visuelle du tableau de bord */}
      <section id="demonstration" className="bg-slate-50 border-y border-slate-200 py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-semibold text-blue-600">Aperçu de l’interface commerçant</p>
              <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#080E1E]">
                Exemple d’organisation d’une boutique sur BOUTIKA AI
              </h2>
              <p className="text-sm text-slate-600">
                À l’inscription, vous remplissez votre identité et recevez un espace vierge (0 produit, 0 vente) sauvegardé automatiquement sur votre compte Google.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onStartAuth('register', 'decouverte')}
                className="px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#080E1E] hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                Créer ma boutique vierge
              </button>
              <button
                type="button"
                onClick={onEnterAdminDemo}
                className="px-4 py-2.5 min-h-[44px] text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
              >
                Console Admin Générale
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="bg-[#080E1E] text-white px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-sm font-display font-bold">Exemple · Boutique connectée</p>
                <p className="text-xs text-slate-400">
                  Aperçu illustratif · Votre propre boutique démarre vierge avec sauvegarde Cloud
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-900 rounded-lg border border-slate-800">
                <button
                  type="button"
                  onClick={() => setDemoTab('overview')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    demoTab === 'overview' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Chiffres du jour
                </button>
                <button
                  type="button"
                  onClick={() => setDemoTab('ai')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    demoTab === 'ai' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Assistant IA
                </button>
                <button
                  type="button"
                  onClick={() => setDemoTab('pos')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    demoTab === 'pos' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Caisse &amp; Stock
                </button>
              </div>
            </div>

            <div className="p-6">
              {demoTab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                      <p className="text-xs text-slate-500">Chiffre d’affaires du jour</p>
                      <p className="text-xl font-display font-bold text-[#080E1E] font-mono tabular-nums mt-1">
                        45 000 F CFA
                      </p>
                      <p className="text-xs text-emerald-700 mt-1">2 ventes validées</p>
                    </div>
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                      <p className="text-xs text-slate-500">Marge brute du jour</p>
                      <p className="text-xl font-display font-bold text-emerald-700 font-mono tabular-nums mt-1">
                        +13 500 F CFA
                      </p>
                      <p className="text-xs text-slate-500 mt-1">CA 45 000 − CMV 31 500 F CFA</p>
                    </div>
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                      <p className="text-xs text-slate-500">Commandes en cours</p>
                      <p className="text-xl font-display font-bold text-[#080E1E] font-mono tabular-nums mt-1">
                        2
                      </p>
                      <p className="text-xs text-slate-500 mt-1">1 en préparation · 1 en attente</p>
                    </div>
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                      <p className="text-xs text-slate-500">Alertes de stock</p>
                      <p className="text-xl font-display font-bold text-amber-600 font-mono tabular-nums mt-1">
                        2 produits
                      </p>
                      <p className="text-xs text-slate-500 mt-1">Boubou Brodé, Sac Cabas</p>
                    </div>
                  </div>
                </div>
              )}

              {demoTab === 'ai' && (
                <div className="space-y-3 max-w-2xl">
                  <div className="flex justify-end">
                    <div className="bg-blue-600 text-white text-sm px-4 py-2.5 rounded-xl">
                      « Quels produits sont presque terminés et quelles sont mes ventes aujourd’hui ? »
                    </div>
                  </div>
                  <div className="bg-slate-100 border border-slate-200 text-slate-800 text-sm px-4 py-3 rounded-xl space-y-2">
                    <p className="font-semibold text-[#080E1E]">Boutika AI (exemple de réponse sur votre boutique) :</p>
                    <p>
                      Aujourd’hui, vous avez réalisé 2 ventes pour un total de <strong>45 000 F CFA</strong> (30 000 F CFA via Orange Money et 15 000 F CFA via Moov Money).
                    </p>
                    <p>
                      Deux articles sont sous le seuil d’alerte : <strong>Boubou Brodé Royal</strong> (4 restants) et <strong>Sac Cabas Cuir Ouaga</strong> (3 restants).
                    </p>
                  </div>
                </div>
              )}

              {demoTab === 'pos' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                  <div className="p-4 rounded-xl border border-slate-200 space-y-1">
                    <p className="font-semibold text-[#080E1E]">Pagne Wax Prestige</p>
                    <p className="text-xs text-slate-500">Tissus &amp; Pagnes · 28 en stock</p>
                    <p className="font-mono font-bold text-blue-600 pt-1">12 000 F CFA</p>
                  </div>
                  <div className="p-4 rounded-xl border border-slate-200 space-y-1">
                    <p className="font-semibold text-[#080E1E]">Sac à main Élégance</p>
                    <p className="text-xs text-slate-500">Maroquinerie · 6 en stock</p>
                    <p className="font-mono font-bold text-blue-600 pt-1">15 000 F CFA</p>
                  </div>
                  <div className="p-4 rounded-xl border border-slate-200 space-y-1">
                    <p className="font-semibold text-[#080E1E]">Boubou Brodé Royal</p>
                    <p className="text-xs text-amber-700 font-medium">Stock faible · 4 restants</p>
                    <p className="font-mono font-bold text-blue-600 pt-1">28 000 F CFA</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* E. Section des tarifs */}
      <section id="tarifs" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-20 space-y-10">
        <div className="max-w-2xl space-y-3">
          <p className="text-xs font-semibold text-blue-600">Abonnements SaaS · Essai gratuit 2 jours</p>
          <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#080E1E] [text-wrap:balance]">
            Des formules transparentes en F CFA, adaptées à chaque taille de boutique.
          </h2>
          <p className="text-sm sm:text-base text-slate-600">
            Testez gratuitement pendant 2 jours (100 ventes/jour max), puis activez une formule mensuelle (Standard, Premium ou Business).
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
          {plans.map((plan) => {
            const isHighlighted = Boolean(plan.highlighted);
            return (
              <div
                key={plan.id}
                className={`rounded-2xl p-6 flex flex-col justify-between border ${
                  isHighlighted
                    ? 'bg-[#080E1E] text-white border-amber-500/60'
                    : 'bg-white text-slate-900 border-slate-200'
                }`}
              >
                <div className="space-y-4">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-display font-bold">{plan.name}</h3>
                      {isHighlighted && (
                        <span className="text-[11px] font-semibold text-amber-400">Recommandée</span>
                      )}
                    </div>
                    <p className={`text-xs leading-relaxed ${isHighlighted ? 'text-slate-300' : 'text-slate-500'}`}>
                      {plan.tagline}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-slate-200/20">
                    <p className="text-2xl font-display font-bold font-mono tabular-nums">
                      {formatFCFA(plan.priceFCFA)}
                    </p>
                    <p className={`text-xs mt-0.5 ${isHighlighted ? 'text-slate-400' : 'text-slate-500'}`}>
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
                          <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        ) : (
                          <Lock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        )}
                        <span className={isHighlighted ? 'text-slate-200' : 'text-slate-600'}>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-6">
                  {plan.dashboardAccess ? (
                    <button
                      type="button"
                      onClick={() => onStartAuth('register', plan.id)}
                      className={`w-full py-2.5 min-h-[44px] text-sm font-semibold rounded-lg transition-colors ${
                        isHighlighted
                          ? 'bg-amber-500 hover:bg-amber-400 text-[#080E1E]'
                          : 'bg-blue-600 hover:bg-blue-700 text-white'
                      }`}
                    >
                      {plan.priceFCFA === 0
                        ? 'Tester 2 jours gratuits'
                        : `Choisir ${plan.name.replace('Formule ', '')}`}
                    </button>
                  ) : (
                    <a
                      href="#demonstration"
                      className="w-full py-2.5 min-h-[44px] text-sm font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 flex items-center justify-center"
                    >
                      Voir l’aperçu public
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* F. Section des avantages & Comment ça marche */}
      <section id="comment-ca-marche" className="bg-slate-50 border-y border-slate-200 py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-semibold text-blue-600">Comment ça marche</p>
              <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#080E1E]">
                Ouvrez votre boutique en 4 étapes claires.
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Un parcours pensé pour aller vite sur téléphone Android comme sur ordinateur, avec validation fiable du paiement avant ouverture de l’espace privé.
              </p>
              <div className="pt-2 space-y-3 text-sm text-slate-700">
                <div className="flex items-center gap-2.5">
                  <Smartphone className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Ergonomie tactile pensée pour les smartphones des gérants</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Calcul automatique du bénéfice estimé et des alertes stock</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                {
                  step: '01. Identité & Compte Google',
                  desc: 'Renseignez votre identité (nom, téléphone, ville) et connectez votre compte Google pour la sauvegarde Cloud automatique.',
                },
                {
                  step: '02. Choisir votre formule',
                  desc: 'Démarrez avec 2 jours gratuits (100 ventes/jour) ou choisissez Standard, Premium ou Business.',
                },
                {
                  step: '03. Créer votre boutique vierge',
                  desc: 'Votre espace s’ouvre vierge (0 produit, 0 vente), prêt pour enregistrer vos articles réels.',
                },
                {
                  step: '04. Sauvegarde Cloud continue',
                  desc: 'Vos données sont sauvegardées en continu sur votre compte Google et restent accessibles directement à chaque ouverture.',
                },
              ].map((item) => (
                <div key={item.step} className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
                  <h3 className="text-sm font-display font-bold text-[#080E1E]">{item.step}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* G. Questions fréquentes */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 py-16 lg:py-20 space-y-8">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-blue-600">Questions fréquentes</p>
          <h2 className="text-2xl sm:text-3xl font-display font-bold text-[#080E1E]">
            Tout savoir avant de démarrer
          </h2>
        </div>

        <div className="divide-y divide-slate-200 border-y border-slate-200">
          {FAQ_ITEMS.map((item, idx) => {
            const open = openFaq === idx;
            return (
              <div key={item.q} className="py-4">
                <button
                  type="button"
                  onClick={() => setOpenFaq(open ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 text-left py-1"
                >
                  <span className="text-sm sm:text-base font-semibold text-[#080E1E]">{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                      open ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {open && (
                  <p className="pt-2.5 text-sm text-slate-600 leading-relaxed">{item.a}</p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* H. Pied de page */}
      <footer className="bg-[#080E1E] text-slate-300 border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-5 space-y-3">
            <BoutikaLogo dark />
            <p className="text-xs text-slate-400 leading-relaxed max-w-sm">
              Plateforme SaaS de gestion commerciale intelligente conçue pour les commerçants du Burkina Faso et d’Afrique francophone.
            </p>
          </div>

          <div className="md:col-span-3 space-y-2 text-xs">
            <p className="font-semibold text-white">Navigation</p>
            <div className="space-y-1.5 text-slate-400">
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
                onClick={onEnterMerchantDemo}
                className="block text-left text-blue-400 hover:text-blue-300 font-medium"
              >
                Ouvrir mon espace Commerçant
              </button>
              <button
                type="button"
                onClick={onEnterAdminDemo}
                className="block text-left text-amber-400 hover:text-amber-300 font-medium"
              >
                Accéder à l’Administration Générale BOUTIKA AI
              </button>
              <button
                type="button"
                onClick={() => onStartAuth('register', 'decouverte')}
                className="block text-left text-slate-300 hover:text-white"
              >
                Créer ma boutique vierge (Essai 2 jours)
              </button>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-800/80">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
            <span>© 2026 BOUTIKA AI · Tous droits réservés</span>
            <span>Ouagadougou, Burkina Faso · Paiements F CFA</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

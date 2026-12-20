import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { isDynamicImportError } from '../utils/lazyWithRetry';

interface State {
  hasError: boolean;
  message: string;
  isModuleLoadError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isModuleLoadError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'Une erreur inattendue est survenue.',
      isModuleLoadError: isDynamicImportError(error),
    };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'Une erreur technique est survenue lors de la communication avec la base de données.';
      if (this.state.isModuleLoadError) {
        friendly =
          'Le chargement de cet écran a été interrompu (reconnexion ou mise à jour du serveur en cours). Appuyez sur « Recharger l’application » pour continuer.';
      } else {
        try {
          const parsed = JSON.parse(this.state.message);
          if (parsed?.error) {
            friendly = `Accès ou opération refusée : ${parsed.error}`;
          }
        } catch {
          friendly = this.state.message;
        }
      }

      return (
        <div className="min-h-screen bg-[#F4F7FA] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-xl border border-[#E1E8EF] bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-center gap-3 text-[#C34242]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="text-base font-display font-bold text-[#17324D]">
                Interruption de session
              </h2>
            </div>
            <p className="text-sm text-[#617282] leading-relaxed">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] rounded-xl transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Recharger l&apos;application</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

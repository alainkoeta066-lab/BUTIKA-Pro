import React from 'react';
import { AlertTriangle, Check, Copy, RotateCcw } from 'lucide-react';
import {
  buildBootDiagnosticPayload,
  copyDiagnosticText,
  type BootDiagnosticPayload,
} from '../utils/bootDiagnostics';
import { isDynamicImportError } from '../utils/lazyWithRetry';
import { buildCacheBustUrl, purgeRuntimeAssetCaches } from '../utils/startupRecovery';

interface Props {
  children: React.ReactNode;
  stage?: string;
}

interface State {
  hasError: boolean;
  diagnostic: BootDiagnosticPayload | null;
  isModuleLoadError: boolean;
  copied: boolean;
  copyFailed: boolean;
}

export class ErrorBoundary extends React.Component<Props, State> {
  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      diagnostic: null,
      isModuleLoadError: false,
      copied: false,
      copyFailed: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    const isModuleLoadError = isDynamicImportError(error);
    return {
      hasError: true,
      isModuleLoadError,
      diagnostic: buildBootDiagnosticPayload(error, {
        stage: 'render',
        isModuleLoadError,
      }),
      copied: false,
      copyFailed: false,
    };
  }

  componentDidCatch(error: Error) {
    const stage = this.props.stage || 'render';
    const payload = buildBootDiagnosticPayload(error, {
      stage,
      isModuleLoadError: isDynamicImportError(error),
    });
    if (typeof window !== 'undefined') {
      const bootWin = window as unknown as {
        __BTK_BOOT_STAGE__?: string;
        __BTK_BOOT_ERRORS__?: string[];
        __BTK_BOOT_ERROR_SHOWN__?: boolean;
        __BTK_LAST_REPORT__?: string;
        __BTK_CANCEL_BOOT_WATCHDOG__?: () => void;
      };
      try {
        bootWin.__BTK_BOOT_STAGE__ = `error-boundary:${stage}`;
        bootWin.__BTK_BOOT_ERROR_SHOWN__ = true;
        bootWin.__BTK_LAST_REPORT__ = payload.reportText;
        if (Array.isArray(bootWin.__BTK_BOOT_ERRORS__)) {
          bootWin.__BTK_BOOT_ERRORS__.push(payload.sanitizedMessage);
        }
        bootWin.__BTK_CANCEL_BOOT_WATCHDOG__?.();
      } catch {
        // Ignore si window n'est pas modifiable
      }
    }
    console.error(`[ErrorBoundary:${stage}] ${payload.diagnosticId}: ${payload.sanitizedMessage}`);
  }

  componentWillUnmount() {
    if (this.copyResetTimer !== null) {
      clearTimeout(this.copyResetTimer);
      this.copyResetTimer = null;
    }
  }

  private handleRetry = () => {
    if (this.state.isModuleLoadError && typeof window !== 'undefined') {
      void purgeRuntimeAssetCaches({ unregisterServiceWorkers: true, timeoutMs: 2500 }).finally(
        () => {
          try {
            if (typeof window.location?.replace === 'function' && window.location?.href) {
              window.location.replace(buildCacheBustUrl(window.location.href));
              return;
            }
          } catch {
            // Repli reload simple
          }
          window.location.reload();
        },
      );
      return;
    }
    this.setState({
      hasError: false,
      diagnostic: null,
      isModuleLoadError: false,
      copied: false,
      copyFailed: false,
    });
  };

  private handleCopy = async () => {
    if (!this.state.diagnostic) return;
    const ok = await copyDiagnosticText(this.state.diagnostic.reportText);
    this.setState({ copied: ok, copyFailed: !ok });
    if (this.copyResetTimer !== null) {
      clearTimeout(this.copyResetTimer);
    }
    this.copyResetTimer = setTimeout(() => {
      this.setState({ copied: false, copyFailed: false });
    }, 3000);
  };

  render() {
    if (this.state.hasError && this.state.diagnostic) {
      const d = this.state.diagnostic;
      return (
        <div className="min-h-screen bg-[#F4F7FA] flex items-center justify-center p-5">
          <div className="w-full max-w-md rounded-2xl border border-[#DCE4ED] bg-white p-6 shadow-xs space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FDF1F1] border border-[#ECC0C0] text-[#B83737] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h1 className="text-base font-display font-bold text-[#071B3A] leading-snug">
                  {d.title}
                </h1>
                <p className="text-xs font-mono text-[#5A6B7C]">
                  Diagnostic : <span className="font-semibold text-[#172B3A]">{d.diagnosticId}</span>
                </p>
              </div>
            </div>

            <p className="text-sm text-[#172B3A] leading-relaxed">{d.explanation}</p>

            <div className="rounded-xl border border-[#DCE4ED] bg-[#F7F9FC] p-3 text-xs text-[#5A6B7C] space-y-1 break-words">
              <div className="font-medium text-[#172B3A]">{d.sanitizedMessage}</div>
              <div>{d.environment}</div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={this.handleRetry}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#071B3A] hover:bg-[#102B50] rounded-xl transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Réessayer</span>
              </button>
              <button
                type="button"
                onClick={() => void this.handleCopy()}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-[#172B3A] bg-white border border-[#DCE4ED] hover:bg-[#F4F7FA] rounded-xl transition-colors"
              >
                {this.state.copied ? (
                  <>
                    <Check className="w-4 h-4 text-[#078A32]" />
                    <span>Copié</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>{this.state.copyFailed ? 'Copie impossible' : 'Copier le diagnostic'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

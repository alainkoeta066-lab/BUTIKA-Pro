import { BoutiqueProfile, PaymentMethodBF, PlanId } from '../types/boutika';

export const PENDING_GOOGLE_AUTH_DRAFT_KEY = 'boutika-pending-google-auth-v1';
const DRAFT_MAX_AGE_MS = 15 * 60 * 1000;

export interface PendingGoogleAuthDraft {
  authMode: 'register' | 'login';
  step: 'auth' | 'billing' | 'onboarding';
  planId: PlanId;
  provider?: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
  countryDialCode?: string;
  fullName?: string;
  phone?: string;
  city?: string;
  googleEmailHint?: string;
  boutiqueName?: string;
  logoPreset?: BoutiqueProfile['logoPreset'];
  ownerName?: string;
  boutiquePhone?: string;
  address?: string;
  openingHours?: string;
  category?: string;
  acceptedPayments?: PaymentMethodBF[];
  currency?: string;
  savedAt: number;
}

export interface LocalPhoneAccountSummary {
  accountId: string;
  boutiqueId: string;
  boutiqueName: string;
  ownerName: string;
  phoneDisplay: string;
  city: string;
}

export function loadPendingGoogleAuthDraft(): PendingGoogleAuthDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      window.sessionStorage?.getItem(PENDING_GOOGLE_AUTH_DRAFT_KEY) ??
      window.localStorage?.getItem(PENDING_GOOGLE_AUTH_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingGoogleAuthDraft> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > DRAFT_MAX_AGE_MS) {
      window.sessionStorage?.removeItem(PENDING_GOOGLE_AUTH_DRAFT_KEY);
      window.localStorage?.removeItem(PENDING_GOOGLE_AUTH_DRAFT_KEY);
      return null;
    }
    const mode = parsed.authMode === 'login' ? 'login' : 'register';
    const step =
      parsed.step === 'billing' || parsed.step === 'onboarding' ? parsed.step : 'auth';
    const planId: PlanId =
      parsed.planId === 'standard' ||
      parsed.planId === 'premium' ||
      parsed.planId === 'business'
        ? parsed.planId
        : 'decouverte';
    return {
      ...parsed,
      authMode: mode,
      step,
      planId,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function clearPendingGoogleAuthDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.removeItem(PENDING_GOOGLE_AUTH_DRAFT_KEY);
  } catch {
    // Ignore
  }
  try {
    window.localStorage?.removeItem(PENDING_GOOGLE_AUTH_DRAFT_KEY);
  } catch {
    // Ignore
  }
}

export function savePendingGoogleAuthDraft(draft: PendingGoogleAuthDraft): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(draft);
  try {
    window.sessionStorage?.setItem(PENDING_GOOGLE_AUTH_DRAFT_KEY, serialized);
  } catch {
    // Ignore si sessionStorage est restreint
  }
  try {
    window.localStorage?.setItem(PENDING_GOOGLE_AUTH_DRAFT_KEY, serialized);
  } catch {
    // Ignore si localStorage est restreint
  }
}

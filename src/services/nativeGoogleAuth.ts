import { type User } from 'firebase/auth';

export const GOOGLE_WEB_CLIENT_ID = '';

export const GOOGLE_CLOUD_UNAVAILABLE_NON_BLOCKING_MSG =
  'La connexion Google est désactivée pour les commerçants. Votre boutique fonctionne 100 % en local avec votre numéro de téléphone et votre code PIN personnel.';

export const CLOUD_FALLBACK_TO_LOCAL_MSG =
  'Votre boutique est enregistrée en mode local autonome sur cet appareil avec votre numéro de téléphone et votre code PIN personnel. Pensez à exporter une sauvegarde chiffrée (.boutika) régulièrement.';

export const CLOUD_UNAVAILABLE_LOCAL_MODE_MSG =
  'Le service Cloud est indisponible pour le moment. Vos données locales sont conservées : les ventes, stocks et opérations locales restent accessibles. La synchronisation et les services en ligne sont temporairement désactivés.';

export const LOCAL_MODE_BACKUP_REMINDER =
  'En mode local, vos données restent sur cet appareil. Le numéro et le code PIN ne suffisent pas à récupérer une boutique perdue sans sauvegarde chiffrée (.boutika).';

export interface NativeGoogleSignInResult {
  user: User;
  uid: string;
  email: string | null;
  displayName: string | null;
  photoUrl: string | null;
}

export function hasCapacitorGoogleAuthBridge(): boolean {
  return false;
}

function createMerchantGoogleDisabledError(): Error & { code: string } {
  return Object.assign(
    new Error(
      'L’authentification Google est désactivée pour les commerçants. Utilisez votre numéro de téléphone et votre code PIN personnel.',
    ),
    { code: 'auth/merchant-google-disabled' },
  );
}

export async function signInWithCapacitorGoogleAuthPlugin(): Promise<NativeGoogleSignInResult> {
  throw createMerchantGoogleDisabledError();
}

export async function signInWithNativeGoogle(): Promise<NativeGoogleSignInResult> {
  throw createMerchantGoogleDisabledError();
}

export async function signOutNativeGoogle(): Promise<void> {
  // Aucune session Google native commerçant à fermer.
}

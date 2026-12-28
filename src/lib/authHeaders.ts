import { auth } from './firebase';

/**
 * Retrieves the currently signed-in user's Firebase ID token so backend endpoints
 * can cryptographically verify privileged claims instead of trusting client flags.
 * Always resolves quickly (returns null if signed out or offline).
 */
export async function getCurrentFirebaseIdToken(): Promise<string | null> {
  try {
    const user = auth?.currentUser;
    if (!user) return null;
    const tokenPromise = user.getIdToken(false);
    const timeoutPromise = new Promise<null>((resolve) => {
      globalThis.setTimeout(() => resolve(null), 1800);
    });
    const token = await Promise.race([tokenPromise, timeoutPromise]);
    return typeof token === 'string' && token.length > 0 ? token : null;
  } catch {
    return null;
  }
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const token = await getCurrentFirebaseIdToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

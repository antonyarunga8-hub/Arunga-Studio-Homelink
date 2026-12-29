import type { Env } from '../../config/env';
import { HttpError, unauthorized } from '../../lib/errors';

/**
 * Firebase Authentication identity verification. Firebase handles identity
 * only; Home Link keeps its own authorization (households, roles) in MongoDB.
 *
 * Credentials come from GOOGLE_APPLICATION_CREDENTIALS / the platform's
 * secret store — never from the repository.
 *
 * Verification status: implemented, NOT verified against a live Firebase
 * project (no project credentials were available during development).
 */
let authPromise: Promise<import('firebase-admin/auth').Auth> | null = null;

async function getFirebaseAuth(env: Env) {
  authPromise ??= (async () => {
    const { initializeApp, getApps, applicationDefault } = await import('firebase-admin/app');
    const { getAuth } = await import('firebase-admin/auth');
    const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId: env.FIREBASE_PROJECT_ID });
    return getAuth(app);
  })();
  return authPromise;
}

/** Signs the person out everywhere; `verifyIdToken` below checks for revocation. */
export async function revokeFirebaseSessions(env: Env, uid: string) {
  await (await getFirebaseAuth(env)).revokeRefreshTokens(uid);
}

export async function verifyFirebaseIdToken(env: Env, idToken: string) {
  const auth = await getFirebaseAuth(env);
  try {
    // checkRevoked=true honours session revocation done in Firebase.
    const decoded = await auth.verifyIdToken(idToken, true);
    if (!decoded.email || !decoded.email_verified) throw unauthorized('A verified email address is required');
    return { uid: decoded.uid, email: decoded.email.toLowerCase(), name: decoded.name as string | undefined };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw unauthorized('Invalid or expired identity token');
  }
}

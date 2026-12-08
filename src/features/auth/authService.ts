import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import type { Language } from '../../i18n';
import { auth, isFirebaseConfigured } from '../../lib/firebase';

export interface AuthUserProfile {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export function toAuthUserProfile(user: User): AuthUserProfile {
  return {
    uid: user.uid,
    email: user.email ?? null,
    displayName: user.displayName ?? null,
    photoURL: user.photoURL ?? null,
  };
}

export function getUserInitials(user: AuthUserProfile | null): string {
  if (!user) return 'U';
  const source = (user.displayName || user.email || 'U').trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function mapFirebaseAuthError(error: unknown, language: Language): string {
  const code =
    error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
      ? error.code
      : '';

  const hi = language === 'hi';

  switch (code) {
    case 'auth/popup-blocked':
      return hi
        ? 'ब्राउज़र ने साइन-इन पॉपअप ब्लॉक कर दिया। कृपया इस साइट के लिए पॉपअप अनुमति दें या ईमेल से साइन इन करें।'
        : 'Sign-in popup was blocked by your browser. Allow popups for this site or sign in with email.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return hi
        ? 'साइन-इन पॉपअप पूरा होने से पहले बंद कर दिया गया।'
        : 'Sign-in popup was closed before finishing.';
    case 'auth/unauthorized-domain':
      return hi
        ? 'यह डोमेन Firebase Authorized Domains में जुड़ा नहीं है। अभी के लिए डेमो मोड में जारी रखें।'
        : 'This domain is not yet added to Firebase Authorized Domains. You can continue in Demo Mode right now.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return hi
        ? 'ईमेल या पासवर्ड सही नहीं है। कृपया दोबारा जांचें।'
        : 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/invalid-email':
      return hi
        ? 'कृपया एक मान्य ईमेल पता दर्ज करें।'
        : 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return hi
        ? 'इस ईमेल से पहले से एक खाता मौजूद है। कृपया साइन इन करें।'
        : 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return hi
        ? 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।'
        : 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return hi
        ? 'बहुत अधिक प्रयास किए गए। कृपया कुछ मिनट बाद पुनः प्रयास करें।'
        : 'Too many attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return hi
        ? 'नेटवर्क कनेक्शन उपलब्ध नहीं है। आप ऑफ़लाइन डेमो मोड में जारी रख सकते हैं।'
        : 'Network request failed. You can continue offline in Demo Mode.';
    case 'auth/operation-not-allowed':
      return hi
        ? 'यह साइन-इन विधि Firebase Console में सक्रिय नहीं है।'
        : 'This sign-in method is not enabled in the Firebase Console.';
    case 'auth/not-configured':
      return hi
        ? 'Firebase कुंजियाँ अभी सेट नहीं हैं। कृपया नीचे डेमो मोड चुनें।'
        : 'Firebase keys are not configured in this environment. Continue in Demo Mode below.';
    default:
      return hi
        ? 'साइन-इन पूरा नहीं हो सका। कृपया पुनः प्रयास करें या डेमो मोड उपयोग करें।'
        : 'Authentication could not be completed. Please retry or use Demo Mode.';
  }
}

function makeUnconfiguredError(): Error & { code: string } {
  const err = new Error('Firebase Auth is not configured.') as Error & { code: string };
  err.code = 'auth/not-configured';
  return err;
}

export async function signInWithGoogle(): Promise<AuthUserProfile> {
  if (!auth || !isFirebaseConfigured) {
    throw makeUnconfiguredError();
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return toAuthUserProfile(cred.user);
}

export async function signInWithEmail(
  email: string,
  password: string,
): Promise<AuthUserProfile> {
  if (!auth || !isFirebaseConfigured) {
    throw makeUnconfiguredError();
  }
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return toAuthUserProfile(cred.user);
}

export async function createAccountWithEmail(
  email: string,
  password: string,
  displayName?: string,
): Promise<AuthUserProfile> {
  if (!auth || !isFirebaseConfigured) {
    throw makeUnconfiguredError();
  }
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = displayName?.trim();
  if (cleanName) {
    try {
      await updateProfile(cred.user, { displayName: cleanName.slice(0, 80) });
    } catch {
      // Non-fatal profile update failure; account is still authenticated.
    }
  }
  return {
    uid: cred.user.uid,
    email: cred.user.email ?? email.trim(),
    displayName: cleanName || cred.user.displayName || null,
    photoURL: cred.user.photoURL ?? null,
  };
}

export async function resetPasswordEmail(email: string): Promise<void> {
  if (!auth || !isFirebaseConfigured) {
    throw makeUnconfiguredError();
  }
  await sendPasswordResetEmail(auth, email.trim());
}

export async function signOutUser(): Promise<void> {
  if (!auth || !isFirebaseConfigured) {
    return;
  }
  await signOut(auth);
}

export function subscribeToAuthState(
  onUser: (user: AuthUserProfile | null) => void,
): () => void {
  if (!auth || !isFirebaseConfigured) {
    return () => {};
  }
  return onAuthStateChanged(auth, (firebaseUser) => {
    onUser(firebaseUser ? toAuthUserProfile(firebaseUser) : null);
  });
}

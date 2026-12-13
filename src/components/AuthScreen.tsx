import { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { Mail, Lock, User as UserIcon } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { STARTER_VISUALS } from '../services/firestoreService';
import {
  hasLocalAccount,
  isFirebaseDomainOrPreviewBlocked,
  signInWithLocalFallback,
  signUpWithLocalFallback,
} from '../services/localAuthService';
import { LanguageCode } from '../types';
import { TRANSLATIONS } from '../i18n/translations';
import { PWAInstallButton } from './PWAInstallButton';
import { PasswordInput } from './PasswordInput';

interface AuthScreenProps {
  language: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
}

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Console yet. Enable it under Authentication → Sign-in method, or use Google Sign-In.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your credentials.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed.';
  }
}

export function AuthScreen({ language, onChangeLanguage }: AuthScreenProps) {
  const t = TRANSLATIONS[language];
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      if (isFirebaseDomainOrPreviewBlocked(err)) {
        try {
          const fallbackEmail = email.trim().toLowerCase() || 'creator@sltiktok.lk';
          signInWithLocalFallback({
            email: fallbackEmail,
            password: password || '',
            displayName: displayName.trim() || 'SL Creator',
          });
          setInfoMsg('Signed in with preview local persistence.');
          return;
        } catch (localErr) {
          setErrorMsg(localErr instanceof Error ? localErr.message : 'Preview sign-in failed.');
          return;
        }
      }
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const cleanedEmail = email.trim().toLowerCase();
    if (!cleanedEmail) {
      setErrorMsg('Please enter your email address.');
      return;
    }

    if (mode === 'signup') {
      if (password.length < 6) {
        setErrorMsg('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Passwords do not match.');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, cleanedEmail, password);
        const cleanName = displayName.trim().slice(0, 64);
        if (cleanName) {
          await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
        }
        await sendEmailVerification(cred.user).catch(() => {});
        setInfoMsg(
          `Account created! We sent a verification link to ${cleanedEmail}. Please verify your email to continue.`
        );
      } else {
        await signInWithEmailAndPassword(auth, cleanedEmail, password);
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const canFallbackLocal =
        isFirebaseDomainOrPreviewBlocked(err) ||
        (mode === 'signin' &&
          hasLocalAccount(cleanedEmail) &&
          (code === 'auth/invalid-credential' ||
            code === 'auth/user-not-found' ||
            code === 'auth/wrong-password'));

      if (canFallbackLocal) {
        try {
          if (mode === 'signup') {
            signUpWithLocalFallback({
              email: cleanedEmail,
              password,
              displayName: displayName.trim() || undefined,
            });
          } else {
            signInWithLocalFallback({
              email: cleanedEmail,
              password,
              requireExisting: hasLocalAccount(cleanedEmail) && !isFirebaseDomainOrPreviewBlocked(err),
            });
          }
          return;
        } catch (localErr) {
          setErrorMsg(localErr instanceof Error ? localErr.message : 'Local sign-in failed.');
          return;
        }
      }
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    const cleanedEmail = email.trim().toLowerCase();
    if (!cleanedEmail) {
      setErrorMsg('Enter your email address above first to receive a password reset link.');
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, cleanedEmail);
      setInfoMsg(`Password reset email sent to ${cleanedEmail}.`);
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-white flex flex-col">
      <header className="w-full max-w-7xl mx-auto px-6 py-5 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 shrink-0">
          <img
            src="/pwa-192x192.png?v=3"
            alt="SL TIKTOK"
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-xl object-cover border border-white/10"
          />
          <span className="font-display text-xl font-extrabold tracking-tight whitespace-nowrap">
            {t.brand}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <PWAInstallButton language={language} compact />
          <div className="flex items-center gap-1 p-1 bg-[#141418] rounded-lg border border-white/10">
            <button
              type="button"
              onClick={() => onChangeLanguage('en')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                language === 'en' ? 'bg-[#E51937] text-white' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => onChangeLanguage('si')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                language === 'si' ? 'bg-[#E51937] text-white' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              සිංහල
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-5 space-y-5">
          <div className="space-y-3">
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight leading-[1.1] text-balance">
              {t.authTitle}
            </h1>
            <p className="text-sm sm:text-base text-[#A1A1AA] leading-relaxed max-w-md">
              {t.authSubtitle}
            </p>
          </div>

          <div className="bg-[#141418] border border-white/10 rounded-2xl p-5 space-y-4 max-w-md shadow-2xl">
            {/* Sign In / Sign Up Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-black rounded-xl border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className={`py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  mode === 'signin' ? 'bg-[#FE2C55] text-white' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className={`py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  mode === 'signup' ? 'bg-[#FE2C55] text-white' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleEmailAuth} className="space-y-3">
              {mode === 'signup' && (
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-[#A1A1AA] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Display Name"
                    maxLength={64}
                    className="w-full min-h-[44px] bg-black border border-white/10 rounded-xl pl-10 pr-3.5 text-sm text-white placeholder:text-[#71717A] focus:outline-none focus:border-[#FE2C55]"
                  />
                </div>
              )}

              <div className="relative">
                <Mail className="w-4 h-4 text-[#A1A1AA] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full min-h-[44px] bg-black border border-white/10 rounded-xl pl-10 pr-3.5 text-sm text-white placeholder:text-[#71717A] focus:outline-none focus:border-[#FE2C55]"
                />
              </div>

              <PasswordInput
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                leftIcon={<Lock className="w-4 h-4 text-[#A1A1AA]" />}
                className="w-full min-h-[44px] bg-black border border-white/10 rounded-xl pl-10 text-sm text-white placeholder:text-[#71717A] focus:outline-none focus:border-[#FE2C55]"
              />

              {mode === 'signup' && (
                <PasswordInput
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm Password"
                  leftIcon={<Lock className="w-4 h-4 text-[#A1A1AA]" />}
                  className="w-full min-h-[44px] bg-black border border-white/10 rounded-xl pl-10 text-sm text-white placeholder:text-[#71717A] focus:outline-none focus:border-[#FE2C55]"
                />
              )}

              {mode === 'signin' && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    disabled={loading}
                    className="text-xs text-[#20D5EC] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[44px] px-6 py-2.5 bg-[#FE2C55] hover:bg-[#E51937] disabled:opacity-60 text-white font-bold text-sm rounded-xl transition-colors cursor-pointer"
              >
                {loading
                  ? t.authSigningIn
                  : mode === 'signup'
                  ? 'Sign Up with Email'
                  : 'Sign In with Email'}
              </button>
            </form>

            <div className="relative flex items-center py-1">
              <div className="flex-1 border-t border-white/10" />
              <span className="px-3 text-[11px] uppercase tracking-wider text-[#71717A]">or</span>
              <div className="flex-1 border-t border-white/10" />
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="w-full min-h-[44px] px-6 py-2.5 bg-black hover:bg-[#1C1C21] border border-white/15 disabled:opacity-60 text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-3 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              <span>{t.authGoogle}</span>
            </button>

            {infoMsg && (
              <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2 leading-relaxed">
                {infoMsg}
              </p>
            )}

            {errorMsg && (
              <p className="text-xs text-[#FF4D4F] bg-[#FF4D4F]/10 border border-[#FF4D4F]/30 rounded-lg px-3 py-2 leading-relaxed">
                {errorMsg}
              </p>
            )}

            <p className="text-[11px] text-[#71717A] leading-relaxed">{t.authNotice}</p>
          </div>
        </div>

        <div className="lg:col-span-7 grid grid-cols-3 gap-4 items-stretch">
          <div className="relative rounded-2xl overflow-hidden aspect-[9/16] bg-[#141418] border border-white/10">
            <img
              src={STARTER_VISUALS.colombo}
              alt="Colombo Lotus Tower skyline at night"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
            <div className="absolute bottom-3 left-3 right-3 text-xs font-medium text-white">
              @colombo_nights
            </div>
          </div>

          <div className="relative rounded-2xl overflow-hidden aspect-[9/16] bg-[#141418] border border-white/10 translate-y-4">
            <img
              src={STARTER_VISUALS.kandy}
              alt="Traditional Kandyan dancer in crimson attire"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
            <div className="absolute bottom-3 left-3 right-3 text-xs font-medium text-white">
              @kandy_heritage
            </div>
          </div>

          <div className="relative rounded-2xl overflow-hidden aspect-[9/16] bg-[#141418] border border-white/10">
            <img
              src={STARTER_VISUALS.galle}
              alt="Galle Fort lighthouse at sunset"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
            <div className="absolute bottom-3 left-3 right-3 text-xs font-medium text-white">
              @galle_horizon
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

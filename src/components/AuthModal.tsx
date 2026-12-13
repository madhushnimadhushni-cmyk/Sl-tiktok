import React, { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { Lock, Mail, Sparkles, User as UserIcon, X } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { ensureUserProfile } from '../services/firestoreService';
import {
  hasLocalAccount,
  isFirebaseDomainOrPreviewBlocked,
  signInWithLocalFallback,
  signUpWithLocalFallback,
} from '../services/localAuthService';
import { LanguageCode, UserProfile } from '../types';
import { TRANSLATIONS } from '../i18n/translations';
import { PasswordInput } from './PasswordInput';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'signin' | 'signup';
  reason?: string | null;
  language: LanguageCode;
  onClose: () => void;
  onAuthenticated: (profile: UserProfile) => void;
  onNotify: (msg: string) => void;
}

function mapAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your credentials.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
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

export function AuthModal({
  open,
  initialMode = 'signin',
  reason,
  language,
  onClose,
  onAuthenticated,
  onNotify,
}: AuthModalProps) {
  const t = TRANSLATIONS[language];
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setErrorMsg(null);
    setInfoMsg(null);
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const cleanedEmail = email.trim().toLowerCase();
    if (!cleanedEmail) {
      setErrorMsg('Please enter your email address.');
      return;
    }

    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signup' && password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'signup') {
        try {
          const cred = await createUserWithEmailAndPassword(auth, cleanedEmail, password);
          const cleanName = displayName.trim().slice(0, 64);
          if (cleanName) {
            await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
          }
          const localProfile = signUpWithLocalFallback({
            email: cleanedEmail,
            password,
            displayName: cleanName || undefined,
          });
          const profile = cred.user.emailVerified
            ? await ensureUserProfile(cred.user, language)
            : localProfile;
          onAuthenticated(profile);
          onNotify('Account created! Welcome to SL TIKTOK.');
          onClose();
          return;
        } catch (err) {
          if (isFirebaseDomainOrPreviewBlocked(err)) {
            const profile = signUpWithLocalFallback({
              email: cleanedEmail,
              password,
              displayName: displayName.trim() || undefined,
            });
            onAuthenticated(profile);
            onNotify('Account created & signed in!');
            onClose();
            return;
          }
          throw err;
        }
      } else {
        try {
          const cred = await signInWithEmailAndPassword(auth, cleanedEmail, password);
          const profile = cred.user.emailVerified
            ? await ensureUserProfile(cred.user, language)
            : signInWithLocalFallback({
                email: cleanedEmail,
                password,
                displayName: cred.user.displayName || undefined,
              });
          onAuthenticated(profile);
          onNotify('Signed in successfully!');
          onClose();
          return;
        } catch (err) {
          const code = (err as { code?: string })?.code || '';
          const canCheckLocal =
            isFirebaseDomainOrPreviewBlocked(err) ||
            (hasLocalAccount(cleanedEmail) &&
              (code === 'auth/invalid-credential' ||
                code === 'auth/user-not-found' ||
                code === 'auth/wrong-password'));

          if (canCheckLocal) {
            const profile = signInWithLocalFallback({
              email: cleanedEmail,
              password,
              requireExisting: hasLocalAccount(cleanedEmail) && !isFirebaseDomainOrPreviewBlocked(err),
            });
            onAuthenticated(profile);
            onNotify('Signed in successfully!');
            onClose();
            return;
          }
          throw err;
        }
      }
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const profile = await ensureUserProfile(cred.user, language);
      onAuthenticated(profile);
      onNotify('Signed in with Google!');
      onClose();
    } catch (err) {
      if (isFirebaseDomainOrPreviewBlocked(err)) {
        try {
          const profile = signInWithLocalFallback({
            email: email.trim().toLowerCase() || 'creator@sltiktok.lk',
            password: password || '',
            displayName: displayName.trim() || 'SL Creator',
          });
          onAuthenticated(profile);
          onNotify('Signed in to SL TIKTOK!');
          onClose();
          return;
        } catch (localErr) {
          setErrorMsg(localErr instanceof Error ? localErr.message : 'Sign-in failed.');
          return;
        }
      }
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    const cleanedEmail = email.trim().toLowerCase();
    if (!cleanedEmail) {
      setErrorMsg('Enter your email address above first.');
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, cleanedEmail);
      setInfoMsg(`Password reset email sent to ${cleanedEmail}.`);
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Sign in to SL TIKTOK"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
    >
      <div className="w-full max-w-md bg-[#121216] border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto animate-sheet-up">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png?v=3"
              alt="SL TIKTOK"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover border border-white/15 shrink-0"
            />
            <div>
              <h2 className="font-display text-lg font-extrabold text-white tracking-tight">
                {mode === 'signin' ? 'Log in to SL TIKTOK' : 'Sign up for SL TIKTOK'}
              </h2>
              <p className="text-xs text-[#A1A1AA] mt-0.5 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-[#FE2C55] shrink-0" />
                <span>{reason || 'Create videos, comment, message friends & follow creators'}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close login modal"
            className="w-9 h-9 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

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
            Log in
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
            Sign up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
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
              autoFocus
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
            placeholder="Password (min 6 chars)"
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
            className="w-full min-h-[44px] bg-[#FE2C55] hover:bg-[#E51937] disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-colors cursor-pointer"
          >
            {loading
              ? t.authSigningIn
              : mode === 'signup'
              ? 'Create Account'
              : 'Log in'}
          </button>
        </form>

        <div className="relative flex items-center py-0.5">
          <div className="flex-1 border-t border-white/10" />
          <span className="px-3 text-[11px] uppercase tracking-wider text-[#71717A]">or</span>
          <div className="flex-1 border-t border-white/10" />
        </div>

        <button
          type="button"
          onClick={handleGoogleAuth}
          disabled={loading}
          className="w-full min-h-[44px] px-4 bg-black hover:bg-[#1C1C21] border border-white/15 disabled:opacity-60 text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
            />
          </svg>
          <span>{t.authGoogle}</span>
        </button>

        {infoMsg && (
          <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">
            {infoMsg}
          </p>
        )}

        {errorMsg && (
          <p className="text-xs text-[#FF4D4F] bg-[#FF4D4F]/10 border border-[#FF4D4F]/30 rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}

        <p className="text-[11px] text-[#71717A] text-center leading-relaxed">
          Continue watching anytime — sign in only when you want to interact or post.
        </p>
      </div>
    </div>
  );
}

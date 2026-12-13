import { useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  BadgeCheck,
  Bookmark,
  Camera,
  Footprints,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Menu,
  Pencil,
  Play,
  Plus,
  Repeat,
  Trash2,
  User as UserIcon,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import {
  deleteVideoPost,
  ensureUserProfile,
  fetchLikedVideos,
  fetchSavedVideos,
  observeMyVideos,
  observeNotifications,
  STARTER_VISUALS,
  updateUserProfile,
  uploadMediaFile,
} from '../services/firestoreService';
import {
  clearLocalSessionUser,
  hasLocalAccount,
  isFirebaseDomainOrPreviewBlocked,
  isLocalPreviewUid,
  signInWithLocalFallback,
  signUpWithLocalFallback,
  updateLocalUserProfile,
} from '../services/localAuthService';
import {
  getRepostedVideos,
  REPOSTS_UPDATED_EVENT,
  syncRepostsFromFirestore,
} from '../services/repostService';
import {
  getLocalLikedVideos,
  getLocalSavedVideos,
  LOCAL_LIKED_UPDATED_EVENT,
  LOCAL_SAVED_UPDATED_EVENT,
  mergeVideoLists,
} from '../services/localVideoService';
import { LanguageCode, UserProfile, VideoPost } from '../types';
import { TRANSLATIONS } from '../i18n/translations';
import { PasswordInput } from './PasswordInput';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';
import { useBackHandler } from '../utils/backNavigation';

interface ProfileScreenProps {
  currentUser: UserProfile;
  language: LanguageCode;
  onProfileUpdated: (updated: UserProfile) => void;
  onOpenSideMenu: () => void;
  onOpenCreatorStudio?: () => void;
  onOpenReel: (videoId: string) => void;
  onNavigateUpload: () => void;
  onNavigateFriends: () => void;
  onNavigateInbox: () => void;
  onNotify: (msg: string) => void;
}

function ResolvedThumbImg({
  src,
  fallback,
  alt,
  className,
}: {
  src?: string;
  fallback: string;
  alt: string;
  className?: string;
}) {
  const safeSrc = src && !src.startsWith('blob:') ? src : fallback;
  const resolved = useResolvedMediaUrl(safeSrc);
  const [errored, setErrored] = useState(false);
  return (
    <img
      src={errored ? fallback : resolved || fallback}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className={className}
    />
  );
}

export function ProfileScreen({
  currentUser,
  language,
  onProfileUpdated,
  onOpenSideMenu,
  onOpenCreatorStudio,
  onOpenReel,
  onNavigateUpload,
  onNavigateFriends,
  onNavigateInbox,
  onNotify,
}: ProfileScreenProps) {
  const t = TRANSLATIONS[language];
  const [myVideos, setMyVideos] = useState<VideoPost[]>([]);
  const [savedVideos, setSavedVideos] = useState<VideoPost[]>([]);
  const [likedVideos, setLikedVideos] = useState<VideoPost[]>([]);
  const [repostedVideos, setRepostedVideos] = useState<VideoPost[]>([]);
  const [activeTab, setActiveTab] = useState<'posts' | 'private' | 'reposts' | 'bookmarks' | 'liked'>('posts');

  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [username, setUsername] = useState(currentUser.username);
  const [bio, setBio] = useState(currentUser.bio);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [statusNote, setStatusNote] = useState(() => {
    return localStorage.getItem(`sltiktok_status_${currentUser.uid}`) || "What's up? 🎀🌸";
  });
  const [statusDraft, setStatusDraft] = useState(statusNote);
  const [editingStatus, setEditingStatus] = useState(false);
  const [showViewsModal, setShowViewsModal] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [coverImgFailed, setCoverImgFailed] = useState(false);
  const [notifCount, setNotifCount] = useState(0);

  // Profile Sign In / Sign Up Modal State
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authDisplayName, setAuthDisplayName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useBackHandler(accountModalOpen, () => setAccountModalOpen(false), 50);
  useBackHandler(showViewsModal, () => setShowViewsModal(false), 50);
  useBackHandler(editingStatus, () => setEditingStatus(false), 50);
  useBackHandler(editing, () => setEditing(false), 45);

  const loadVideos = async () => {
    setRepostedVideos(getRepostedVideos(currentUser.uid));
    try {
      const [saved, liked, reposted] = await Promise.all([
        fetchSavedVideos(currentUser.uid),
        fetchLikedVideos(currentUser.uid),
        syncRepostsFromFirestore(currentUser.uid).catch(() => getRepostedVideos(currentUser.uid)),
      ]);
      setSavedVideos(saved);
      setLikedVideos(liked);
      setRepostedVideos(reposted);
    } catch {
      // Keep local fallback state clean
    }
  };

  useEffect(() => {
    setDisplayName(currentUser.displayName);
    setUsername(currentUser.username);
    setBio(currentUser.bio);
    setCoverImgFailed(false);
    loadVideos();

    const unsubMyVideos = observeMyVideos(currentUser.uid, setMyVideos);
    const unsubNotifs = observeNotifications(currentUser.uid, (items) => {
      setNotifCount(items.length);
    });
    const handleRepostSync = () => {
      setRepostedVideos(getRepostedVideos(currentUser.uid));
    };
    const handleSavedSync = () => {
      setSavedVideos((prev) => mergeVideoLists(getLocalSavedVideos(currentUser.uid), prev));
    };
    const handleLikedSync = () => {
      setLikedVideos((prev) => mergeVideoLists(getLocalLikedVideos(currentUser.uid), prev));
    };
    window.addEventListener(REPOSTS_UPDATED_EVENT, handleRepostSync);
    window.addEventListener(LOCAL_SAVED_UPDATED_EVENT, handleSavedSync);
    window.addEventListener(LOCAL_LIKED_UPDATED_EVENT, handleLikedSync);
    return () => {
      unsubMyVideos();
      unsubNotifs();
      window.removeEventListener(REPOSTS_UPDATED_EVENT, handleRepostSync);
      window.removeEventListener(LOCAL_SAVED_UPDATED_EVENT, handleSavedSync);
      window.removeEventListener(LOCAL_LIKED_UPDATED_EVENT, handleLikedSync);
    };
  }, [currentUser.uid]);

  const handleSaveProfile = async () => {
    setSaving(true);
    try {
      const cleanedStatus = statusDraft.trim().slice(0, 30) || "What's up?";
      setStatusNote(cleanedStatus);
      localStorage.setItem(`sltiktok_status_${currentUser.uid}`, cleanedStatus);

      const cleanHandle = username.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '_').slice(0, 32);
      const nextDisplayName = displayName.trim() || currentUser.displayName;
      const nextUsername = cleanHandle.length >= 2 ? cleanHandle : currentUser.username;
      const nextBio = bio.trim();

      if (isLocalPreviewUid(currentUser.uid) || !auth.currentUser) {
        updateLocalUserProfile(currentUser.uid, {
          displayName: nextDisplayName,
          username: nextUsername,
          bio: nextBio,
        });
      } else {
        await updateUserProfile(currentUser.uid, {
          displayName: nextDisplayName,
          username: nextUsername,
          bio: nextBio,
        });
      }
      onProfileUpdated({
        ...currentUser,
        displayName: nextDisplayName,
        username: nextUsername,
        bio: nextBio,
      });
      setEditing(false);
      onNotify(t.profileSaved);
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUpload = async (file: File) => {
    setUploadingAvatar(true);
    try {
      const url = await uploadMediaFile(file);
      if (isLocalPreviewUid(currentUser.uid) || !auth.currentUser) {
        updateLocalUserProfile(currentUser.uid, { avatarUrl: url });
      } else {
        await updateUserProfile(currentUser.uid, { avatarUrl: url });
      }
      onProfileUpdated({ ...currentUser, avatarUrl: url });
      onNotify(t.profileSaved);
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleCoverUpload = async (file: File) => {
    setUploadingCover(true);
    try {
      const url = await uploadMediaFile(file);
      if (isLocalPreviewUid(currentUser.uid) || !auth.currentUser) {
        updateLocalUserProfile(currentUser.uid, { coverUrl: url });
      } else {
        await updateUserProfile(currentUser.uid, { coverUrl: url });
      }
      setCoverImgFailed(false);
      onProfileUpdated({ ...currentUser, coverUrl: url });
      onNotify('Cover banner updated');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleProfileEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleanedEmail = authEmail.trim().toLowerCase();
    if (!cleanedEmail) {
      setAuthError('Enter a valid email address.');
      return;
    }
    if (authPassword.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }

    setAuthLoading(true);
    try {
      if (authMode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, cleanedEmail, authPassword);
        const cleanName = authDisplayName.trim().slice(0, 64);
        if (cleanName) {
          await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
        }
        const localProfile = signUpWithLocalFallback({
          email: cleanedEmail,
          password: authPassword,
          displayName: cleanName || undefined,
        });
        if (cred.user.emailVerified) {
          const cloudProfile = await ensureUserProfile(cred.user, language);
          onProfileUpdated(cloudProfile);
        } else {
          onProfileUpdated(localProfile);
        }
        setAccountModalOpen(false);
        setAuthPassword('');
        onNotify('Account created & signed in!');
      } else {
        const cred = await signInWithEmailAndPassword(auth, cleanedEmail, authPassword);
        if (cred.user.emailVerified) {
          const cloudProfile = await ensureUserProfile(cred.user, language);
          onProfileUpdated(cloudProfile);
        } else {
          const localProfile = signInWithLocalFallback({
            email: cleanedEmail,
            password: authPassword,
          });
          onProfileUpdated(localProfile);
        }
        setAccountModalOpen(false);
        setAuthPassword('');
        onNotify('Signed in successfully!');
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const canFallbackLocal =
        isFirebaseDomainOrPreviewBlocked(err) ||
        (authMode === 'signin' &&
          hasLocalAccount(cleanedEmail) &&
          (code === 'auth/invalid-credential' ||
            code === 'auth/user-not-found' ||
            code === 'auth/wrong-password'));

      if (canFallbackLocal) {
        try {
          const profile =
            authMode === 'signup'
              ? signUpWithLocalFallback({
                  email: cleanedEmail,
                  password: authPassword,
                  displayName: authDisplayName.trim() || undefined,
                })
              : signInWithLocalFallback({
                  email: cleanedEmail,
                  password: authPassword,
                  requireExisting:
                    hasLocalAccount(cleanedEmail) && !isFirebaseDomainOrPreviewBlocked(err),
                });
          onProfileUpdated(profile);
          setAccountModalOpen(false);
          setAuthPassword('');
          onNotify('Signed in successfully!');
          return;
        } catch (localErr) {
          setAuthError(localErr instanceof Error ? localErr.message : 'Unable to sign in locally.');
          return;
        }
      }
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleProfileGoogleAuth = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const profile = await ensureUserProfile(cred.user, language);
      onProfileUpdated(profile);
      setAccountModalOpen(false);
      onNotify('Signed in with Google!');
    } catch (err) {
      if (isFirebaseDomainOrPreviewBlocked(err)) {
        try {
          const profile = signInWithLocalFallback({
            email: authEmail.trim().toLowerCase() || 'creator@sltiktok.lk',
            password: '',
            displayName: authDisplayName.trim() || 'SL Creator',
          });
          onProfileUpdated(profile);
          setAccountModalOpen(false);
          onNotify('Signed in using local preview persistence.');
          return;
        } catch (localErr) {
          setAuthError(localErr instanceof Error ? localErr.message : 'Preview sign-in failed.');
          return;
        }
      }
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleDeleteVideo = async (videoId: string) => {
    await deleteVideoPost(videoId);
    setMyVideos((prev) => prev.filter((v) => v.id !== videoId));
    onNotify('Video deleted');
  };

  const handleSaveStatus = () => {
    const cleaned = statusDraft.trim().slice(0, 30) || "What's up?";
    setStatusNote(cleaned);
    localStorage.setItem(`sltiktok_status_${currentUser.uid}`, cleaned);
    setEditingStatus(false);
  };

  const postsVideos = myVideos.filter((v) => v.visibility === 'PUBLIC' || v.visibility === 'FRIENDS');
  const privateVideos = myVideos.filter((v) => v.visibility === 'PRIVATE');

  const totalViews = myVideos.reduce((acc, v) => acc + v.viewsCount, 0);
  const totalLikes = myVideos.reduce((acc, v) => acc + v.likesCount, 0);

  const displayedVideos =
    activeTab === 'posts'
      ? postsVideos
      : activeTab === 'private'
      ? privateVideos
      : activeTab === 'reposts'
      ? repostedVideos
      : activeTab === 'bookmarks'
      ? savedVideos
      : likedVideos;

  const rawCoverUrl = currentUser.coverUrl || STARTER_VISUALS.colombo;
  const coverUrl = useResolvedMediaUrl(rawCoverUrl) || STARTER_VISUALS.colombo;
  const avatarUrl = useResolvedMediaUrl(currentUser.avatarUrl || STARTER_VISUALS.avatar) || STARTER_VISUALS.avatar;
  const isVideoCover = /\.(mp4|webm|mov)(\?|$)/i.test(rawCoverUrl);

  const isBusiness = localStorage.getItem(`sl_acct_business_${currentUser.uid}`) === '1';

  return (
    <div className="theme-surface h-full w-full overflow-y-auto bg-black text-white pb-24 md:pb-8">
      {/* Full-Width Top Cover Banner with Smooth Fade Into #000000 */}
      <div className="relative w-full h-36 sm:h-48 bg-[#121212] overflow-hidden">
        {isVideoCover ? (
          <video
            src={coverUrl}
            autoPlay
            loop
            muted
            playsInline
            className="w-full h-full object-cover"
          />
        ) : !coverImgFailed ? (
          <img
            src={coverUrl}
            alt="Profile cover banner"
            referrerPolicy="no-referrer"
            onError={() => setCoverImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#231018] via-[#121215] to-black" />
        )}

        {/* Smooth Gradient Fade into Pure Black (#000000) */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-black/15 to-black" />

        {/* Overlay Navigation Bar over Cover Banner */}
        <div className="absolute top-0 left-0 right-0 z-20 px-4 py-3 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setStatusDraft(statusNote);
              setEditing((v) => !v);
            }}
            aria-label="Edit profile"
            className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/10 flex items-center justify-center text-white hover:bg-black/80 transition-colors cursor-pointer"
          >
            <Pencil className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowViewsModal(true)}
              aria-label="Profile views"
              className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/10 flex items-center justify-center text-white hover:bg-black/80 transition-colors cursor-pointer"
            >
              <Footprints className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onNavigateFriends}
              aria-label="Add friends"
              className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/10 flex items-center justify-center text-white hover:bg-black/80 transition-colors cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenSideMenu}
              aria-label="Open menu"
              className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/10 flex items-center justify-center text-white hover:bg-black/80 transition-colors cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-4">
        {/* Profile Header: Left (Display Name + Live Notification Badge, @handle, Stats) | Right (Overlapping Avatar + White Speech Bubble + Pink '+' Badge) */}
        <div className="flex items-start justify-between gap-4 -mt-8 sm:-mt-10 relative z-10">
          {/* Left Side */}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white truncate max-w-[230px] sm:max-w-sm">
                {currentUser.displayName || 'Creator'}
              </h1>
              {currentUser.isVerified && (
                <BadgeCheck
                  aria-label="Verified Creator"
                  className="w-5 h-5 text-[#20D5EC] shrink-0"
                />
              )}
              {notifCount > 0 && (
                <button
                  type="button"
                  onClick={onNavigateInbox}
                  aria-label="Notifications"
                  className="px-1.5 py-0.5 bg-[#FE2C55] hover:bg-[#E51937] text-white text-[10px] font-bold rounded-full leading-none tabular-nums cursor-pointer shrink-0"
                >
                  {notifCount > 99 ? '99+' : notifCount}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-sm text-[#A1A1AA] truncate">@{currentUser.username}</p>
              {isBusiness && (
                <span className="px-2 py-0.5 rounded-full bg-[#20D5EC]/15 border border-[#20D5EC]/40 text-[#20D5EC] text-[10px] font-bold">
                  Business
                </span>
              )}
              {!currentUser.isVerified && onOpenCreatorStudio && (
                <button
                  type="button"
                  onClick={onOpenCreatorStudio}
                  className="px-2 py-0.5 rounded-full bg-[#20D5EC]/10 hover:bg-[#20D5EC]/20 border border-[#20D5EC]/30 text-[#20D5EC] text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <BadgeCheck className="w-3 h-3" />
                  <span>Get Verified</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setAccountModalOpen(true);
                }}
                className="px-2.5 py-0.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
              >
                <LogIn className="w-3 h-3 text-[#20D5EC]" />
                <span>Sign In / Switch</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-5 pt-1.5 tabular-nums">
              <div className="flex items-baseline gap-1.5">
                <span className="text-base font-bold text-white">{currentUser.followingCount}</span>
                <span className="text-xs text-[#A1A1AA]">{t.followingLabel}</span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-base font-bold text-white">{currentUser.followersCount}</span>
                <span className="text-xs text-[#A1A1AA]">{t.followersLabel}</span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-base font-bold text-white">{totalLikes}</span>
                <span className="text-xs text-[#A1A1AA]">{t.likesLabel}</span>
              </div>
            </div>
          </div>

          {/* Right Side: Overlapping Circular Avatar + Floating White Speech Bubble + Pink/Red '+' Badge */}
          <div className="relative shrink-0 -mt-10 sm:-mt-12 pt-5 flex flex-col items-center">
            {/* Floating White Speech-Bubble Status Pill */}
            <button
              type="button"
              onClick={() => {
                setStatusDraft(statusNote);
                setEditingStatus(true);
              }}
              className="absolute top-0 -left-5 z-20 px-3 py-1 bg-white hover:bg-zinc-100 text-black rounded-2xl text-[11px] font-semibold shadow-lg max-w-[116px] truncate cursor-pointer"
            >
              {statusNote}
              <span
                aria-hidden="true"
                className="absolute -bottom-1 right-4 w-2.5 h-2.5 bg-white rotate-45 rounded-[1px]"
              />
            </button>

            <div className="relative">
              <label className="block w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden border-[3px] border-white bg-[#121212] cursor-pointer group shadow-xl">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleAvatarUpload(file);
                  }}
                />
                <img
                  src={avatarUrl}
                  alt={currentUser.username}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded-full">
                  <Camera className="w-5 h-5 text-white" />
                </div>
              </label>

              {/* Pink/Red '+' Badge */}
              <button
                type="button"
                onClick={onNavigateUpload}
                aria-label="Create post"
                className="absolute bottom-0.5 right-0.5 w-7 h-7 rounded-full bg-[#FE2C55] hover:bg-[#E51937] border-2 border-black flex items-center justify-center text-white cursor-pointer shadow-md"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
              </button>
            </div>
          </div>
        </div>

        {/* Multi-Line Bio Section */}
        <div className="space-y-2">
          <p className="text-sm text-white/95 whitespace-pre-line leading-relaxed">
            {currentUser.bio || '❤️❤️සාර්ථකත්වය කියන්නේ එක දවසකින් ලැබෙන දෙයක් නෙවෙයි.❤️'}
          </p>
        </div>

        {/* Edit Profile Panel (Cover Banner, Avatar, Display Name, Status, Bio) */}
        {editing && (
          <div className="bg-[#121212] border border-white/10 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-white">Edit profile</span>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Cover Banner & Avatar Pickers */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="min-h-[44px] px-4 py-2.5 bg-black hover:bg-[#1C1C21] border border-white/15 rounded-xl text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleCoverUpload(file);
                  }}
                />
                <Video className="w-4 h-4 text-[#FE2C55]" />
                <span>{uploadingCover ? 'Uploading cover...' : 'Change Cover Banner (Photo/Video)'}</span>
              </label>

              <label className="min-h-[44px] px-4 py-2.5 bg-black hover:bg-[#1C1C21] border border-white/15 rounded-xl text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleAvatarUpload(file);
                  }}
                />
                <Camera className="w-4 h-4 text-[#20D5EC]" />
                <span>{uploadingAvatar ? 'Uploading avatar...' : 'Change Avatar Photo'}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#A1A1AA]">
                  Display Name (supports Unicode symbols)
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={64}
                  placeholder="CHANGING LIFE or ◤ Ṣïṃäṅ Ṫöツ"
                  className="w-full min-h-[42px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#A1A1AA]">Username</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  maxLength={32}
                  className="w-full min-h-[42px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#A1A1AA]">Status Bubble (emojis or short note)</label>
              <input
                type="text"
                value={statusDraft}
                onChange={(e) => setStatusDraft(e.target.value)}
                maxLength={30}
                placeholder="🎀🌸 or What's up?"
                className="w-full min-h-[42px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#A1A1AA]">{t.bioLabel} (EN / සිංහල)</label>
              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                rows={3}
                maxLength={240}
                className="w-full bg-black border border-white/10 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="min-h-[40px] px-4 py-2 bg-[#1C1C21] text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveProfile}
                disabled={saving}
                className="min-h-[40px] px-5 py-2 bg-[#FE2C55] hover:bg-[#E51937] disabled:opacity-60 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                {t.saveProfile}
              </button>
            </div>
          </div>
        )}

        {/* 5 Content Tabs: Posts Grid | Private/Locked | Reposts | Bookmarks/Saved | Liked */}
        <div className="grid grid-cols-5 border-b border-white/10">
          {[
            { id: 'posts', label: t.myVideosTab, icon: <LayoutGrid className="w-5 h-5" /> },
            { id: 'private', label: t.privateVideosTab, icon: <Lock className="w-5 h-5" /> },
            { id: 'reposts', label: 'Reposts', icon: <Repeat className="w-5 h-5" /> },
            { id: 'bookmarks', label: t.savedVideosTab, icon: <Bookmark className="w-5 h-5" /> },
            { id: 'liked', label: t.likedVideosTab, icon: <Heart className="w-5 h-5" /> },
          ].map((tabItem) => {
            const active = activeTab === tabItem.id;
            return (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => setActiveTab(tabItem.id as typeof activeTab)}
                aria-label={tabItem.label}
                className={`min-h-[46px] py-2.5 flex items-center justify-center gap-1 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-white text-white'
                    : 'border-transparent text-[#A1A1AA] hover:text-white'
                }`}
              >
                {tabItem.icon}
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        {displayedVideos.length === 0 ? (
          activeTab === 'posts' ? (
            <div className="space-y-8 pt-1 pb-6">
              {!bannerDismissed && (
                <div className="bg-[#121212] border border-white/10 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('private')}
                    className="flex items-center gap-2.5 text-left text-xs text-white/90 hover:text-white cursor-pointer min-w-0"
                  >
                    <Lock className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                    <span className="truncate">View expired Stories in &apos;Your private videos&apos;</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBannerDismissed(true)}
                    aria-label="Dismiss banner"
                    className="text-[#A1A1AA] hover:text-white shrink-0 cursor-pointer p-1"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className="py-10 flex flex-col items-center text-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-[#121212] border border-white/10 flex items-center justify-center">
                  <ImageIcon className="w-8 h-8 text-[#A1A1AA]" />
                </div>
                <p className="text-base font-bold text-white">Share your daily routine</p>
                <button
                  type="button"
                  onClick={onNavigateUpload}
                  className="min-h-[44px] px-10 py-2.5 bg-[#FE2C55] hover:bg-[#E51937] text-white text-sm font-bold rounded-full transition-colors cursor-pointer"
                >
                  Upload
                </button>
              </div>
            </div>
          ) : (
            <div className="py-14 text-center text-sm text-[#A1A1AA]">
              {activeTab === 'private'
                ? 'Your private videos will appear here.'
                : activeTab === 'reposts'
                ? 'Videos you reposted will appear here.'
                : activeTab === 'bookmarks'
                ? 'Bookmarked posts will appear here.'
                : 'Videos you liked will appear here.'}
            </div>
          )
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 sm:gap-2.5">
            {displayedVideos.map((v) => (
              <div
                key={v.id}
                className="relative aspect-[9/16] rounded-xl overflow-hidden bg-[#121212] border border-white/10 group"
              >
                <button
                  type="button"
                  onClick={() => onOpenReel(v.id)}
                  className="w-full h-full text-left cursor-pointer"
                >
                  <ResolvedThumbImg
                    src={
                      v.thumbnailUrl && !v.thumbnailUrl.startsWith('blob:')
                        ? v.thumbnailUrl
                        : v.slideUrls?.[0] || STARTER_VISUALS.colombo
                    }
                    fallback={STARTER_VISUALS.colombo}
                    alt={v.caption || v.creatorUsername}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
                  <div className="absolute bottom-2 left-2 right-2 flex items-center gap-1.5 text-[11px] text-white tabular-nums">
                    <Play className="w-3 h-3 fill-current" />
                    <span>{v.viewsCount}</span>
                  </div>
                </button>
                {(activeTab === 'posts' || activeTab === 'private') && (
                  <button
                    type="button"
                    onClick={() => handleDeleteVideo(v.id)}
                    aria-label={t.deleteBtn}
                    className="absolute top-2 right-2 w-8 h-8 rounded-lg bg-black/75 hover:bg-[#FE2C55] text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="pt-4 pb-2 flex justify-center">
          <p className="text-[11px] text-[#A1A1AA]/60 select-none tabular-nums">
            SL TIKTOK · v2.4.0
          </p>
        </div>
      </div>

      {/* Status Bubble Quick Edit Modal */}
      {editingStatus && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xs bg-[#121212] border border-white/10 rounded-2xl p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-white">Update status bubble</h3>
            <input
              type="text"
              value={statusDraft}
              onChange={(e) => setStatusDraft(e.target.value)}
              maxLength={30}
              placeholder="🎀🌸 or What's up?"
              className="w-full min-h-[42px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingStatus(false)}
                className="px-4 py-2 bg-[#1C1C21] text-xs font-semibold rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveStatus}
                className="px-4 py-2 bg-[#FE2C55] text-xs font-semibold rounded-xl text-white cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Profile Views Modal */}
      {showViewsModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#121212] border border-white/10 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Footprints className="w-5 h-5 text-[#20D5EC]" />
                <h3 className="font-display text-base font-bold text-white">Profile &amp; Video Views</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowViewsModal(false)}
                className="text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 bg-black border border-white/10 rounded-xl p-4 text-center tabular-nums">
              <div>
                <p className="text-lg font-bold text-white">{myVideos.length}</p>
                <p className="text-[11px] text-[#A1A1AA]">{t.videosLabel}</p>
              </div>
              <div>
                <p className="text-lg font-bold text-white">{totalViews}</p>
                <p className="text-[11px] text-[#A1A1AA]">{t.viewsLabel}</p>
              </div>
              <div>
                <p className="text-lg font-bold text-white">{totalLikes}</p>
                <p className="text-[11px] text-[#A1A1AA]">{t.likesLabel}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Profile Sign In / Sign Up Modal (Firebase + Local Preview Fallback) */}
      {accountModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#121216] border border-white/15 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">Account Access</h3>
                <p className="text-[11px] text-[#A1A1AA]">
                  Active: @{currentUser.username}{' '}
                  {isLocalPreviewUid(currentUser.uid) ? '(Preview Local)' : '(Cloud)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAccountModalOpen(false)}
                className="text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-black rounded-xl border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signin');
                  setAuthError(null);
                }}
                className={`py-2 text-xs font-bold rounded-lg cursor-pointer transition-colors ${
                  authMode === 'signin' ? 'bg-[#FE2C55] text-white' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signup');
                  setAuthError(null);
                }}
                className={`py-2 text-xs font-bold rounded-lg cursor-pointer transition-colors ${
                  authMode === 'signup' ? 'bg-[#FE2C55] text-white' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Sign Up
              </button>
            </div>

            <form onSubmit={handleProfileEmailAuth} className="space-y-2.5">
              {authMode === 'signup' && (
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-[#A1A1AA] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={authDisplayName}
                    onChange={(e) => setAuthDisplayName(e.target.value)}
                    placeholder="Display Name"
                    className="w-full min-h-[42px] bg-black border border-white/10 rounded-xl pl-9 pr-3 text-xs text-white focus:outline-none focus:border-[#FE2C55]"
                  />
                </div>
              )}

              <div className="relative">
                <Mail className="w-4 h-4 text-[#A1A1AA] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full min-h-[42px] bg-black border border-white/10 rounded-xl pl-9 pr-3 text-xs text-white focus:outline-none focus:border-[#FE2C55]"
                />
              </div>

              <PasswordInput
                required
                minLength={6}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="Password (min 6 chars)"
                leftIcon={<Lock className="w-4 h-4 text-[#A1A1AA]" />}
                className="w-full min-h-[42px] bg-black border border-white/10 rounded-xl pl-9 text-xs text-white focus:outline-none focus:border-[#FE2C55]"
              />

              {authError && (
                <p className="text-[11px] text-[#FF4D4F] bg-[#FF4D4F]/10 border border-[#FF4D4F]/30 rounded-lg px-2.5 py-1.5">
                  {authError}
                </p>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full min-h-[42px] bg-[#FE2C55] hover:bg-[#E51937] disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                {authLoading
                  ? 'Please wait...'
                  : authMode === 'signup'
                  ? 'Create Account'
                  : 'Sign In'}
              </button>
            </form>

            <button
              type="button"
              disabled={authLoading}
              onClick={handleProfileGoogleAuth}
              className="w-full min-h-[40px] bg-black hover:bg-[#1C1C21] border border-white/15 text-white text-xs font-semibold rounded-xl cursor-pointer"
            >
              Continue with Google / Preview
            </button>

            <button
              type="button"
              onClick={async () => {
                clearLocalSessionUser();
                await signOut(auth).catch(() => {});
                setAccountModalOpen(false);
                onNotify('Signed out.');
                window.location.reload();
              }}
              className="w-full min-h-[38px] bg-white/5 hover:bg-rose-500/20 text-[#A1A1AA] hover:text-rose-300 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out Current Account</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ExternalLink,
  Film,
  Gauge,
  Image as ImageIcon,
  Link2,
  Loader2,
  Mic,
  MicOff,
  Music,
  RefreshCw,
  Scissors,
  Sparkles,
  Timer,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { APP_TEMPLATES, CAPCUT_TEMPLATES } from '../lib/templateData';
import { publishVideoPost, STARTER_VISUALS, uploadMediaFile } from '../services/firestoreService';
import { AppTemplate, LanguageCode, MusicTrack, UserProfile, VideoPost } from '../types';
import { TRANSLATIONS } from '../i18n/translations';
import { MusicLibraryModal } from './MusicLibraryModal';
import { CreateEditorStep } from './CreateEditorStep';
import { CreatePostStep } from './CreatePostStep';
import { useBackHandler } from '../utils/backNavigation';
import {
  CAMERA_FILTERS,
  CameraDurationMode,
  CameraSpeed,
  formatTimerClock,
  getCameraFilterClass,
  getMaxDurationSec,
  PlacedSticker,
  serializeSticker,
} from '../utils/creationHelpers';

export const FILTER_PRESETS: { name: string; cssClass: string }[] = CAMERA_FILTERS.map((f) => ({
  name: f.name,
  cssClass: f.cssClass,
}));

export function getFilterClass(filterName?: string): string {
  return getCameraFilterClass(filterName, false);
}

interface CreateVideoScreenProps {
  currentUser: UserProfile;
  language: LanguageCode;
  initialMode?: 'camera' | 'upload' | 'templates';
  initialTemplateId?: string | null;
  initialSound?: MusicTrack | null;
  onPublished: (visibility: 'PUBLIC' | 'FRIENDS' | 'PRIVATE', createdPost: VideoPost) => void;
  onBack: () => void;
  onNotify: (msg: string) => void;
}

export function CreateVideoScreen({
  currentUser,
  language,
  initialMode = 'camera',
  initialTemplateId = null,
  initialSound = null,
  onPublished,
  onBack,
  onNotify,
}: CreateVideoScreenProps) {
  const t = TRANSLATIONS[language];
  const [step, setStep] = useState<'camera' | 'edit' | 'post' | 'textStory' | 'tiktokImport'>(() =>
    initialMode === 'templates' ? 'tiktokImport' : 'camera'
  );
  const [bottomTab, setBottomTab] = useState<'CAMERA' | 'TEMPLATES'>(() =>
    initialMode === 'templates' ? 'TEMPLATES' : 'CAMERA'
  );
  const [durationMode, setDurationMode] = useState<CameraDurationMode>('15s');

  // Camera controls
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [flashOn, setFlashOn] = useState(false);
  const [timerSec, setTimerSec] = useState<0 | 3 | 10>(0);
  const [speed, setSpeed] = useState<CameraSpeed>(1);
  const [speedBarOpen, setSpeedBarOpen] = useState(false);
  const [beautyOn, setBeautyOn] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [countdownActive, setCountdownActive] = useState<number | null>(null);
  const [studioFallbackActive, setStudioFallbackActive] = useState(false);

  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Media state
  const [selectedBlob, setSelectedBlob] = useState<Blob | null>(null);
  const [selectedIsImage, setSelectedIsImage] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [coverThumbnailUrl, setCoverThumbnailUrl] = useState<string>('');

  // Original TikTok / CapCut import state
  const [tiktokUrlInput, setTiktokUrlInput] = useState('');
  const [tiktokResolving, setTiktokResolving] = useState(false);
  const [tiktokResolvedVideoUrl, setTiktokResolvedVideoUrl] = useState<string | null>(null);
  const [tiktokResolvedThumb, setTiktokResolvedThumb] = useState<string | null>(null);
  const [tiktokResolvedSound, setTiktokResolvedSound] = useState<string | null>(null);
  const [tiktokResolveError, setTiktokResolveError] = useState<string | null>(null);
  const [capcutPromptOpen, setCapcutPromptOpen] = useState(false);

  // Edit state
  const [textOverlay, setTextOverlay] = useState('');
  const [textOverlayPos, setTextOverlayPos] = useState<'top' | 'center' | 'bottom'>('center');
  const [stickers, setStickers] = useState<PlacedSticker[]>([]);
  const [filterName, setFilterName] = useState('Original');
  const [muteOriginalAudio, setMuteOriginalAudio] = useState(false);
  const [originalAudioVolume, setOriginalAudioVolume] = useState(85);
  const [soundVolume, setSoundVolume] = useState(80);
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(15);

  // Text Story state
  const [textStoryContent, setTextStoryContent] = useState('');
  const [textStoryBgColor, setTextStoryBgColor] = useState('bg-gradient-to-br from-pink-500 via-purple-600 to-indigo-700');

  // Template state
  const [selectedTemplate, setSelectedTemplate] = useState<AppTemplate | null>(() =>
    initialTemplateId ? APP_TEMPLATES.find((tpl) => tpl.id === initialTemplateId) || null : null
  );
  const [templateFiles] = useState<File[]>([]);
  const [templatePreviewUrls] = useState<string[]>([]);
  const [templateQuote] = useState('');
  const [isTemplateReady, setIsTemplateReady] = useState(false);

  // Sound state
  const [showMusicModal, setShowMusicModal] = useState(false);
  const [selectedTrack, setSelectedTrack] = useState<MusicTrack | null>(initialSound);

  // Post details state
  const [caption, setCaption] = useState('');
  const [visibility, setVisibility] = useState<'PUBLIC' | 'FRIENDS' | 'PRIVATE'>('PUBLIC');
  const [allowComments, setAllowComments] = useState(true);
  const [allowDuetStitch, setAllowDuetStitch] = useState(true);
  const [publishing, setPublishing] = useState(false);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const studioCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const studioAnimRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const tiktokMp4InputRef = useRef<HTMLInputElement | null>(null);

  useBackHandler(showMusicModal, () => setShowMusicModal(false), 50);
  useBackHandler(capcutPromptOpen, () => setCapcutPromptOpen(false), 45);
  useBackHandler(
    step === 'post',
    () => setStep(durationMode === 'TEXT' && !selectedBlob ? 'textStory' : 'edit'),
    35
  );
  useBackHandler(step === 'edit', () => setStep('camera'), 35);
  useBackHandler(
    step === 'textStory' || step === 'tiktokImport',
    () => {
      setBottomTab('CAMERA');
      setStep('camera');
    },
    35
  );

  useEffect(() => {
    if (initialSound) setSelectedTrack(initialSound);
    if (initialTemplateId || initialMode === 'templates') {
      const found = APP_TEMPLATES.find((tpl) => tpl.id === initialTemplateId) || APP_TEMPLATES[0];
      setSelectedTemplate(found);
      setStep('tiktokImport');
      setBottomTab('TEMPLATES');
    } else if (initialMode === 'upload') {
      setStep('camera');
      setBottomTab('CAMERA');
      window.setTimeout(() => galleryInputRef.current?.click(), 120);
    } else {
      setStep('camera');
      setBottomTab('CAMERA');
    }
  }, [initialTemplateId, initialMode, initialSound]);

  const stopCamera = () => {
    if (studioAnimRef.current) {
      cancelAnimationFrame(studioAnimRef.current);
      studioAnimRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (step !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;
    setStudioFallbackActive(false);

    const startStudioFallback = () => {
      const canvas = studioCanvasRef.current;
      if (!canvas) return;
      canvas.width = 540;
      canvas.height = 960;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      setStudioFallbackActive(true);
      let tick = 0;
      const renderFrame = () => {
        if (cancelled) return;
        tick += 0.025;
        const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
        grad.addColorStop(0, facingMode === 'user' ? '#14141d' : '#0b1824');
        grad.addColorStop(0.5, '#1f1024');
        grad.addColorStop(1, '#09090d');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Moving studio ambient orbs
        ctx.fillStyle = 'rgba(254, 44, 85, 0.25)';
        ctx.beginPath();
        ctx.arc(270 + Math.sin(tick) * 90, 340 + Math.cos(tick * 0.8) * 60, 120, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(32, 213, 236, 0.2)';
        ctx.beginPath();
        ctx.arc(270 + Math.cos(tick * 1.1) * 100, 610 + Math.sin(tick) * 60, 140, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.font = 'bold 24px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`@${currentUser.username}`, canvas.width / 2, canvas.height / 2 - 12);
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.font = '16px sans-serif';
        ctx.fillText(
          `${facingMode === 'user' ? 'Front Studio Lens' : 'Back Studio Lens'} · ${speed}x`,
          canvas.width / 2,
          canvas.height / 2 + 22
        );

        studioAnimRef.current = requestAnimationFrame(renderFrame);
      };
      renderFrame();

      if (typeof canvas.captureStream === 'function') {
        try {
          const stream = canvas.captureStream(30);
          streamRef.current = stream;
        } catch {
          // Canvas photo capture still works
        }
      }
    };

    if (navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ video: { facingMode }, audio: !micMuted })
        .then((stream) => {
          if (cancelled) {
            stream.getTracks().forEach((tr) => tr.stop());
            return;
          }
          streamRef.current = stream;
          setStudioFallbackActive(false);
          if (liveVideoRef.current) {
            liveVideoRef.current.srcObject = stream;
          }
        })
        .catch(() => {
          if (!cancelled) startStudioFallback();
        });
    } else {
      startStudioFallback();
    }

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [step, facingMode, micMuted, speed, currentUser.username]);

  // Recording timer & auto-stop at selected duration (15s / 60s / 3m)
  useEffect(() => {
    if (!recording) return;
    const maxSec = getMaxDurationSec(durationMode);
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (maxSec > 0 && next >= maxSec && recorderRef.current?.state === 'recording') {
          recorderRef.current.stop();
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recording, durationMode]);

  const activeCameraFilterClass = getCameraFilterClass(filterName, beautyOn);
  const maxDurationSec = getMaxDurationSec(durationMode);

  const executeCapture = () => {
    if (durationMode === 'PHOTO') {
      const sourceCanvas = studioFallbackActive ? studioCanvasRef.current : null;
      const video = liveVideoRef.current;

      const canvas = document.createElement('canvas');
      if (sourceCanvas) {
        canvas.width = sourceCanvas.width || 540;
        canvas.height = sourceCanvas.height || 960;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height);
      } else if (video) {
        canvas.width = video.videoWidth || 720;
        canvas.height = video.videoHeight || 1280;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
      }

      canvas.toBlob(
        (blob) => {
          if (blob) {
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            const url = URL.createObjectURL(blob);
            setSelectedBlob(blob);
            setSelectedIsImage(true);
            setIsTemplateReady(false);
            setPreviewUrl(url);
            setCoverThumbnailUrl(url);
            setStep('edit');
          }
        },
        'image/jpeg',
        0.92
      );
      return;
    }

    // Video recording (15s / 60s / 3m)
    if (!recording) {
      let stream = streamRef.current;
      if (!stream && studioCanvasRef.current && typeof studioCanvasRef.current.captureStream === 'function') {
        stream = studioCanvasRef.current.captureStream(30);
        streamRef.current = stream;
      }
      if (!stream || typeof MediaRecorder === 'undefined') {
        onNotify('Recording not supported in this browser. Pick a clip from Upload.');
        return;
      }
      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('video/webm') ? 'video/webm' : 'video/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        const url = URL.createObjectURL(blob);
        setSelectedBlob(blob);
        setSelectedIsImage(false);
        setIsTemplateReady(false);
        setPreviewUrl(url);
        setTrimStartSec(0);
        setTrimEndSec(Math.max(2, elapsedSec || 15));
        setRecording(false);
        setStep('edit');
      };
      recorderRef.current = recorder;
      setElapsedSec(0);
      setRecording(true);
      recorder.start(250);
    } else {
      recorderRef.current?.stop();
    }
  };

  const handleShutterClick = () => {
    if (durationMode === 'TEXT') {
      setStep('textStory');
      return;
    }
    if (timerSec > 0 && !recording) {
      setCountdownActive(timerSec);
      const interval = window.setInterval(() => {
        setCountdownActive((c) => {
          if (c === null || c <= 1) {
            window.clearInterval(interval);
            executeCapture();
            return null;
          }
          return c - 1;
        });
      }, 1000);
    } else {
      executeCapture();
    }
  };

  const processIncomingFile = (file: File) => {
    const isImg = file.type.startsWith('image/');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(file);
    setTiktokResolvedVideoUrl(null);
    setSelectedBlob(file);
    setSelectedIsImage(isImg);
    setIsTemplateReady(false);
    setPreviewUrl(url);
    setCoverThumbnailUrl(isImg ? url : '');
    setTrimStartSec(0);
    setTrimEndSec(15);
    setStep('edit');
  };

  const handleGalleryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processIncomingFile(file);
    e.target.value = '';
  };

  const handleOpenCapCut = () => {
    setCapcutPromptOpen(true);
    const deepLink = document.createElement('a');
    deepLink.href = 'capcut://';
    document.body.appendChild(deepLink);
    deepLink.click();
    document.body.removeChild(deepLink);
    onNotify('Opening CapCut... Use CapCut Web Editor below if app is not installed.');
  };

  const handleResolveTikTokUrl = async () => {
    const url = tiktokUrlInput.trim();
    if (!url) {
      setTiktokResolveError('Please paste an original TikTok video link first.');
      return;
    }
    setTiktokResolving(true);
    setTiktokResolveError(null);
    try {
      const res = await fetch('/api/tiktok/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTiktokResolveError(data.error || 'Unable to resolve this TikTok video.');
        return;
      }
      if (data.title && !caption.trim()) {
        setCaption(`${data.title}${data.authorName ? ` · via @${data.authorName}` : ''} #tiktok`);
      }
      if (data.thumbnailUrl) setTiktokResolvedThumb(data.thumbnailUrl);
      if (data.musicTitle) setTiktokResolvedSound(data.musicTitle);
      if (data.videoUrl) {
        setTiktokResolvedVideoUrl(data.videoUrl);
        setSelectedBlob(null);
        setSelectedIsImage(false);
        setPreviewUrl(data.videoUrl);
        onNotify('TikTok video imported! Review caption and publish.');
      } else {
        setTiktokResolveError(
          'Video details loaded! This link restricts direct stream download—upload your downloaded TikTok MP4 below.'
        );
      }
    } catch {
      setTiktokResolveError('Network error while contacting TikTok resolver. Upload your downloaded MP4 below.');
    } finally {
      setTiktokResolving(false);
    }
  };

  const handleTikTokMp4File = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processIncomingFile(file);
    onNotify(`Loaded ${file.name}. Ready to edit!`);
  };

  const handleSaveDraft = () => {
    try {
      const key = `sltiktok_drafts_v1_${currentUser.uid}`;
      const existing = JSON.parse(localStorage.getItem(key) || '[]') as unknown[];
      existing.unshift({
        id: `draft_${Date.now()}`,
        caption,
        visibility,
        filterName,
        textOverlay,
        stickers: stickers.map(serializeSticker),
        createdAt: Date.now(),
      });
      localStorage.setItem(key, JSON.stringify(existing.slice(0, 10)));
    } catch {
      // Ignore storage errors
    }
    onNotify('Saved to Drafts!');
  };

  const capturePosterBlob = async (videoObjectUrl: string): Promise<Blob | null> => {
    return new Promise((resolve) => {
      const vid = document.createElement('video');
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = 'metadata';
      const timeout = window.setTimeout(() => {
        resolve(null);
      }, 3000);
      const cleanup = () => window.clearTimeout(timeout);
      vid.onloadeddata = () => {
        try {
          vid.currentTime = Math.min(0.5, vid.duration ? vid.duration * 0.1 : 0);
        } catch {
          // Ignore seek errors
        }
      };
      vid.onseeked = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = vid.videoWidth || 540;
          canvas.height = vid.videoHeight || 960;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(vid, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(
            (blob) => {
              cleanup();
              resolve(blob);
            },
            'image/jpeg',
            0.8
          );
        } catch {
          cleanup();
          resolve(null);
        }
      };
      vid.onerror = () => {
        cleanup();
        resolve(null);
      };
      vid.src = videoObjectUrl;
    });
  };

  const handlePublish = async () => {
    if (publishing) return;
    setPublishing(true);
    try {
      const soundTitle = selectedTrack
        ? `${selectedTrack.title} · ${selectedTrack.artist}`
        : selectedTemplate?.defaultSoundTitle;
      const serializedStickers = stickers.map(serializeSticker);
      const safeCoverUrl =
        coverThumbnailUrl && !coverThumbnailUrl.startsWith('blob:') ? coverThumbnailUrl : '';
      let effectiveThumbnail =
        safeCoverUrl || tiktokResolvedThumb || currentUser.coverUrl || STARTER_VISUALS.colombo;

      if (!safeCoverUrl && !selectedIsImage && previewUrl && selectedBlob) {
        const posterBlob = await capturePosterBlob(previewUrl).catch(() => null);
        if (posterBlob) {
          const uploadedThumb = await uploadMediaFile(posterBlob).catch(() => '');
          if (uploadedThumb && !uploadedThumb.startsWith('blob:') && !uploadedThumb.startsWith('idb:')) {
            effectiveThumbnail = uploadedThumb;
          }
        }
      }

      let createdPost: VideoPost | null = null;

      if (
        step === 'textStory' ||
        (durationMode === 'TEXT' &&
          textStoryContent.trim() &&
          !selectedBlob &&
          !isTemplateReady &&
          !tiktokResolvedVideoUrl)
      ) {
        createdPost = await publishVideoPost(currentUser, {
          videoUrl: 'reel://text_story',
          thumbnailUrl: effectiveThumbnail,
          caption: caption || textStoryContent,
          visibility,
          soundTitle,
          soundUrl: selectedTrack?.previewUrl,
          soundCoverUrl: selectedTrack?.coverUrl,
          textOverlay: textOverlay || textStoryContent,
          textOverlayPos,
          stickers: serializedStickers,
          filterName,
          allowComments,
          allowDuetStitch,
          originalAudioVolume,
          soundVolume,
          durationMs: 10000,
        });
      } else if (isTemplateReady && selectedTemplate) {
        const uploadedSlides =
          templateFiles.length > 0
            ? await Promise.all(templateFiles.map((f) => uploadMediaFile(f)))
            : templatePreviewUrls.filter((u) => !u.startsWith('blob:'));

        createdPost = await publishVideoPost(currentUser, {
          videoUrl: `reel://${selectedTemplate.id}`,
          thumbnailUrl: uploadedSlides[0] || selectedTemplate.previewImage,
          caption:
            selectedTemplate.effect === 'quote-reel' && templateQuote.trim()
              ? `${templateQuote.trim()} ${caption}`.trim()
              : caption,
          visibility,
          soundTitle,
          soundUrl: selectedTrack?.previewUrl,
          soundCoverUrl: selectedTrack?.coverUrl,
          templateId: selectedTemplate.id,
          templateName: selectedTemplate.name,
          templateType: 'APP',
          slideUrls: uploadedSlides,
          textOverlay,
          textOverlayPos,
          stickers: serializedStickers,
          filterName,
          allowComments,
          allowDuetStitch,
          muteOriginalAudio,
          originalAudioVolume,
          soundVolume,
          durationMs: selectedTemplate.durationSec * 1000,
        });
      } else if (tiktokResolvedVideoUrl) {
        createdPost = await publishVideoPost(currentUser, {
          videoUrl: tiktokResolvedVideoUrl,
          thumbnailUrl: effectiveThumbnail,
          caption: caption || '#srilanka #tiktok',
          visibility,
          soundTitle: soundTitle || tiktokResolvedSound || undefined,
          soundUrl: selectedTrack?.previewUrl,
          soundCoverUrl: selectedTrack?.coverUrl,
          textOverlay,
          textOverlayPos,
          stickers: serializedStickers,
          filterName,
          allowComments,
          allowDuetStitch,
          muteOriginalAudio,
          originalAudioVolume,
          soundVolume,
          trimStartSec,
          trimEndSec,
          durationMs: 15000,
        });
      } else if (selectedBlob) {
        const uploadedUrl = await uploadMediaFile(selectedBlob);
        createdPost = await publishVideoPost(currentUser, {
          videoUrl: selectedIsImage ? 'reel://photo_post' : uploadedUrl,
          thumbnailUrl: selectedIsImage ? safeCoverUrl || uploadedUrl : effectiveThumbnail,
          slideUrls: selectedIsImage ? [uploadedUrl] : undefined,
          caption: caption || (selectedIsImage ? '#photo #srilanka' : '#srilanka #sltiktok'),
          visibility,
          soundTitle: soundTitle || tiktokResolvedSound || undefined,
          soundUrl: selectedTrack?.previewUrl,
          soundCoverUrl: selectedTrack?.coverUrl,
          textOverlay,
          textOverlayPos,
          stickers: serializedStickers,
          filterName,
          allowComments,
          allowDuetStitch,
          muteOriginalAudio,
          originalAudioVolume,
          soundVolume,
          trimStartSec: selectedIsImage ? undefined : trimStartSec,
          trimEndSec: selectedIsImage ? undefined : trimEndSec,
          durationMs: Math.max(3000, Math.round((trimEndSec - trimStartSec || elapsedSec || 15) * 1000)),
        });
      } else {
        onNotify('Please select or record a video first.');
        return;
      }

      setPublishing(false);
      onNotify('Posted to Home feed!');
      onPublished(visibility, createdPost);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      onNotify(msg);
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex flex-col overflow-hidden select-none">
      <input
        ref={galleryInputRef}
        type="file"
        accept="video/*,image/*"
        onChange={handleGalleryChange}
        className="hidden"
      />
      <input
        ref={tiktokMp4InputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        onChange={handleTikTokMp4File}
        className="hidden"
      />

      {/* STEP 1: FULL-SCREEN TIKTOK CAMERA & GALLERY VIEW */}
      {step === 'camera' && (
        <div className="relative flex-1 w-full h-full bg-black flex items-center justify-center overflow-hidden">
          {/* Live Camera Video OR Studio Canvas Viewfinder Fallback */}
          <video
            ref={liveVideoRef}
            autoPlay
            playsInline
            muted
            className={`absolute inset-0 w-full h-full object-cover ${
              facingMode === 'user' ? '-scale-x-100' : ''
            } ${activeCameraFilterClass} ${studioFallbackActive ? 'hidden' : ''}`}
          />
          <canvas
            ref={studioCanvasRef}
            className={`absolute inset-0 w-full h-full object-cover ${activeCameraFilterClass} ${
              studioFallbackActive ? '' : 'hidden'
            }`}
          />

          {/* Flash Overlay Ring */}
          {flashOn && (
            <div className="pointer-events-none absolute inset-0 ring-[14px] ring-inset ring-white/40 z-20" />
          )}

          {/* Countdown Overlay */}
          {countdownActive !== null && (
            <div className="absolute inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-center justify-center">
              <span className="font-display text-8xl font-black text-white animate-bounce">
                {countdownActive}
              </span>
            </div>
          )}

          {/* Top Bar: Close + Add Sound Pill */}
          <header className="absolute top-0 left-0 right-0 z-30 pt-[max(1rem,env(safe-area-inset-top))] px-4 pb-3 flex items-center justify-between pointer-events-none">
            <button
              type="button"
              onClick={onBack}
              aria-label="Close camera"
              className="pointer-events-auto min-h-[44px] min-w-[44px] rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center text-white hover:bg-black/75 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setShowMusicModal(true)}
              className="pointer-events-auto min-h-[40px] px-4 py-2 rounded-full bg-black/60 backdrop-blur-md border border-white/20 text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-black/80 cursor-pointer shadow-lg max-w-[210px]"
            >
              <Music className="w-3.5 h-3.5 text-[#FE2C55] shrink-0" />
              <span className="truncate">
                {selectedTrack ? `${selectedTrack.title} · ${selectedTrack.artist}` : 'Add sound'}
              </span>
            </button>

            <div className="w-11" />
          </header>

          {/* Recording Clock Pill */}
          {recording && (
            <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1 rounded-full bg-[#FE2C55] text-white text-xs font-bold tabular-nums flex items-center gap-2 shadow-lg">
              <span className="w-2 h-2 rounded-full bg-white animate-ping" />
              <span>
                {formatTimerClock(elapsedSec)}
                {maxDurationSec > 0 ? ` / ${formatTimerClock(maxDurationSec)}` : ''}
              </span>
            </div>
          )}

          {/* Right-Side Vertical Camera Tools Rail */}
          <div className="absolute right-3 top-20 z-30 flex flex-col gap-2.5 items-center">
            <button
              type="button"
              onClick={() => setFacingMode((f) => (f === 'user' ? 'environment' : 'user'))}
              aria-label="Flip camera"
              className="min-w-[48px] min-h-[48px] rounded-2xl bg-black/45 backdrop-blur-md flex flex-col items-center justify-center text-white hover:bg-black/75 cursor-pointer px-1.5 py-1"
            >
              <RefreshCw className="w-5 h-5" />
              <span className="text-[10px] font-semibold mt-0.5">Flip</span>
            </button>

            <button
              type="button"
              onClick={() => setSpeedBarOpen((s) => !s)}
              aria-label="Speed controls"
              className={`min-w-[48px] min-h-[48px] rounded-2xl backdrop-blur-md flex flex-col items-center justify-center text-white cursor-pointer px-1.5 py-1 transition-colors ${
                speed !== 1 || speedBarOpen ? 'bg-[#20D5EC] text-black' : 'bg-black/45 hover:bg-black/75'
              }`}
            >
              <Gauge className="w-5 h-5" />
              <span className="text-[10px] font-semibold mt-0.5">{speed}x</span>
            </button>

            <button
              type="button"
              onClick={() => setBeautyOn((b) => !b)}
              aria-label="Beauty filter"
              className={`min-w-[48px] min-h-[48px] rounded-2xl backdrop-blur-md flex flex-col items-center justify-center text-white cursor-pointer px-1.5 py-1 transition-colors ${
                beautyOn ? 'bg-[#FE2C55]' : 'bg-black/45 hover:bg-black/75'
              }`}
            >
              <Sparkles className="w-5 h-5" />
              <span className="text-[10px] font-semibold mt-0.5">Beauty</span>
            </button>

            <button
              type="button"
              onClick={() => setFiltersOpen((f) => !f)}
              aria-label="Filters"
              className={`min-w-[48px] min-h-[48px] rounded-2xl backdrop-blur-md flex flex-col items-center justify-center text-white cursor-pointer px-1.5 py-1 transition-colors ${
                filtersOpen || filterName !== 'Original' ? 'bg-[#FE2C55]' : 'bg-black/45 hover:bg-black/75'
              }`}
            >
              <Film className="w-5 h-5" />
              <span className="text-[10px] font-semibold mt-0.5">Filters</span>
            </button>

            <button
              type="button"
              onClick={() => setTimerSec((s) => (s === 0 ? 3 : s === 3 ? 10 : 0))}
              aria-label="Timer countdown"
              className={`min-w-[48px] min-h-[48px] rounded-2xl backdrop-blur-md flex flex-col items-center justify-center text-white cursor-pointer px-1.5 py-1 transition-colors ${
                timerSec > 0 ? 'bg-[#20D5EC] text-black' : 'bg-black/45 hover:bg-black/75'
              }`}
            >
              <Timer className="w-5 h-5" />
              <span className="text-[10px] font-semibold mt-0.5">{timerSec > 0 ? `${timerSec}s` : 'Timer'}</span>
            </button>

            <button
              type="button"
              onClick={() => setFlashOn((f) => !f)}
              aria-label="Flash toggle"
              className={`min-w-[48px] min-h-[48px] rounded-2xl backdrop-blur-md flex flex-col items-center justify-center text-white cursor-pointer px-1.5 py-1 transition-colors ${
                flashOn ? 'bg-amber-400 text-black' : 'bg-black/45 hover:bg-black/75'
              }`}
            >
              <Zap className="w-5 h-5" />
              <span className="text-[10px] font-semibold mt-0.5">Flash</span>
            </button>

            <button
              type="button"
              onClick={() => setMicMuted((m) => !m)}
              aria-label="Microphone toggle"
              className={`min-w-[48px] min-h-[48px] rounded-2xl backdrop-blur-md flex flex-col items-center justify-center text-white cursor-pointer px-1.5 py-1 transition-colors ${
                micMuted ? 'bg-[#FE2C55]' : 'bg-black/45 hover:bg-black/75'
              }`}
            >
              {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              <span className="text-[10px] font-semibold mt-0.5">Mic</span>
            </button>
          </div>

          {/* Bottom Camera Tray */}
          <div className="absolute bottom-0 left-0 right-0 z-30 pb-[max(1.25rem,env(safe-area-inset-bottom))] px-4 flex flex-col items-center gap-3 bg-gradient-to-t from-black/95 via-black/55 to-transparent pt-6">
            {/* Expandable Speed Bar */}
            {speedBarOpen && (
              <div className="bg-black/75 backdrop-blur-md border border-white/15 rounded-xl p-1 flex items-center gap-1">
                {([0.5, 1, 2] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setSpeed(spd)}
                    className={`min-h-[34px] px-4 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      speed === spd ? 'bg-white text-black' : 'text-white/75 hover:text-white'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            )}

            {/* Expandable Filters Strip */}
            {filtersOpen && (
              <div className="w-full max-w-md flex gap-2 overflow-x-auto no-scrollbar px-2 py-1">
                {CAMERA_FILTERS.map((preset) => {
                  const selected = filterName === preset.name;
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => setFilterName(preset.name)}
                      className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                        selected
                          ? 'bg-[#FE2C55] border-[#FE2C55] text-white scale-105'
                          : 'bg-black/70 border-white/20 text-white/85 hover:text-white'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full bg-gradient-to-tr ${preset.swatch}`} />
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Recording Duration & Mode Selector */}
            <div className="flex items-center gap-2 sm:gap-3 text-xs font-bold">
              {(['3m', '60s', '15s', 'PHOTO', 'TEXT'] as const).map((m) => {
                const active = durationMode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    disabled={recording}
                    onClick={() => setDurationMode(m)}
                    className={`min-h-[34px] px-3 rounded-full transition-all cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white text-black shadow-md'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    {m}
                  </button>
                );
              })}
            </div>

            {/* Shutter Row: Templates / Record Shutter / Gallery Upload */}
            <div className="w-full max-w-xs flex items-center justify-between px-2">
              <button
                type="button"
                onClick={() => {
                  setBottomTab('TEMPLATES');
                  setStep('tiktokImport');
                }}
                className="min-w-[56px] min-h-[56px] flex flex-col items-center justify-center gap-1 cursor-pointer group"
              >
                <span className="w-11 h-11 rounded-xl bg-gradient-to-tr from-[#FE2C55] to-[#20D5EC] border border-white/30 flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <Scissors className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-semibold text-white">Templates</span>
              </button>

              <button
                type="button"
                onClick={handleShutterClick}
                aria-label={
                  durationMode === 'PHOTO'
                    ? 'Take photo'
                    : recording
                    ? 'Stop recording'
                    : 'Start recording'
                }
                className={`w-20 h-20 rounded-full border-4 border-white flex items-center justify-center transition-all cursor-pointer shadow-2xl ${
                  recording ? 'bg-[#FE2C55] animate-pulse' : 'bg-white/20 hover:bg-white/30'
                }`}
              >
                <div
                  className={`transition-all ${
                    recording
                      ? 'w-8 h-8 bg-white rounded-md'
                      : durationMode === 'PHOTO'
                      ? 'w-16 h-16 bg-white rounded-full'
                      : 'w-16 h-16 bg-[#FE2C55] rounded-full'
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                aria-label="Upload from gallery"
                className="min-w-[56px] min-h-[56px] flex flex-col items-center justify-center gap-1 cursor-pointer group"
              >
                <span className="w-11 h-11 rounded-xl bg-white/15 backdrop-blur-md border border-white/30 flex items-center justify-center text-white group-hover:scale-105 transition-transform">
                  <ImageIcon className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-semibold text-white">Upload</span>
              </button>
            </div>

            {/* Bottom Mode Switcher */}
            <div className="flex items-center gap-6 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setBottomTab('CAMERA');
                  setStep('camera');
                }}
                className={`text-xs font-bold tracking-wider cursor-pointer ${
                  bottomTab === 'CAMERA' ? 'text-white border-b-2 border-white pb-0.5' : 'text-white/55 hover:text-white'
                }`}
              >
                CAMERA
              </button>
              <button
                type="button"
                onClick={() => {
                  setBottomTab('TEMPLATES');
                  setStep('tiktokImport');
                }}
                className={`text-xs font-bold tracking-wider cursor-pointer ${
                  bottomTab === 'TEMPLATES' ? 'text-white border-b-2 border-white pb-0.5' : 'text-white/55 hover:text-white'
                }`}
              >
                TEMPLATES
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TEMPLATES & ORIGINAL TIKTOK IMPORT HUB */}
      {step === 'tiktokImport' && (
        <div className="flex-1 overflow-y-auto bg-black p-4 sm:p-6 flex items-start sm:items-center justify-center">
          <div className="w-full max-w-lg bg-[#141418] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xl my-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Film className="w-5 h-5 text-[#20D5EC]" />
                <h2 className="font-display text-base font-bold text-white">Templates &amp; Import</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBottomTab('CAMERA');
                    setStep('camera');
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#1C1C21] hover:bg-white/15 border border-white/10 text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-[#FE2C55]" />
                  <span>Camera</span>
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-lg bg-[#1C1C21] hover:bg-white/15 border border-white/10 text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#20D5EC]" />
                  <span>Upload</span>
                </button>
                <button
                  type="button"
                  onClick={onBack}
                  aria-label="Close"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="bg-black border border-white/10 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Scissors className="w-4 h-4 text-[#FE2C55]" />
                    <span>Edit in CapCut</span>
                  </p>
                  <p className="text-[11px] text-[#A1A1AA]">Open CapCut App, Web Editor, or pro templates</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleOpenCapCut}
                    className="px-3 py-2 bg-[#1C1C21] hover:bg-white/15 border border-white/15 text-white text-xs font-bold rounded-xl cursor-pointer flex items-center gap-1.5"
                  >
                    <Scissors className="w-3.5 h-3.5 text-[#FE2C55]" />
                    <span>Open App</span>
                  </button>
                  <a
                    href="https://www.capcut.com/editor"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 bg-white text-black text-xs font-bold rounded-xl flex items-center gap-1 hover:bg-white/90"
                  >
                    <span>Web</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              {capcutPromptOpen && (
                <p className="text-[11px] text-[#20D5EC]">
                  Export your CapCut video and tap Upload above to trim &amp; post here.
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {CAPCUT_TEMPLATES.map((tpl) => (
                  <a
                    key={tpl.id}
                    href={tpl.capcutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#141418] hover:bg-[#1C1C21] border border-white/10 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{tpl.name}</p>
                      <p className="text-[10px] text-[#A1A1AA] truncate">
                        {tpl.category} · {tpl.durationSec}s · {tpl.clipsRequired} clips
                      </p>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-[#20D5EC] shrink-0" />
                  </a>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 bg-black border border-white/10 rounded-xl p-4">
              <label className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-[#20D5EC]" />
                <span>Import from Original TikTok URL</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={tiktokUrlInput}
                  onChange={(e) => setTiktokUrlInput(e.target.value)}
                  placeholder="https://www.tiktok.com/@username/video/..."
                  className="flex-1 min-h-[42px] bg-[#141418] border border-white/10 rounded-xl px-3 text-sm text-white placeholder:text-[#A1A1AA] focus:outline-none focus:border-[#20D5EC]"
                />
                <button
                  type="button"
                  onClick={handleResolveTikTokUrl}
                  disabled={tiktokResolving}
                  className="px-4 min-h-[42px] bg-[#20D5EC] hover:opacity-90 disabled:opacity-50 text-black text-xs font-bold rounded-xl cursor-pointer flex items-center gap-1.5 shrink-0"
                >
                  {tiktokResolving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>{tiktokResolving ? 'Fetching...' : 'Import'}</span>
                </button>
              </div>
              {tiktokResolveError && (
                <p className="text-xs text-amber-400 leading-relaxed">{tiktokResolveError}</p>
              )}
            </div>

            <div className="space-y-2.5 bg-black border border-white/10 rounded-xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Pick MP4 or Photo from Device</span>
                <button
                  type="button"
                  onClick={() => tiktokMp4InputRef.current?.click()}
                  className="px-3.5 py-2 bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-bold rounded-xl cursor-pointer flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Select MP4</span>
                </button>
              </div>
              <p className="text-[11px] text-[#A1A1AA]">
                Supports MP4, WebM, MOV, or photos directly from your device gallery.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TEXT STORY CREATOR */}
      {step === 'textStory' && (
        <div className={`flex-1 flex flex-col justify-between p-6 ${textStoryBgColor}`}>
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setStep('camera')}
              className="w-10 h-10 rounded-full bg-black/40 flex items-center justify-center text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex gap-2">
              {[
                'bg-gradient-to-br from-pink-500 via-purple-600 to-indigo-700',
                'bg-gradient-to-br from-emerald-500 via-teal-600 to-cyan-700',
                'bg-gradient-to-br from-amber-500 via-rose-600 to-red-700',
                'bg-black',
              ].map((bg) => (
                <button
                  key={bg}
                  type="button"
                  onClick={() => setTextStoryBgColor(bg)}
                  className={`w-7 h-7 rounded-full border-2 border-white cursor-pointer ${bg}`}
                />
              ))}
            </div>
          </div>

          <div className="flex-1 flex items-center justify-center px-4">
            <textarea
              autoFocus
              value={textStoryContent}
              onChange={(e) => setTextStoryContent(e.target.value)}
              placeholder="Type your story text here..."
              rows={5}
              maxLength={300}
              className="w-full bg-transparent text-center font-display text-2xl sm:text-3xl font-extrabold text-white placeholder:text-white/50 focus:outline-none resize-none"
            />
          </div>

          <div className="flex justify-center pb-6">
            <button
              type="button"
              onClick={() => {
                setCaption(textStoryContent);
                setCoverThumbnailUrl(STARTER_VISUALS.colombo);
                setStep('post');
              }}
              className="px-8 py-3 bg-white text-black font-bold rounded-2xl shadow-2xl cursor-pointer hover:bg-white/90"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: POST-RECORDING / GALLERY EDIT SCREEN */}
      {step === 'edit' && (
        <CreateEditorStep
          previewUrl={previewUrl}
          selectedIsImage={selectedIsImage}
          initialDurationSec={elapsedSec || 15}
          selectedTrack={selectedTrack}
          textOverlay={textOverlay}
          textOverlayPos={textOverlayPos}
          stickers={stickers}
          filterName={filterName}
          beautyOn={beautyOn}
          muteOriginalAudio={muteOriginalAudio}
          originalAudioVolume={originalAudioVolume}
          soundVolume={soundVolume}
          trimStartSec={trimStartSec}
          trimEndSec={trimEndSec}
          playbackSpeed={speed}
          onChangeTextOverlay={setTextOverlay}
          onChangeTextOverlayPos={setTextOverlayPos}
          onChangeStickers={setStickers}
          onChangeFilterName={setFilterName}
          onChangeMuteOriginal={setMuteOriginalAudio}
          onChangeOriginalAudioVolume={setOriginalAudioVolume}
          onChangeSoundVolume={setSoundVolume}
          onChangeTrimRange={(s, e) => {
            setTrimStartSec(s);
            setTrimEndSec(e);
          }}
          onOpenMusicModal={() => setShowMusicModal(true)}
          onClearTrack={() => setSelectedTrack(null)}
          onBack={() => setStep('camera')}
          onNext={() => setStep('post')}
        />
      )}

      {/* STEP 3: FUNCTIONAL POST TO FEED SCREEN */}
      {step === 'post' && (
        <CreatePostStep
          previewUrl={previewUrl}
          selectedIsImage={selectedIsImage}
          coverThumbnailUrl={coverThumbnailUrl}
          filterName={filterName}
          beautyOn={beautyOn}
          textOverlay={textOverlay}
          caption={caption}
          visibility={visibility}
          allowComments={allowComments}
          allowDuetStitch={allowDuetStitch}
          selectedTrack={selectedTrack}
          publishing={publishing}
          publicLabel={t.publicVis}
          friendsLabel={t.friendsVis}
          privateLabel={t.privateVis}
          onChangeCaption={setCaption}
          onChangeVisibility={setVisibility}
          onChangeAllowComments={setAllowComments}
          onChangeAllowDuetStitch={setAllowDuetStitch}
          onChangeCoverThumbnail={setCoverThumbnailUrl}
          onSaveDraft={handleSaveDraft}
          onBack={() => setStep(durationMode === 'TEXT' && !selectedBlob ? 'textStory' : 'edit')}
          onPublish={handlePublish}
        />
      )}

      {showMusicModal && (
        <MusicLibraryModal
          language={language}
          selectedTrack={selectedTrack}
          onSelectTrack={setSelectedTrack}
          onClose={() => setShowMusicModal(false)}
        />
      )}
    </div>
  );
}

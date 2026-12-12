import { useEffect, useRef, useState } from 'react';
import { Check, Disc3, Music, Pause, Play, Search, Upload, X } from 'lucide-react';
import { uploadMediaFile } from '../services/firestoreService';
import { LanguageCode, MusicTrack } from '../types';
import { TRANSLATIONS } from '../i18n/translations';

interface MusicLibraryModalProps {
  language: LanguageCode;
  selectedTrack: MusicTrack | null;
  onSelectTrack: (track: MusicTrack) => void;
  onClose: () => void;
}

export function MusicLibraryModal({
  language,
  selectedTrack,
  onSelectTrack,
  onClose,
}: MusicLibraryModalProps) {
  const t = TRANSLATIONS[language];
  const [queryText, setQueryText] = useState('');
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [uploadingAudio, setUploadingAudio] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const fetchITunesSongs = async (term: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const searchTerm = term.trim() || 'sinhala hits trending';
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(searchTerm)}&media=music&limit=15`;
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error('iTunes search failed');
      }
      const data = (await res.json()) as {
        results?: Array<{
          trackId?: number;
          trackName?: string;
          artistName?: string;
          collectionName?: string;
          artworkUrl100?: string;
          previewUrl?: string;
          trackTimeMillis?: number;
          primaryGenreName?: string;
        }>;
      };

      const mapped: MusicTrack[] = (data.results || [])
        .filter((item) => Boolean(item.previewUrl && item.trackName))
        .map((item) => ({
          id: String(item.trackId || Math.random()),
          title: (item.trackName || 'Unknown Song').slice(0, 80),
          artist: (item.artistName || 'Unknown Artist').slice(0, 60),
          album: (item.collectionName || '').slice(0, 80),
          coverUrl: (item.artworkUrl100 || '').replace('100x100bb', '300x300bb'),
          previewUrl: item.previewUrl || '',
          durationMs: item.trackTimeMillis || 30000,
          genre: item.primaryGenreName || 'Music',
        }));

      setTracks(mapped);
    } catch {
      setErrorMsg('Unable to fetch catalog. Please check your connection or search again.');
      setTracks([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchITunesSongs(queryText);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [queryText]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const togglePreview = (track: MusicTrack) => {
    const el = audioRef.current;
    if (!el) return;
    if (playingId === track.id) {
      el.pause();
      setPlayingId(null);
      return;
    }
    el.src = track.previewUrl;
    el.play().catch(() => {});
    setPlayingId(track.id);
  };

  const handleUploadAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAudio(true);
    setErrorMsg(null);
    try {
      const uploadedUrl = await uploadMediaFile(file);
      const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 60) || 'Custom Audio';
      const customTrack: MusicTrack = {
        id: `custom_${Date.now()}`,
        title: cleanName,
        artist: 'Device Audio',
        coverUrl: '',
        previewUrl: uploadedUrl,
        durationMs: 30000,
        genre: 'Custom',
      };
      onSelectTrack(customTrack);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Audio upload failed');
    } finally {
      setUploadingAudio(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-xl text-white flex flex-col items-center justify-end md:justify-center p-0 md:p-6">
      <audio ref={audioRef} onEnded={() => setPlayingId(null)} />

      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        onChange={handleUploadAudio}
        className="hidden"
      />

      <div className="w-full md:max-w-xl h-[85vh] md:h-[650px] bg-[#121216] border-t md:border border-white/10 rounded-t-3xl md:rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Music className="w-5 h-5 text-[#FE2C55]" />
            <h2 className="font-display text-base font-bold text-white">Add Sound &amp; Music Library</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              audioRef.current?.pause();
              onClose();
            }}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Bar & Upload from Device tab */}
        <div className="p-4 border-b border-white/10 space-y-3 bg-black/40">
          <div className="relative">
            <Search className="w-4 h-4 text-[#A1A1AA] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search songs, artists, or Sinhala tracks..."
              className="w-full min-h-[44px] bg-black border border-white/15 rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-[#A1A1AA] focus:outline-none focus:border-[#FE2C55]"
            />
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploadingAudio}
            className="w-full min-h-[42px] bg-[#1C1C21] hover:bg-white/15 border border-white/10 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Upload className="w-4 h-4 text-[#FE2C55]" />
            <span>{uploadingAudio ? 'Uploading audio...' : 'Upload Audio from Device (MP3)'}</span>
          </button>
        </div>

        {/* Songs List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {loading ? (
            <div className="py-16 flex flex-col items-center gap-3">
              <div className="w-7 h-7 rounded-full border-2 border-[#FE2C55] border-t-transparent animate-spin" />
              <p className="text-xs text-[#A1A1AA]">Searching global music catalog...</p>
            </div>
          ) : errorMsg ? (
            <div className="p-6 text-center text-sm text-[#A1A1AA]">{errorMsg}</div>
          ) : tracks.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#A1A1AA]">
              No songs found. Try searching for &quot;Sinhala hits&quot;, &quot;Pop&quot;, or &quot;Hindi&quot;.
            </div>
          ) : (
            tracks.map((track) => {
              const isPlaying = playingId === track.id;
              const isSelected = selectedTrack?.id === track.id;
              return (
                <div
                  key={track.id}
                  className={`flex items-center justify-between gap-3 p-3 rounded-xl border transition-colors ${
                    isSelected ? 'bg-[#FE2C55]/15 border-[#FE2C55]' : 'bg-black/60 border-white/10 hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => togglePreview(track)}
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      className="relative w-12 h-12 rounded-xl overflow-hidden bg-[#1C1C21] shrink-0 flex items-center justify-center cursor-pointer group"
                    >
                      {track.coverUrl ? (
                        <img
                          src={track.coverUrl}
                          alt={track.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover opacity-80 group-hover:opacity-60"
                        />
                      ) : (
                        <Disc3 className="w-6 h-6 text-[#FE2C55]" />
                      )}
                      <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                        {isPlaying ? (
                          <Pause className="w-5 h-5 text-white fill-current" />
                        ) : (
                          <Play className="w-5 h-5 text-white fill-current ml-0.5" />
                        )}
                      </span>
                    </button>

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-white truncate">{track.title}</p>
                      <p className="text-xs text-[#A1A1AA] truncate">
                        {track.artist} · <span className="text-[#20D5EC]">0:30 preview</span>
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      audioRef.current?.pause();
                      onSelectTrack(track);
                      onClose();
                    }}
                    className="min-h-[38px] px-4 py-2 bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 shadow-md"
                  >
                    {isSelected && <Check className="w-3.5 h-3.5" />}
                    <span>Use Sound</span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

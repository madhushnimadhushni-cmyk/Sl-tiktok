import { ArrowLeft, AtSign, Bookmark, Globe, Hash, Lock, Sparkles, Users } from 'lucide-react';
import { getCameraFilterClass, insertCaptionToken } from '../utils/creationHelpers';
import { STARTER_VISUALS } from '../services/firestoreService';
import { MusicTrack } from '../types';

interface CreatePostStepProps {
  previewUrl: string | null;
  selectedIsImage: boolean;
  coverThumbnailUrl: string;
  filterName: string;
  beautyOn: boolean;
  textOverlay: string;
  caption: string;
  visibility: 'PUBLIC' | 'FRIENDS' | 'PRIVATE';
  allowComments: boolean;
  allowDuetStitch: boolean;
  selectedTrack: MusicTrack | null;
  publishing: boolean;
  publicLabel: string;
  friendsLabel: string;
  privateLabel: string;
  onChangeCaption: (val: string) => void;
  onChangeVisibility: (vis: 'PUBLIC' | 'FRIENDS' | 'PRIVATE') => void;
  onChangeAllowComments: (allow: boolean) => void;
  onChangeAllowDuetStitch: (allow: boolean) => void;
  onChangeCoverThumbnail: (url: string) => void;
  onSaveDraft: () => void;
  onBack: () => void;
  onPublish: () => void;
}

const QUICK_HASHTAGS = ['#srilanka', '#colombo', '#fyp', '#trending'];
const QUICK_MENTIONS = ['@colombo_nights', '@galle_horizon', '@kandy_heritage'];
const COVER_STYLES = [
  { label: 'Default', url: '' },
  { label: 'Colombo', url: STARTER_VISUALS.colombo },
  { label: 'Galle', url: STARTER_VISUALS.galle },
  { label: 'Kandy', url: STARTER_VISUALS.kandy },
];

export function CreatePostStep({
  previewUrl,
  selectedIsImage,
  coverThumbnailUrl,
  filterName,
  beautyOn,
  textOverlay,
  caption,
  visibility,
  allowComments,
  allowDuetStitch,
  selectedTrack,
  publishing,
  publicLabel,
  friendsLabel,
  privateLabel,
  onChangeCaption,
  onChangeVisibility,
  onChangeAllowComments,
  onChangeAllowDuetStitch,
  onChangeCoverThumbnail,
  onSaveDraft,
  onBack,
  onPublish,
}: CreatePostStepProps) {
  const filterCss = getCameraFilterClass(filterName, beautyOn);

  const handleInsertHashtag = (tag = '#') => {
    onChangeCaption(insertCaptionToken(caption, tag));
  };

  const handleInsertMention = (mention = '@') => {
    onChangeCaption(insertCaptionToken(caption, mention));
  };

  return (
    <div className="flex-1 flex flex-col bg-black text-white overflow-hidden">
      {/* Top Bar */}
      <header className="px-4 py-3 border-b border-white/10 flex items-center justify-between bg-[#09090B] shrink-0">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to editor"
          className="min-h-[44px] min-w-[44px] rounded-full hover:bg-white/10 flex items-center justify-center text-white cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="font-display text-base font-bold text-white">Post</h2>
        <div className="w-11" />
      </header>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-xl mx-auto space-y-6">
          {/* Caption + Cover Thumbnail Row */}
          <div className="flex gap-4 items-start bg-[#141418] border border-white/10 rounded-2xl p-4">
            <div className="flex-1 min-w-0 space-y-3">
              <textarea
                value={caption}
                onChange={(e) => onChangeCaption(e.target.value)}
                placeholder="Describe your post, add #hashtags or @mention creators..."
                rows={4}
                maxLength={500}
                className="w-full bg-transparent text-sm text-white placeholder:text-[#71717A] focus:outline-none resize-none"
              />

              {/* Clickable #Hashtag & @Mention Helper Buttons */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleInsertHashtag('#srilanka')}
                  className="min-h-[34px] px-3 rounded-lg bg-[#1C1C22] hover:bg-white/15 border border-white/10 text-xs font-bold text-white flex items-center gap-1 cursor-pointer"
                >
                  <Hash className="w-3.5 h-3.5 text-[#FE2C55]" />
                  <span>Hashtags</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertMention('@colombo_nights')}
                  className="min-h-[34px] px-3 rounded-lg bg-[#1C1C22] hover:bg-white/15 border border-white/10 text-xs font-bold text-white flex items-center gap-1 cursor-pointer"
                >
                  <AtSign className="w-3.5 h-3.5 text-[#20D5EC]" />
                  <span>Mention</span>
                </button>
                <span className="text-[11px] text-[#71717A] ml-auto tabular-nums">{caption.length}/500</span>
              </div>

              {/* Quick Suggestion Chips */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {QUICK_HASHTAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleInsertHashtag(tag)}
                    className="px-2.5 py-1 rounded-md bg-white/5 hover:bg-white/15 text-[11px] font-medium text-[#D4D4D8] cursor-pointer"
                  >
                    {tag}
                  </button>
                ))}
                {QUICK_MENTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleInsertMention(m)}
                    className="px-2.5 py-1 rounded-md bg-white/5 hover:bg-white/15 text-[11px] font-medium text-[#20D5EC] cursor-pointer"
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {/* Video Cover Thumbnail Preview */}
            <div className="w-24 sm:w-28 shrink-0 space-y-1.5">
              <div className="relative aspect-[9/16] rounded-xl overflow-hidden bg-zinc-900 border border-white/15">
                {coverThumbnailUrl ? (
                  <img
                    src={coverThumbnailUrl}
                    alt="Video cover preview"
                    referrerPolicy="no-referrer"
                    className={`w-full h-full object-cover ${filterCss}`}
                  />
                ) : selectedIsImage && previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Photo cover preview"
                    className={`w-full h-full object-cover ${filterCss}`}
                  />
                ) : previewUrl ? (
                  <video
                    src={previewUrl}
                    muted
                    playsInline
                    className={`w-full h-full object-cover ${filterCss}`}
                  />
                ) : (
                  <img
                    src={STARTER_VISUALS.colombo}
                    alt="Video cover"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                )}
                {textOverlay.trim() && (
                  <div className="absolute inset-x-1 top-1/2 -translate-y-1/2 text-center">
                    <span className="px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-bold text-white line-clamp-2">
                      {textOverlay}
                    </span>
                  </div>
                )}
                <div className="absolute bottom-0 inset-x-0 bg-black/70 py-1 text-center text-[10px] font-bold text-white">
                  Cover
                </div>
              </div>
              <div className="flex flex-wrap gap-1 justify-center">
                {COVER_STYLES.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() => onChangeCoverThumbnail(c.url)}
                    className="px-1.5 py-0.5 rounded bg-[#1C1C22] hover:bg-white/15 text-[10px] text-[#A1A1AA] hover:text-white cursor-pointer"
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {selectedTrack && (
            <div className="bg-[#141418] border border-white/10 rounded-2xl px-4 py-3 flex items-center justify-between text-xs">
              <span className="text-[#A1A1AA]">Sound</span>
              <span className="font-semibold text-white truncate max-w-[70%]">
                {selectedTrack.title} · {selectedTrack.artist}
              </span>
            </div>
          )}

          {/* TikTok Post Settings List */}
          <div className="bg-[#141418] border border-white/10 rounded-2xl divide-y divide-white/10">
            {/* Privacy Dropdown */}
            <div className="p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                {visibility === 'PUBLIC' ? (
                  <Globe className="w-5 h-5 text-[#20D5EC] shrink-0" />
                ) : visibility === 'FRIENDS' ? (
                  <Users className="w-5 h-5 text-[#20D5EC] shrink-0" />
                ) : (
                  <Lock className="w-5 h-5 text-[#A1A1AA] shrink-0" />
                )}
                <label htmlFor="post-privacy-select" className="text-sm font-semibold text-white">
                  Who can watch this video
                </label>
              </div>
              <select
                id="post-privacy-select"
                aria-label="Who can watch this video"
                value={visibility}
                onChange={(e) => onChangeVisibility(e.target.value as 'PUBLIC' | 'FRIENDS' | 'PRIVATE')}
                className="min-h-[38px] bg-black border border-white/20 rounded-xl px-3 text-xs font-bold text-white focus:outline-none focus:border-[#FE2C55] cursor-pointer"
              >
                <option value="PUBLIC">{publicLabel === 'Public' ? 'Everyone' : publicLabel}</option>
                <option value="FRIENDS">{friendsLabel}</option>
                <option value="PRIVATE">{privateLabel}</option>
              </select>
            </div>

            {/* Allow Comments Switch */}
            <div className="p-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-white">Allow comments</p>
                <p className="text-[11px] text-[#A1A1AA]">Let viewers leave text, emoji &amp; voice comments</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={allowComments}
                aria-label="Allow comments"
                onClick={() => onChangeAllowComments(!allowComments)}
                className={`w-12 h-7 rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                  allowComments ? 'bg-[#20D5EC]' : 'bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    allowComments ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Allow Duet / Stitch Switch */}
            <div className="p-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-white">Allow Duet / Stitch</p>
                <p className="text-[11px] text-[#A1A1AA]">Let creators remix or react alongside your video</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={allowDuetStitch}
                aria-label="Allow Duet and Stitch"
                onClick={() => onChangeAllowDuetStitch(!allowDuetStitch)}
                className={`w-12 h-7 rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                  allowDuetStitch ? 'bg-[#20D5EC]' : 'bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    allowDuetStitch ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Drafts + Post Buttons */}
      <footer className="p-4 border-t border-white/10 bg-[#09090B] shrink-0">
        <div className="max-w-xl mx-auto flex items-center gap-3">
          <button
            type="button"
            onClick={onSaveDraft}
            className="min-h-[48px] px-5 rounded-xl bg-[#1C1C22] hover:bg-white/15 border border-white/10 text-sm font-bold text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            <Bookmark className="w-4 h-4 text-[#A1A1AA]" />
            <span>Drafts</span>
          </button>
          <button
            type="button"
            onClick={onPublish}
            disabled={publishing}
            className="flex-1 min-h-[48px] bg-[#FE2C55] hover:bg-[#E51937] disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-colors cursor-pointer shadow-lg flex items-center justify-center gap-2"
          >
            <Sparkles className="w-4 h-4" />
            <span>{publishing ? 'Posting...' : 'Post'}</span>
          </button>
        </div>
      </footer>
    </div>
  );
}

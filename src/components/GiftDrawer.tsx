import { useEffect, useState } from 'react';
import { Coins, Gift, Sparkles, X } from 'lucide-react';
import { PlatformConfig, UserProfile, VideoPost } from '../types';
import {
  DEFAULT_PLATFORM_CONFIG,
  observePlatformConfig,
  sendGiftInFirestore,
} from '../services/firestoreService';
import { getUserCoins, WALLET_UPDATED_EVENT } from '../services/monetizationService';

export interface VirtualGift {
  id: string;
  name: string;
  coins: number;
  icon: string;
  animationEmoji: string;
}

export const VIRTUAL_GIFTS: VirtualGift[] = [
  { id: 'rose', name: 'Rose', coins: 10, icon: '🌹', animationEmoji: '🌹✨' },
  { id: 'heart', name: 'Sparkling Heart', coins: 50, icon: '💖', animationEmoji: '💖💫' },
  { id: 'lion', name: 'Ceylon Lion', coins: 500, icon: '🦁', animationEmoji: '🦁🔥' },
  { id: 'crown', name: 'Royal Crown', coins: 1000, icon: '👑', animationEmoji: '👑🌟' },
];

interface GiftDrawerProps {
  post: VideoPost;
  currentUser: UserProfile;
  onClose: () => void;
  onOpenRecharge: () => void;
  onGiftSent?: (giftName: string, coins: number) => void;
  onNotify: (msg: string) => void;
}

export function GiftDrawer({
  post,
  currentUser,
  onClose,
  onOpenRecharge,
  onGiftSent,
  onNotify,
}: GiftDrawerProps) {
  const [coins, setCoins] = useState(() => getUserCoins(currentUser));
  const [config, setConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [selectedGift, setSelectedGift] = useState<VirtualGift>(VIRTUAL_GIFTS[0]);
  const [animatingGift, setAnimatingGift] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setCoins(getUserCoins(currentUser));
  }, [currentUser.coinsBalance]);

  useEffect(() => {
    return observePlatformConfig(setConfig);
  }, []);

  const handleSendGift = async () => {
    if (coins < selectedGift.coins) {
      onNotify('Not enough coins! Please recharge.');
      onOpenRecharge();
      return;
    }

    setSending(true);
    try {
      const result = await sendGiftInFirestore({
        senderUid: currentUser.uid,
        creatorUid: post.creatorId,
        creatorUsername: post.creatorUsername,
        giftName: selectedGift.name,
        coinsCost: selectedGift.coins,
        diamondUsdValue: config.diamondUsdValue,
        usdToLkrRate: config.usdToLkrRate,
        platformFeePct: config.platformFeePct,
      });

      setCoins(result.remainingCoins);
      window.dispatchEvent(new CustomEvent(WALLET_UPDATED_EVENT));
      setAnimatingGift(selectedGift.animationEmoji);
      onGiftSent?.(selectedGift.name, selectedGift.coins);
      onNotify(`Sent ${selectedGift.name} (${selectedGift.coins} coins) to @${post.creatorUsername}!`);

      window.setTimeout(() => {
        setAnimatingGift(null);
      }, 2200);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'INSUFFICIENT_COINS') {
        onNotify('Not enough coins! Please recharge.');
        onOpenRecharge();
      } else {
        onNotify('Unable to send gift right now.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end md:items-center md:justify-center p-0 md:p-4">
      <div className="w-full md:max-w-md bg-[#141418] border-t md:border border-white/10 rounded-t-3xl md:rounded-2xl p-6 space-y-5 shadow-2xl relative overflow-hidden">
        {animatingGift && (
          <div className="absolute inset-0 z-30 bg-black/80 backdrop-blur-md flex flex-col items-center justify-center space-y-3 animate-fade-in">
            <span className="text-6xl animate-bounce">{animatingGift}</span>
            <p className="font-display text-lg font-bold text-white">Gift sent to @{post.creatorUsername}!</p>
          </div>
        )}

        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Gift className="w-5 h-5 text-[#FE2C55]" />
            <h3 className="font-display text-base font-bold text-white">Send Gift to Creator</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-black border border-white/10 rounded-xl p-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Coins className="w-4 h-4 text-amber-400" />
            <span className="text-xs font-semibold text-white">My Coin Balance</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm font-bold text-amber-400 tabular-nums">{coins} Coins</span>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenRecharge();
              }}
              className="px-3 py-1 bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              Recharge
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {VIRTUAL_GIFTS.map((g) => {
            const isSelected = selectedGift.id === g.id;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setSelectedGift(g)}
                className={`p-3 rounded-2xl border flex flex-col items-center gap-2 transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[#FE2C55]/15 border-[#FE2C55] ring-1 ring-[#FE2C55]'
                    : 'bg-black border-white/10 hover:border-white/25'
                }`}
              >
                <span className="text-3xl">{g.icon}</span>
                <span className="text-xs font-bold text-white">{g.name}</span>
                <span className="text-[11px] font-semibold text-amber-400 flex items-center gap-1 tabular-nums">
                  <Coins className="w-3 h-3" />
                  {g.coins}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleSendGift}
          disabled={sending}
          className="w-full min-h-[46px] bg-[#FE2C55] hover:bg-[#E51937] disabled:opacity-50 text-white text-sm font-bold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-lg"
        >
          <Sparkles className="w-4 h-4" />
          <span>{sending ? 'Sending Gift...' : `Send ${selectedGift.name} (${selectedGift.coins} Coins)`}</span>
        </button>
      </div>
    </div>
  );
}

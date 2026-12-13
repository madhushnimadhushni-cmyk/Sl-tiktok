import { useEffect, useState } from 'react';
import {
  Activity,
  ChevronRight,
  Download,
  Layers,
  QrCode,
  Settings,
  Wallet,
  X,
} from 'lucide-react';
import {
  DEFAULT_PLATFORM_CONFIG,
  observePlatformConfig,
} from '../services/firestoreService';
import {
  getUserCoins,
  getUserDiamonds,
} from '../services/monetizationService';
import { LanguageCode, PlatformConfig, UserProfile } from '../types';
import { TRANSLATIONS } from '../i18n/translations';
import { PWAInstallButton } from './PWAInstallButton';

interface SideMenuDrawerProps {
  open: boolean;
  currentUser: UserProfile;
  language: LanguageCode;
  onClose: () => void;
  onChangeLanguage: (lang: LanguageCode) => void;
  onOpenRecharge: () => void;
  onOpenWithdraw: () => void;
  onNavigateCreatorStudio: () => void;
  onNavigateSettings: () => void;
  onNotify: (msg: string) => void;
}

export function SideMenuDrawer({
  open,
  currentUser,
  language,
  onClose,
  onChangeLanguage,
  onOpenRecharge,
  onOpenWithdraw,
  onNavigateCreatorStudio,
  onNavigateSettings,
  onNotify,
}: SideMenuDrawerProps) {
  const [subSheet, setSubSheet] = useState<'balance' | 'activity' | 'offline' | 'qr' | null>(null);
  const [config, setConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);

  useEffect(() => {
    if (!open) return;
    return observePlatformConfig(setConfig);
  }, [open]);

  if (!open) return null;
  const t = TRANSLATIONS[language];

  const coins = getUserCoins(currentUser);
  const diamonds = getUserDiamonds(currentUser);
  const usdValue = Number((diamonds * config.diamondUsdValue).toFixed(2));
  const lkrValue = Number((usdValue * config.usdToLkrRate).toFixed(2));

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end">
      <div className="flex-1" onClick={onClose} />
      <aside className="w-80 max-w-[85vw] h-full bg-[#121212] border-l border-white/10 p-5 flex flex-col justify-between overflow-y-auto">
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <img
                src="/pwa-192x192.png?v=3"
                alt="SL TIKTOK"
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-lg object-cover border border-white/10 shrink-0"
              />
              <span className="font-display text-base font-bold text-white">{t.brand}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close menu"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#A1A1AA] hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {subSheet ? (
            <div className="bg-black border border-white/10 rounded-2xl p-4 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-white">
                  {subSheet === 'balance'
                    ? 'Creator Balance & Rewards'
                    : subSheet === 'activity'
                    ? 'Activity centre'
                    : subSheet === 'offline'
                    ? 'Offline videos'
                    : 'Your QR code'}
                </span>
                <button
                  type="button"
                  onClick={() => setSubSheet(null)}
                  className="text-xs text-[#FE2C55] font-semibold cursor-pointer"
                >
                  Back
                </button>
              </div>

              {subSheet === 'balance' && (
                <div className="space-y-4 text-xs text-[#A1A1AA]">
                  <div className="bg-[#121212] border border-white/10 rounded-xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span>Coin Balance</span>
                      <span className="text-sm font-bold text-amber-400 tabular-nums">{coins} Coins</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenRecharge();
                      }}
                      className="w-full min-h-[36px] bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      Recharge Coins
                    </button>
                  </div>

                  <div className="bg-[#121212] border border-white/10 rounded-xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span>Diamonds / Earnings</span>
                      <span className="text-sm font-bold text-emerald-400 tabular-nums">{diamonds} Diamonds</span>
                    </div>
                    <p className="text-[11px] text-[#A1A1AA]">≈ LKR {lkrValue.toLocaleString()} payout value</p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenWithdraw();
                      }}
                      className="w-full min-h-[36px] bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      Withdraw Earnings
                    </button>
                  </div>
                </div>
              )}

              {subSheet === 'activity' && (
                <div className="space-y-2 text-xs text-[#A1A1AA]">
                  <p className="text-white font-semibold">Watch & interaction summary</p>
                  <p>Following: {currentUser.followingCount} · Followers: {currentUser.followersCount}</p>
                </div>
              )}

              {subSheet === 'offline' && (
                <div className="space-y-3 text-xs text-[#A1A1AA]">
                  <p>Install the standalone app to access cached clips even with low connectivity.</p>
                  <PWAInstallButton language={language} />
                </div>
              )}

              {subSheet === 'qr' && (
                <div className="flex flex-col items-center text-center space-y-3 py-2">
                  <div className="p-4 bg-white rounded-2xl">
                    <QrCode className="w-28 h-28 text-black" />
                  </div>
                  <p className="font-display text-sm font-bold text-white">@{currentUser.username}</p>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard
                        ?.writeText(`${window.location.origin}/?user=${currentUser.username}`)
                        .catch(() => {});
                      onNotify('Profile link copied');
                    }}
                    className="w-full min-h-[38px] bg-[#FE2C55] text-white text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    Copy profile link
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {/* Assets */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA] px-1">
                  Assets
                </p>
                <div className="bg-black border border-white/10 rounded-2xl overflow-hidden">
                  <DrawerRow
                    icon={<Wallet className="w-4 h-4 text-white" />}
                    label="Balance"
                    onClick={() => setSubSheet('balance')}
                  />
                </div>
              </div>

              {/* Personal tools */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA] px-1">
                  Personal tools
                </p>
                <div className="bg-black border border-white/10 rounded-2xl divide-y divide-white/10 overflow-hidden">
                  <DrawerRow
                    icon={<Activity className="w-4 h-4 text-white" />}
                    label="Activity centre"
                    onClick={() => setSubSheet('activity')}
                  />
                  <DrawerRow
                    icon={<Download className="w-4 h-4 text-white" />}
                    label="Offline videos"
                    onClick={() => setSubSheet('offline')}
                  />
                  <DrawerRow
                    icon={<QrCode className="w-4 h-4 text-white" />}
                    label="Your QR code"
                    onClick={() => setSubSheet('qr')}
                  />
                </div>
              </div>

              {/* Creation & business tools */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA] px-1">
                  Creation &amp; business tools
                </p>
                <div className="bg-black border border-white/10 rounded-2xl divide-y divide-white/10 overflow-hidden">
                  <DrawerRow
                    icon={<Layers className="w-4 h-4 text-[#FE2C55]" />}
                    label="Creator Studio"
                    onClick={() => {
                      onClose();
                      onNavigateCreatorStudio();
                    }}
                  />
                  <DrawerRow
                    icon={<Settings className="w-4 h-4 text-white" />}
                    label={t.settingsPrivacy}
                    onClick={() => {
                      onClose();
                      onNavigateSettings();
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-3 border-t border-white/10 pt-4 mt-6">
          <PWAInstallButton language={language} />

          <div className="grid grid-cols-2 gap-1 p-1 bg-black rounded-xl border border-white/10">
            <button
              type="button"
              onClick={() => onChangeLanguage('en')}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                language === 'en' ? 'bg-[#FE2C55] text-white' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => onChangeLanguage('si')}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                language === 'si' ? 'bg-[#FE2C55] text-white' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              සිංහල
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}

function DrawerRow({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full min-h-[46px] px-4 py-2.5 hover:bg-[#1C1C21] text-sm font-medium text-white flex items-center justify-between gap-3 transition-colors cursor-pointer text-left"
    >
      <span className="flex items-center gap-3 min-w-0">
        {icon}
        <span className="truncate">{label}</span>
      </span>
      <ChevronRight className="w-4 h-4 text-[#A1A1AA] shrink-0" />
    </button>
  );
}

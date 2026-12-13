import { Timestamp } from 'firebase/firestore';

export type LanguageCode = 'en' | 'si';

export type MainTab = 'home' | 'friends' | 'create' | 'inbox' | 'profile' | 'discover' | 'settings';

export type TemplateEffect = 'beat-sync' | 'quote-reel' | 'slow-mo' | 'cinematic';

export type UserRole = 'user' | 'owner';

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  coverUrl: string;
  previewUrl: string;
  durationMs: number;
  genre?: string;
}

export interface AppTemplate {
  id: string;
  name: string;
  subtitle: string;
  effect: TemplateEffect;
  durationSec: number;
  maxSlides: number;
  previewImage: string;
  defaultSoundTitle: string;
  aspectLabel: string;
}

export interface CapCutTemplate {
  id: string;
  name: string;
  creator: string;
  clipsRequired: number;
  durationSec: number;
  previewImage: string;
  capcutUrl: string;
  category: string;
}

export interface UserProfile {
  uid: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  coverUrl: string;
  role: UserRole;
  isPrivate: boolean;
  isSuspended: boolean;
  isVerified: boolean;
  lastVerifiedOrderId?: string;
  lastCoinOrderId?: string;
  followersCount: number;
  followingCount: number;
  totalLikesCount: number;
  coinsBalance?: number;
  diamondsBalance?: number;
  adEarningsUsd?: number;
  createdAt: Timestamp | null;
}

export interface VideoPost {
  id: string;
  creatorId: string;
  creatorUsername: string;
  creatorAvatarUrl: string;
  videoUrl: string;
  thumbnailUrl: string;
  soundUrl?: string;
  soundCoverUrl?: string;
  templateId?: string;
  templateName?: string;
  templateType?: 'NONE' | 'APP' | 'CAPCUT';
  slideUrls?: string[];
  capcutTemplateUrl?: string;
  textOverlay?: string;
  textOverlayPos?: 'top' | 'center' | 'bottom';
  stickers?: string[];
  filterName?: string;
  allowComments?: boolean;
  allowDuetStitch?: boolean;
  muteOriginalAudio?: boolean;
  originalAudioVolume?: number;
  soundVolume?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  isFeatured?: boolean;
  lastBoostOrderId?: string;
  caption: string;
  hashtags: string[];
  soundTitle: string;
  durationMs: number;
  viewsCount: number;
  likesCount: number;
  dislikesCount: number;
  commentsCount: number;
  savesCount: number;
  visibility: 'PUBLIC' | 'FRIENDS' | 'PRIVATE';
  status: 'ACTIVE' | 'REMOVED';
  createdAt: Timestamp | null;
}

export interface RepostRecord {
  id: string;
  userId: string;
  videoId: string;
  createdAt: Timestamp | null;
}

export type TransactionType =
  | 'COIN_PURCHASE'
  | 'GIFT_SENT'
  | 'GIFT_RECEIVED'
  | 'AD_REVENUE'
  | 'PAYOUT'
  | 'VIDEO_BOOST'
  | 'VERIFIED_BADGE'
  | 'PAYOUT_FEE'
  | 'CREATOR_SUBSCRIPTION';

export interface CreatorSubscription {
  id: string;
  subscriberUid: string;
  creatorUid: string;
  creatorUsername: string;
  tierName: string;
  coinsPerMonth: number;
  priceLkr: number;
  status: 'ACTIVE' | 'CANCELLED';
  startedAtMs: number;
  renewsAtMs: number;
}

export interface WalletTransaction {
  id: string;
  userId: string;
  targetUserId: string;
  type: TransactionType;
  amountCoins: number;
  amountDiamonds: number;
  amountUsd: number;
  platformFeeUsd: number;
  amountLkr?: number;
  platformFeeLkr?: number;
  gateway?: string;
  payhereOrderId?: string;
  verifiedByGateway?: boolean;
  fulfillmentSignature?: string;
  description: string;
  createdAt: Timestamp | null;
}

export interface PayoutRequest {
  id: string;
  userId: string;
  username: string;
  amountDiamonds: number;
  amountUsd: number;
  amountLkr: number;
  method: string;
  destinationLabel: string;
  accountHolderName: string;
  status: 'PENDING' | 'PAID' | 'REJECTED';
  adminNote: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PlatformConfig {
  id: string;
  maintenanceMode: boolean;
  platformFeePct: number;
  creatorRewardsUsdPer1kViews: number;
  diamondUsdValue: number;
  usdToLkrRate: number;
  minWithdrawDiamonds: number;
  minFollowersToEarn: number;
  minViewsToEarn: number;
  adsGlobalEnabled: boolean;
  adsRevenueSharePct: number;
  updatedAt: Timestamp | null;
}

export interface OwnerSettingsMain {
  id: string;
  payhereMerchantId: string;
  payhereSandbox: boolean;
  totalCoinSalesLkr: number;
  totalGiftCommissionLkr: number;
  totalBoostRevenueLkr: number;
  totalVerifiedBadgeLkr: number;
  totalPayoutFeesLkr: number;
  totalSubscriptionRevenueLkr?: number;
  totalRevenueLkr: number;
  updatedAt: Timestamp | null;
}

export interface OwnerBankVault {
  id: string;
  bankName: string;
  branchName: string;
  accountNumber: string;
  accountHolderName: string;
  payhereMerchantId: string;
  payhereSandbox: boolean;
  isLocked: boolean;
  updatedAt: Timestamp | null;
}

export type CommentType = 'TEXT' | 'VOICE' | 'VIDEO';

export interface CommentItem {
  id: string;
  videoId: string;
  userId: string;
  username: string;
  avatarUrl: string;
  text: string;
  likesCount: number;
  commentType?: CommentType;
  audioUrl?: string;
  audioDurationMs?: number;
  videoUrl?: string;
  videoThumbnailUrl?: string;
  replyToId?: string;
  replyToUsername?: string;
  createdAtMs?: number;
  createdAt: Timestamp | null;
}

export interface ChatThread {
  id: string;
  participantIds: string[];
  lastMessage: string;
  updatedAt: Timestamp | null;
}

export type ChatMessageType = 'TEXT' | 'EMOJI' | 'VOICE' | 'VIDEO';

export interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  messageType?: ChatMessageType;
  audioUrl?: string;
  audioDurationMs?: number;
  sharedVideoId?: string;
  sharedVideoTitle?: string;
  sharedVideoThumb?: string;
  sharedVideoCreator?: string;
  createdAtMs?: number;
  createdAt: Timestamp | null;
}

export interface LiveRoom {
  id: string;
  hostId: string;
  hostUsername: string;
  title: string;
  isActive: boolean;
  viewerCount: number;
  createdAt: Timestamp | null;
}

export interface LiveComment {
  id: string;
  userId: string;
  username: string;
  text: string;
  createdAt: Timestamp | null;
}

export type NotificationCategory = 'FOLLOWERS' | 'ACTIVITY' | 'SYSTEM';

export interface AppNotification {
  id: string;
  recipientUid: string;
  actorUid: string;
  title: string;
  body: string;
  category?: NotificationCategory;
  actorUsername?: string;
  actorAvatarUrl?: string;
  targetVideoId?: string;
  targetVideoThumb?: string;
  isRead?: boolean;
  createdAtMs?: number;
  createdAt: Timestamp | null;
}

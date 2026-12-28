export type LanguagePref = 'hinglish' | 'hindi' | 'bengali' | 'english';
export type PlanTier = 'free' | 'trial' | 'weekly' | 'plus' | 'vip';
export type ThemePref = 'dark' | 'light';
export type AiStatus = 'online' | 'offline' | 'typing';
export type UserRole = 'user' | 'super_admin';
export type AccountStatus = 'active' | 'blocked' | 'deleted';
export type AiMood =
  | 'happy'
  | 'affectionate'
  | 'playful'
  | 'curious'
  | 'sulky'
  | 'missing_you';
export type BondLevel = 'Acquaintance' | 'Bestie' | 'Crush' | 'Soulmate';

export interface UserProfile {
  uid: string;
  name: string;
  email?: string | null;
  dob: string;
  is18Plus: boolean;
  languagePref: LanguagePref;
  planTier: PlanTier;
  trialUsed: boolean;
  dailyMsgCount: number;
  dailyCallSeconds: number;
  coinBalance: number;
  themePref: ThemePref;
  quietHoursStart: number;
  quietHoursEnd: number;
  role?: UserRole;
  accountStatus?: AccountStatus;
  blockReason?: string | null;
  riskScore?: number;
  flagCount?: number;
  totalSpentInr?: number;
  lastActiveAt?: number;
  chatCloudSyncEnabled?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CompanionState {
  uid: string;
  personaName: string;
  aiStatus: AiStatus;
  lastSeenAt: number;
  aiMood: AiMood;
  bondPoints: number;
  bondLevel: BondLevel;
  lastGiftAt: number | null;
  lastUserMsgAt: number | null;
  sulkingApologyCount: number;
  proactiveSentToday: number;
  proactiveSingleCountToday?: number;
  proactiveBurstCountToday?: number;
  proactiveDayKey?: string;
  lastProactiveKind?: 'single' | 'burst' | null;
  lastProactiveAt: number | null;
  spicyModeEnabled: boolean;
  totalMessages: number;
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  uid: string;
  sender: 'user' | 'ai';
  text: string;
  isVoiceNote?: boolean;
  audioDurationSec?: number;
  audioBase64?: string | null;
  giftId?: string | null;
  replyToText?: string | null;
  replyToSender?: 'user' | 'ai' | null;
  reactionUser?: string | null;
  reactionAi?: string | null;
  isQuotaReminder?: boolean;
  paidPhotoId?: string | null;
  paidPhotoTitle?: string | null;
  paidPhotoPriceInr?: number | null;
  paidPhotoCaption?: string | null;
  paidPhotoUrl?: string | null;
  status: 'sent' | 'delivered' | 'seen';
  createdAt: number;
}

export interface MemoryItem {
  id: string;
  uid: string;
  type: 'fact' | 'gift' | 'emotion';
  summary: string;
  importanceScore: number;
  giftId?: string | null;
  createdAt: number;
}

export interface TransactionRecord {
  id: string;
  uid: string;
  provider: 'revenuecat' | 'cashfree' | 'razorpay';
  type: 'subscription' | 'gift' | 'coins';
  itemId: string;
  amountInr: number;
  status: 'completed' | 'pending' | 'failed';
  createdAt: number;
}

export interface SafetyFlagRecord {
  id: string;
  uid: string;
  userName: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  category: 'minor_safety' | 'self_harm' | 'illegal_violence' | 'creepy_harassment' | 'stalking_doxxing' | 'spam_abuse';
  riskDelta: number;
  excerpt: string;
  resolved: boolean;
  createdAt: number;
}

export interface SafetyReportRecord {
  id: string;
  uid: string;
  messageId: string;
  messageText: string;
  reason: 'inappropriate' | 'harassment' | 'unsafe' | 'other';
  details?: string;
  createdAt: number;
}

export interface AdminAuditRecord {
  id: string;
  adminUid: string;
  adminName: string;
  action:
    | 'block_user'
    | 'unblock_user'
    | 'delete_user'
    | 'restore_user'
    | 'inspect_chat'
    | 'update_avatar'
    | 'update_plan'
    | 'resolve_flag'
    | 'update_config';
  targetUid?: string | null;
  reason: string;
  createdAt: number;
}

export interface AppGlobalConfig {
  personaName: string;
  avatarUrl: string;
  maintenanceMode: boolean;
  autoBlockHighRisk: boolean;
  autoBlockThreshold: number;
  announcementBanner: string;
  localFirstChatDefault: boolean;
  updatedAt: number;
}

export interface GiftItem {
  id: string;
  name: string;
  subtitle: string;
  priceInr: number;
  coinCost: number;
  bondXp: number;
  imageUrl: string;
  unlocksVoiceNote: boolean;
  triggersAutoCall: boolean;
  rewardLabel: string;
}

export interface SubscriptionPlan {
  id: PlanTier;
  name: string;
  priceLabel: string;
  amountInr: number;
  cadence: string;
  dailyMessages: number | 'Unlimited';
  dailyCallMinutes: number;
  memoryDepth: string;
  proactiveAway: boolean;
  onDemandCalls: boolean;
  bonusCoins: number;
  highlight?: string;
}

export interface StructuredChatResponse {
  reaction_to_user: string | null;
  replies: string[];
  trigger_call: boolean;
  mood_delta: number;
  memory_fact?: string | null;
  model_route?: 'primary' | 'uncensored' | 'guardrail';
  active_provider?: string;
  active_model?: string;
  blocked?: boolean;
}

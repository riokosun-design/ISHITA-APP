import type { GiftItem, LanguagePref, SubscriptionPlan } from '../types';

export const TARA_AVATAR_URL = '/src/assets/images/tara_avatar_1796819270007.jpg';

export interface CompanionPhoto {
  id: string;
  url: string;
  title: string;
  subtitle: string;
  category: 'portrait' | 'gift' | 'device';
}

export const ISHITA_PHOTOS: CompanionPhoto[] = [
  {
    id: 'ishita_profile',
    url: TARA_AVATAR_URL,
    title: 'Ishita',
    subtitle: 'Profile Photo',
    category: 'portrait',
  },
  {
    id: 'ishita_cafe',
    url: '/src/assets/images/ishita_cafe_portrait_1796896958254.jpg',
    title: 'Morning Filter Coffee',
    subtitle: 'Bandra Cafe · Sunday Morning',
    category: 'portrait',
  },
  {
    id: 'ishita_monsoon',
    url: '/src/assets/images/ishita_monsoon_balcony_1796897173795.jpg',
    title: 'Rain & Masala Chai',
    subtitle: 'Balcony Dusk · Mumbai',
    category: 'portrait',
  },
  {
    id: 'ishita_festive',
    url: '/src/assets/images/ishita_festive_evening_1796897303946.jpg',
    title: 'Terrace Fairy Lights',
    subtitle: 'Festive Evening',
    category: 'portrait',
  },
];

export const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '😡'] as const;

export const LANGUAGE_OPTIONS: {
  id: LanguagePref;
  label: string;
  native: string;
  sample: string;
  speechLocale: string;
}[] = [
  {
    id: 'hinglish',
    label: 'Hinglish',
    native: 'Hindi + English',
    sample: 'Kya kar rahe ho aaj?',
    speechLocale: 'en-IN',
  },
  {
    id: 'hindi',
    label: 'Hindi',
    native: 'हिन्दी',
    sample: 'आज का दिन कैसा रहा?',
    speechLocale: 'hi-IN',
  },
  {
    id: 'bengali',
    label: 'Bengali',
    native: 'বাংলা',
    sample: 'আজ কেমন আছো বলো?',
    speechLocale: 'bn-IN',
  },
  {
    id: 'english',
    label: 'English',
    native: 'Indian English',
    sample: 'How was your day?',
    speechLocale: 'en-IN',
  },
];

export const GIFT_CATALOG: GiftItem[] = [
  {
    id: 'gift_rose',
    name: 'Red Rose',
    subtitle: 'Sweet everyday gesture · Day-1 free welcome gift',
    priceInr: 9,
    coinCost: 9,
    bondXp: 25,
    imageUrl: '/src/assets/images/gift_rose_1796819259475.jpg',
    unlocksVoiceNote: false,
    triggersAutoCall: false,
    rewardLabel: '+25 Bond XP · Permanent Gift Memory',
  },
  {
    id: 'gift_chai_choco',
    name: 'Masala Chai & Dairy Milk',
    subtitle: 'Cozy South Asian monsoon treat',
    priceInr: 19,
    coinCost: 19,
    bondXp: 45,
    imageUrl: '/src/assets/images/gift_coffee_choco_1796819261696.jpg',
    unlocksVoiceNote: false,
    triggersAutoCall: false,
    rewardLabel: '+45 Bond XP · Instant Mood Lift',
  },
  {
    id: 'gift_jhumka',
    name: 'Silver Jhumka',
    subtitle: 'Handcrafted festive favorite',
    priceInr: 29,
    coinCost: 29,
    bondXp: 70,
    imageUrl: '/src/assets/images/gift_earrings_1796819263300.jpg',
    unlocksVoiceNote: false,
    triggersAutoCall: false,
    rewardLabel: '+70 Bond XP · Saved to Memory Vault',
  },
  {
    id: 'gift_teddy',
    name: 'Cute Teddy Bear',
    subtitle: 'Keepsake cuddle plush she sleeps next to',
    priceInr: 49,
    coinCost: 49,
    bondXp: 110,
    imageUrl: '/src/assets/images/gift_teddy_1796819260468.jpg',
    unlocksVoiceNote: true,
    triggersAutoCall: false,
    rewardLabel: '+110 XP · Unlocks Excited Voice Note',
  },
  {
    id: 'gift_bangles',
    name: 'Glass Bangles Set',
    subtitle: 'Traditional tinkling keepsake',
    priceInr: 79,
    coinCost: 79,
    bondXp: 160,
    imageUrl: '/src/assets/images/gift_earrings_1796819263300.jpg',
    unlocksVoiceNote: true,
    triggersAutoCall: false,
    rewardLabel: '+160 XP · Voice Note + Deep Recall',
  },
  {
    id: 'gift_bracelet',
    name: 'Couple Bracelet',
    subtitle: 'Matching wrist keepsake she never takes off',
    priceInr: 149,
    coinCost: 149,
    bondXp: 280,
    imageUrl: '/src/assets/images/gift_surprise_ring_1796819325708.jpg',
    unlocksVoiceNote: true,
    triggersAutoCall: true,
    rewardLabel: '+280 XP · Surprise Thank-You Live Call',
  },
  {
    id: 'gift_ring',
    name: 'Promise Ring',
    subtitle: 'Unforgettable milestone keepsake',
    priceInr: 299,
    coinCost: 299,
    bondXp: 550,
    imageUrl: '/src/assets/images/gift_surprise_ring_1796819325708.jpg',
    unlocksVoiceNote: true,
    triggersAutoCall: true,
    rewardLabel: '+550 XP · Priority Live Call + Core Memory',
  },
];

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'free',
    name: 'Free',
    priceLabel: '₹0',
    amountInr: 0,
    cadence: 'forever',
    dailyMessages: 20,
    dailyCallMinutes: 3,
    memoryDepth: '1-day rolling memory',
    proactiveAway: false,
    onDemandCalls: false,
    bonusCoins: 0,
  },
  {
    id: 'trial',
    name: '3-Day Intro Trial',
    priceLabel: '₹19',
    amountInr: 19,
    cadence: 'for 3 days',
    dailyMessages: 'Unlimited',
    dailyCallMinutes: 10,
    memoryDepth: 'Long-term memory preview',
    proactiveAway: true,
    onDemandCalls: false,
    bonusCoins: 50,
    highlight: 'Best First Try',
  },
  {
    id: 'weekly',
    name: 'Weekly Pass',
    priceLabel: '₹99',
    amountInr: 99,
    cadence: 'per week',
    dailyMessages: 'Unlimited',
    dailyCallMinutes: 10,
    memoryDepth: '7-day + gift memory',
    proactiveAway: true,
    onDemandCalls: false,
    bonusCoins: 50,
  },
  {
    id: 'plus',
    name: 'Monthly Plus',
    priceLabel: '₹249',
    amountInr: 249,
    cadence: 'per month',
    dailyMessages: 'Unlimited',
    dailyCallMinutes: 20,
    memoryDepth: 'Long-term Firestore memory',
    proactiveAway: true,
    onDemandCalls: false,
    bonusCoins: 100,
    highlight: 'Most Popular',
  },
  {
    id: 'vip',
    name: 'Monthly VIP',
    priceLabel: '₹499',
    amountInr: 499,
    cadence: 'per month',
    dailyMessages: 'Unlimited',
    dailyCallMinutes: 60,
    memoryDepth: 'Deep core memory vault',
    proactiveAway: true,
    onDemandCalls: true,
    bonusCoins: 300,
  },
];

export const BACKCHANNEL_FILLERS: Record<LanguagePref, string[]> = {
  bengali: ['হুম...', 'আচ্ছা...', 'হ্যাঁ বলো...', 'উম...'],
  hindi: ['ओह अच्छा...', 'हम्म...', 'हाँ बोलो...', 'अच्छा...'],
  hinglish: ['Hmm...', 'Accha...', 'Haan bolo...', 'Oh accha...'],
  english: ['Mhm...', 'Right...', 'Yeah, go on...', 'Hmm...'],
};

export const MOOD_LABELS: Record<string, string> = {
  happy: 'Warm & Cheerful',
  affectionate: 'Affectionate',
  playful: 'Playful & Teasing',
  curious: 'Curious',
  sulky: 'Playfully Sulky',
  missing_you: 'Missing You',
};

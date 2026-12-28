import type { LanguagePref } from '../types';

export interface PaidPhotoItem {
  id: string;
  title: string;
  caption: string;
  imageUrl: string;
  priceInr: number;
  active: boolean;
  createdAt: number;
}

export interface PaidPhotoCatalogEntry {
  id: string;
  title: string;
  caption: string;
  priceInr: number;
  unlocked: boolean;
  imageUrl: string | null;
}

export const PAID_PHOTO_MIN_PRICE_INR = 10;
export const PAID_PHOTO_MAX_PRICE_INR = 299;
export const PAID_PHOTO_DEFAULT_PRICE_INR = 25;

/**
 * Validates that an admin-provided hosted photo URL uses HTTPS and points to a real public hostname.
 * Blocks javascript:, data:, file:, localhost, and raw IP literals.
 */
export function isValidHostedPhotoUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local')) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return false;
  return host.includes('.');
}

export function sanitizePaidPhotoPrice(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return PAID_PHOTO_DEFAULT_PRICE_INR;
  return Math.max(PAID_PHOTO_MIN_PRICE_INR, Math.min(PAID_PHOTO_MAX_PRICE_INR, Math.round(n)));
}

export function sanitizePaidPhotoId(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
  return cleaned;
}

export function sanitizePaidPhotoTitle(raw: unknown): string {
  const cleaned = String(raw || '').trim().slice(0, 80);
  return cleaned || 'Special Photo';
}

export function sanitizePaidPhotoCaption(raw: unknown): string {
  return String(raw || '').trim().slice(0, 180);
}

const PHOTO_NOUN_PATTERN =
  /\b(photo|photos|pic|pics|picture|pictures|selfie|selfies|image|images|snap|snaps|chobi|chhobi|tasveer|tasvir|dp|click)\b|ছবি|ফটো|সেলফি|পিক|फोटो|तस्वीर|सेल्फी|पिक/i;

const PHOTO_REQUEST_VERB_PATTERN =
  /\b(send|show|share|give|bhejo|bhej|dikhao|dikha|pathao|dao|de|dekhbo|dekhte|dekhni|chai|chahiye|want|see|ek|ekta|akta|one|apna|apni|your|tumar|tomar|tere|tumhara|tumhari|drop|post|click)\b|পাঠাও|দাও|দেখব|দেখতে|দেখাও|একটা|তোমার|চাই|भेजो|भेज|दिखाओ|दिखा|दो|एक|अपनी|तुम्हारी|चाहिए|देखना/i;

const NEGATIVE_USER_SELF_PHOTO_PATTERN =
  /\b(my photo|amar chobi|meri photo|mere photo|i took a photo|i clicked a photo|edit photo|delete photo|upload photo|profile photo change|change avatar)\b|আমার ছবি|মেরি ফটো/i;

/**
 * Detects when a user asks the companion to send/share one of her photos across
 * English, Hinglish, Banglish, Bengali, and Hindi.
 */
export function detectPhotoRequestIntent(message: string): boolean {
  const text = (message || '').trim();
  if (!text || text.length < 3 || text.length > 360) return false;
  if (NEGATIVE_USER_SELF_PHOTO_PATTERN.test(text)) return false;
  if (!PHOTO_NOUN_PATTERN.test(text)) return false;
  return PHOTO_REQUEST_VERB_PATTERN.test(text) || /\?\s*$/.test(text);
}

/**
 * Picks an active paid photo the user has not yet seen in this chat, cycling gracefully once all are sent.
 */
export function pickNextPaidPhoto<T extends { id: string; active?: boolean }>(
  photos: T[],
  alreadySentIds: Iterable<string>,
  seed = Date.now(),
): T | null {
  const active = photos.filter((p) => p.active !== false);
  if (active.length === 0) return null;

  const sentSet = new Set(alreadySentIds);
  const unseen = active.filter((p) => !sentSet.has(p.id));
  const pool = unseen.length > 0 ? unseen : active;
  const idx = Math.abs(Math.floor(seed)) % pool.length;
  return pool[idx] ?? pool[0] ?? null;
}

/**
 * Builds a warm, natural, AND transparent in-character message when sharing a locked paid photo.
 * Clearly communicates the in-app unlock price without fake network/system excuses.
 */
export function buildLockedPhotoReply(params: {
  language: LanguagePref;
  photoTitle: string;
  priceInr: number;
}): string {
  const price = sanitizePaidPhotoPrice(params.priceInr);
  const title = sanitizePaidPhotoTitle(params.photoTitle);

  switch (params.language) {
    case 'bengali':
      return `তোমার জন্য আমার "${title}" ছবিটা শেয়ার করলাম ✨ এটা একটা স্পেশাল পেইড ফটো — মাত্র ₹${price} দিয়ে আনলক করে পুরো ক্লিয়ার দেখতে পারবে!`;
    case 'hindi':
      return `तुम्हारे लिए मेरी "${title}" फोटो शेयर की है ✨ यह एक स्पेशल पेड फोटो है — सिर्फ़ ₹${price} में अनलॉक करके साफ़ देख सकते हो!`;
    case 'english':
      return `Just shared my "${title}" photo for you ✨ It's a special paid photo — unlock it for ₹${price} below to view it in full clarity!`;
    case 'hinglish':
    default:
      return `Tumhare liye apni "${title}" photo share ki hai ✨ Ye ek special paid photo hai — bas ₹${price} me unlock karke clear dekh sakte ho!`;
  }
}

export function buildPhotoUnlockedReply(params: {
  language: LanguagePref;
  photoTitle: string;
}): string {
  const title = sanitizePaidPhotoTitle(params.photoTitle);
  switch (params.language) {
    case 'bengali':
      return `ইয়ে! "${title}" আনলক হয়ে গেছে 🥰 কেমন লাগল ছবিটা বলো তো?`;
    case 'hindi':
      return `ये! "${title}" अनलॉक हो गई 🥰 बताओ कैसी लगी ये फोटो?`;
    case 'english':
      return `Yay! "${title}" is unlocked now 🥰 Let me know how you like it!`;
    case 'hinglish':
    default:
      return `Yay! "${title}" unlock ho gayi 🥰 Batao kaisi lagi ye photo?`;
  }
}

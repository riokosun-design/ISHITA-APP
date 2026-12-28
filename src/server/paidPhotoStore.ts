import fs from 'node:fs';
import path from 'node:path';
import {
  isValidHostedPhotoUrl,
  sanitizePaidPhotoCaption,
  sanitizePaidPhotoId,
  sanitizePaidPhotoPrice,
  sanitizePaidPhotoTitle,
  type PaidPhotoCatalogEntry,
  type PaidPhotoItem,
} from '../engine/paidPhotos.ts';

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0452304372';
const FIRESTORE_DB_ID =
  process.env.FIREBASE_DATABASE_ID || 'ai-studio-5b6e47d8-ab99-4e6a-a3f8-d4a5d91e4a0d';

interface PersistedPaidPhotoState {
  photosById: Record<string, PaidPhotoItem>;
  unlockedByUser: Record<string, string[]>;
}

const DEFAULT_STORE_PATH = path.resolve(process.cwd(), '.ishita_paid_photos.json');

function parseFirestoreString(field: unknown): string {
  if (!field || typeof field !== 'object') return '';
  const f = field as Record<string, unknown>;
  return typeof f.stringValue === 'string' ? f.stringValue : '';
}

function parseFirestoreNumber(field: unknown): number | null {
  if (!field || typeof field !== 'object') return null;
  const f = field as Record<string, unknown>;
  if (typeof f.integerValue === 'string' || typeof f.integerValue === 'number') {
    const n = Number(f.integerValue);
    return Number.isFinite(n) ? n : null;
  }
  if (typeof f.doubleValue === 'number' && Number.isFinite(f.doubleValue)) {
    return f.doubleValue;
  }
  return null;
}

function parseFirestoreBool(field: unknown, fallback = true): boolean {
  if (!field || typeof field !== 'object') return fallback;
  const f = field as Record<string, unknown>;
  return typeof f.booleanValue === 'boolean' ? f.booleanValue : fallback;
}

export class PaidPhotoStore {
  private readonly storePath: string;
  private photosById = new Map<string, PaidPhotoItem>();
  private unlockedByUser = new Map<string, Set<string>>();
  private lastFirestoreSyncAt = 0;

  constructor(storePath: string = DEFAULT_STORE_PATH) {
    this.storePath = storePath;
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.storePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.storePath, 'utf8')) as Partial<PersistedPaidPhotoState>;
      if (raw.photosById && typeof raw.photosById === 'object') {
        for (const [id, item] of Object.entries(raw.photosById)) {
          if (item && isValidHostedPhotoUrl(item.imageUrl)) {
            this.photosById.set(id, {
              id: sanitizePaidPhotoId(item.id || id),
              title: sanitizePaidPhotoTitle(item.title),
              caption: sanitizePaidPhotoCaption(item.caption),
              imageUrl: item.imageUrl.trim(),
              priceInr: sanitizePaidPhotoPrice(item.priceInr),
              active: item.active !== false,
              createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
            });
          }
        }
      }
      if (raw.unlockedByUser && typeof raw.unlockedByUser === 'object') {
        for (const [uid, ids] of Object.entries(raw.unlockedByUser)) {
          if (Array.isArray(ids)) {
            this.unlockedByUser.set(uid, new Set(ids.map((v) => String(v))));
          }
        }
      }
    } catch {
      // ignore corrupted cache file
    }
  }

  private saveToDisk(): void {
    try {
      const photosObj: Record<string, PaidPhotoItem> = {};
      for (const [id, item] of this.photosById.entries()) {
        photosObj[id] = item;
      }
      const unlockedObj: Record<string, string[]> = {};
      for (const [uid, set] of this.unlockedByUser.entries()) {
        unlockedObj[uid] = Array.from(set);
      }
      fs.writeFileSync(
        this.storePath,
        JSON.stringify({ photosById: photosObj, unlockedByUser: unlockedObj }, null, 2),
        'utf8',
      );
    } catch {
      // ignore read-only fs errors
    }
  }

  /**
   * Refreshes the in-memory photo catalog from Firestore REST so Render free-tier restarts
   * never lose admin-uploaded photos.
   */
  async syncFromFirestoreIfStale(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - this.lastFirestoreSyncAt < 60_000) return;
    this.lastFirestoreSyncAt = now;

    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/paidPhotos?pageSize=100`;
    try {
      const res = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) return;
      const payload = (await res.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, unknown> }>;
      };
      if (!Array.isArray(payload.documents)) return;

      const synced = new Map<string, PaidPhotoItem>();
      for (const doc of payload.documents) {
        const fields = doc.fields || {};
        const namePart = (doc.name || '').split('/').pop() || '';
        const id = sanitizePaidPhotoId(parseFirestoreString(fields.id) || namePart);
        const imageUrl = parseFirestoreString(fields.imageUrl).trim();
        if (!id || !isValidHostedPhotoUrl(imageUrl)) continue;
        synced.set(id, {
          id,
          title: sanitizePaidPhotoTitle(parseFirestoreString(fields.title)),
          caption: sanitizePaidPhotoCaption(parseFirestoreString(fields.caption)),
          imageUrl,
          priceInr: sanitizePaidPhotoPrice(parseFirestoreNumber(fields.priceInr)),
          active: parseFirestoreBool(fields.active, true),
          createdAt: parseFirestoreNumber(fields.createdAtMs) ?? Date.now(),
        });
      }

      if (synced.size > 0 || payload.documents.length === 0) {
        this.photosById = synced;
        this.saveToDisk();
      }
    } catch {
      // keep existing disk/memory catalog on transient network error
    }
  }

  upsertPhoto(input: Partial<PaidPhotoItem> & { imageUrl: string }): PaidPhotoItem | null {
    if (!isValidHostedPhotoUrl(input.imageUrl)) return null;
    const id = sanitizePaidPhotoId(input.id) || `photo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const item: PaidPhotoItem = {
      id,
      title: sanitizePaidPhotoTitle(input.title),
      caption: sanitizePaidPhotoCaption(input.caption),
      imageUrl: input.imageUrl.trim(),
      priceInr: sanitizePaidPhotoPrice(input.priceInr),
      active: input.active !== false,
      createdAt: typeof input.createdAt === 'number' ? input.createdAt : Date.now(),
    };
    this.photosById.set(id, item);
    this.saveToDisk();
    return item;
  }

  deletePhoto(photoId: string): boolean {
    const id = sanitizePaidPhotoId(photoId);
    const removed = this.photosById.delete(id);
    if (removed) this.saveToDisk();
    return removed;
  }

  getPhotoById(photoId: string): PaidPhotoItem | null {
    const id = sanitizePaidPhotoId(photoId);
    return this.photosById.get(id) ?? null;
  }

  listAllAdmin(): PaidPhotoItem[] {
    return Array.from(this.photosById.values()).sort((a, b) => b.createdAt - a.createdAt);
  }

  isUnlocked(userId: string, photoId: string): boolean {
    const set = this.unlockedByUser.get(userId);
    return Boolean(set?.has(sanitizePaidPhotoId(photoId)));
  }

  markUnlocked(userId: string, photoId: string): void {
    const id = sanitizePaidPhotoId(photoId);
    if (!userId || !id) return;
    let set = this.unlockedByUser.get(userId);
    if (!set) {
      set = new Set<string>();
      this.unlockedByUser.set(userId, set);
    }
    set.add(id);
    this.saveToDisk();
  }

  listCatalogForUser(userId: string, isSuperAdmin: boolean): PaidPhotoCatalogEntry[] {
    return Array.from(this.photosById.values())
      .filter((p) => p.active || isSuperAdmin)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((p) => {
        const unlocked = isSuperAdmin || this.isUnlocked(userId, p.id);
        return {
          id: p.id,
          title: p.title,
          caption: p.caption,
          priceInr: p.priceInr,
          unlocked,
          imageUrl: unlocked ? p.imageUrl : null,
        };
      });
  }
}

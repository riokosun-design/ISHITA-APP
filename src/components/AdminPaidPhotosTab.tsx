import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Link2,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  PAID_PHOTO_DEFAULT_PRICE_INR,
  PAID_PHOTO_MAX_PRICE_INR,
  PAID_PHOTO_MIN_PRICE_INR,
  isValidHostedPhotoUrl,
  sanitizePaidPhotoCaption,
  sanitizePaidPhotoPrice,
  sanitizePaidPhotoTitle,
  type PaidPhotoItem,
} from '../engine/paidPhotos';
import {
  deleteAdminPaidPhoto,
  upsertAdminPaidPhoto,
} from '../engine/monetizationClient';
import {
  deletePaidPhotoFromFirestore,
  fetchPaidPhotosFromFirestore,
  savePaidPhotoToFirestore,
  writeAdminAuditLog,
} from '../lib/storage';
import type { UserProfile } from '../types';

interface AdminPaidPhotosTabProps {
  currentUser: UserProfile;
  isFirebaseSynced: boolean;
  onShowNotice: (msg: string) => void;
}

const LOCAL_ADMIN_PHOTOS_KEY = 'ishita_admin_paid_photos_cache_v1';
const QUICK_PRICES = [20, 25, 29, 30];

export const AdminPaidPhotosTab: React.FC<AdminPaidPhotosTabProps> = ({
  currentUser,
  isFirebaseSynced,
  onShowNotice,
}) => {
  const [photos, setPhotos] = useState<PaidPhotoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [priceInr, setPriceInr] = useState<number>(PAID_PHOTO_DEFAULT_PRICE_INR);

  const loadPhotos = useCallback(async () => {
    setLoading(true);
    try {
      if (isFirebaseSynced) {
        const cloud = await fetchPaidPhotosFromFirestore();
        setPhotos(cloud);
        try {
          localStorage.setItem(LOCAL_ADMIN_PHOTOS_KEY, JSON.stringify(cloud));
        } catch {
          // ignore
        }
      } else {
        const cached = localStorage.getItem(LOCAL_ADMIN_PHOTOS_KEY);
        setPhotos(cached ? (JSON.parse(cached) as PaidPhotoItem[]) : []);
      }
    } catch {
      setPhotos([]);
    } finally {
      setLoading(false);
    }
  }, [isFirebaseSynced]);

  useEffect(() => {
    void loadPhotos();
  }, [loadPhotos]);

  const trimmedUrl = imageUrl.trim();
  const urlValid = isValidHostedPhotoUrl(trimmedUrl);

  const handleAddPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlValid) {
      onShowNotice('Please paste a valid public HTTPS image URL (e.g. ImgBB / Postimages).');
      return;
    }

    const cleanPrice = sanitizePaidPhotoPrice(priceInr);
    const item: PaidPhotoItem = {
      id: `photo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: sanitizePaidPhotoTitle(title || 'Special Photo'),
      caption: sanitizePaidPhotoCaption(caption),
      imageUrl: trimmedUrl,
      priceInr: cleanPrice,
      active: true,
      createdAt: Date.now(),
    };

    setSaving(true);
    try {
      if (isFirebaseSynced) {
        await savePaidPhotoToFirestore(item);
      }
      await upsertAdminPaidPhoto(item);
      const next = [item, ...photos];
      setPhotos(next);
      try {
        localStorage.setItem(LOCAL_ADMIN_PHOTOS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      void writeAdminAuditLog(
        {
          adminUid: currentUser.uid,
          adminName: currentUser.name,
          action: 'update_config',
          targetUid: null,
          reason: `Added paid photo "${item.title}" (₹${item.priceInr})`,
        },
        isFirebaseSynced,
      );
      setTitle('');
      setImageUrl('');
      setCaption('');
      setPriceInr(PAID_PHOTO_DEFAULT_PRICE_INR);
      onShowNotice(`Paid photo "${item.title}" (₹${item.priceInr}) added live!`);
    } catch {
      onShowNotice('Could not save paid photo. Please check your HTTPS URL and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (photo: PaidPhotoItem) => {
    const updated: PaidPhotoItem = { ...photo, active: !photo.active };
    try {
      if (isFirebaseSynced) {
        await savePaidPhotoToFirestore(updated);
      }
      await upsertAdminPaidPhoto(updated);
      const next = photos.map((p) => (p.id === photo.id ? updated : p));
      setPhotos(next);
      try {
        localStorage.setItem(LOCAL_ADMIN_PHOTOS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      onShowNotice(updated.active ? `"${photo.title}" enabled in chat.` : `"${photo.title}" hidden from chat.`);
    } catch {
      onShowNotice('Could not update photo status.');
    }
  };

  const handleDelete = async (photo: PaidPhotoItem) => {
    try {
      if (isFirebaseSynced) {
        await deletePaidPhotoFromFirestore(photo.id);
      }
      await deleteAdminPaidPhoto(photo.id);
      const next = photos.filter((p) => p.id !== photo.id);
      setPhotos(next);
      try {
        localStorage.setItem(LOCAL_ADMIN_PHOTOS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      onShowNotice(`Removed "${photo.title}".`);
    } catch {
      onShowNotice('Could not delete photo.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-display font-semibold tracking-tight">
          Paid Photo Library (₹20–₹30 Unlock)
        </h1>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
          Paste hosted HTTPS image URLs (ImgBB, Postimages, Cloudinary, etc.). When a user asks Rimi for a photo in chat, she sends one as a locked card that users can unlock via PayZapi UPI.
        </p>
      </div>

      {/* Add Photo Form */}
      <form
        onSubmit={(e) => void handleAddPhoto(e)}
        className="p-5 rounded-xl bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-800 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-8 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="paid-photo-title"
                  className="block text-xs font-medium text-zinc-500 dark:text-zinc-400"
                >
                  Photo Title
                </label>
                <input
                  id="paid-photo-title"
                  data-testid="admin-paid-photo-title"
                  type="text"
                  maxLength={80}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Evening Coffee Selfie"
                  className="w-full h-10 px-3 rounded-lg bg-zinc-50 dark:bg-[#121215] border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-rose-500"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="paid-photo-price"
                  className="block text-xs font-medium text-zinc-500 dark:text-zinc-400"
                >
                  Unlock Price (₹{PAID_PHOTO_MIN_PRICE_INR}–₹{PAID_PHOTO_MAX_PRICE_INR})
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="paid-photo-price"
                    data-testid="admin-paid-photo-price"
                    type="number"
                    min={PAID_PHOTO_MIN_PRICE_INR}
                    max={PAID_PHOTO_MAX_PRICE_INR}
                    value={priceInr}
                    onChange={(e) => setPriceInr(Number(e.target.value))}
                    className="w-20 h-10 px-2.5 rounded-lg bg-zinc-50 dark:bg-[#121215] border border-zinc-200 dark:border-zinc-700 text-sm font-mono focus:outline-none focus:border-rose-500"
                  />
                  {QUICK_PRICES.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setPriceInr(amt)}
                      className={`h-10 px-2.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                        priceInr === amt
                          ? 'bg-rose-600 border-rose-600 text-white'
                          : 'bg-zinc-50 dark:bg-[#121215] border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:border-rose-400'
                      }`}
                    >
                      ₹{amt}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="paid-photo-url"
                className="block text-xs font-medium text-zinc-500 dark:text-zinc-400"
              >
                Hosted HTTPS Image URL
              </label>
              <div className="relative">
                <Link2 className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="paid-photo-url"
                  data-testid="admin-paid-photo-url"
                  type="url"
                  required
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="https://i.ibb.co/your-image.jpg"
                  className="w-full h-10 pl-9 pr-3 rounded-lg bg-zinc-50 dark:bg-[#121215] border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-rose-500"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="paid-photo-caption"
                className="block text-xs font-medium text-zinc-500 dark:text-zinc-400"
              >
                Caption After Unlock (Optional)
              </label>
              <input
                id="paid-photo-caption"
                type="text"
                maxLength={180}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Just for you — clicked this on my balcony!"
                className="w-full h-10 px-3 rounded-lg bg-zinc-50 dark:bg-[#121215] border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-rose-500"
              />
            </div>
          </div>

          {/* Live Preview Thumbnail */}
          <div className="md:col-span-4 flex flex-col justify-between gap-3">
            <div className="aspect-[4/3] rounded-xl overflow-hidden border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-[#121215] flex items-center justify-center">
              {urlValid ? (
                <img
                  src={trimmedUrl}
                  alt="Preview"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-center px-3">
                  <ImageIcon className="w-7 h-7 mx-auto text-zinc-400 mb-1.5" />
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Live preview appears after pasting a valid HTTPS URL
                  </p>
                </div>
              )}
            </div>

            <button
              type="submit"
              data-testid="admin-add-paid-photo-btn"
              disabled={saving || !urlValid}
              className="h-10 w-full rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              {saving ? 'Saving...' : `Add Photo · ₹${sanitizePaidPhotoPrice(priceInr)}`}
            </button>
          </div>
        </div>
      </form>

      {/* Saved Photo Library */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">
            Saved Photos ({photos.length})
          </h2>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Active: {photos.filter((p) => p.active).length}
          </span>
        </div>

        {loading ? (
          <div className="p-6 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
            Loading photo library...
          </div>
        ) : photos.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 text-center space-y-1.5">
            <ImageIcon className="w-8 h-8 mx-auto text-zinc-400" />
            <p className="text-sm font-medium">No paid photos added yet</p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Add one or more hosted HTTPS URLs above so Rimi can share them as locked unlockable cards when users ask for a photo.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {photos.map((photo) => (
              <div
                key={photo.id}
                data-testid={`admin-photo-card-${photo.id}`}
                className="rounded-xl overflow-hidden bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-800 flex flex-col"
              >
                <div className="relative aspect-[4/3] bg-zinc-900 overflow-hidden">
                  <img
                    src={photo.imageUrl}
                    alt={photo.title}
                    referrerPolicy="no-referrer"
                    className={`w-full h-full object-cover transition-opacity ${
                      photo.active ? 'opacity-100' : 'opacity-45'
                    }`}
                  />
                  <div className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-black/75 text-white text-xs font-mono font-semibold">
                    ₹{photo.priceInr}
                  </div>
                  <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-black/70 text-[10px] font-medium text-white flex items-center gap-1">
                    {photo.active ? (
                      <>
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                        Active
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3 h-3 text-zinc-300" />
                        Hidden
                      </>
                    )}
                  </div>
                </div>

                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{photo.title}</div>
                    {photo.caption && (
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 mt-0.5">
                        {photo.caption}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(photo)}
                      className="flex-1 h-8 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {photo.active ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {photo.active ? 'Hide' : 'Show'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(photo)}
                      aria-label={`Delete ${photo.title}`}
                      className="h-8 px-2.5 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

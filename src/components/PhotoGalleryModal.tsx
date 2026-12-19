import React, { useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ImagePlus, X, ZoomIn } from 'lucide-react';
import type { CompanionPhoto } from '../data/catalog';

interface PhotoGalleryModalProps {
  open: boolean;
  onClose: () => void;
  personaName: string;
  photos: CompanionPhoto[];
  onSelectPhoto: (index: number) => void;
  onUploadLocalPhoto: (photo: CompanionPhoto) => void;
}

export const PhotoGalleryModal: React.FC<PhotoGalleryModalProps> = ({
  open,
  onClose,
  personaName,
  photos,
  onSelectPhoto,
  onUploadLocalPhoto,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    onUploadLocalPhoto({
      id: `device_${Date.now()}`,
      url: objectUrl,
      title: file.name.replace(/\.[^/.]+$/, '') || 'My Photo',
      subtitle: 'Opened from device',
      category: 'device',
    });
    e.target.value = '';
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${personaName} photo gallery`}
          data-testid="photo-gallery-modal"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.button
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            type="button"
            aria-label="Close gallery backdrop"
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 32, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative z-10 w-full sm:max-w-xl max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1e1e21] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 overflow-hidden"
          >
            {/* Mobile grab handle */}
            <div className="sm:hidden w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3" />

            {/* Header */}
            <div className="px-5 py-4 flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800">
              <div className="min-w-0">
                <h2 className="text-lg font-display font-semibold truncate">
                  {personaName}&apos;s Photos
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Tap any photo to inspect, zoom in &amp; zoom out
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close photo gallery"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Photo Grid */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {photos.map((photo, idx) => (
                  <motion.button
                    key={photo.id}
                    type="button"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => onSelectPhoto(idx)}
                    data-testid={`gallery-photo-${idx}`}
                    className="group relative aspect-[3/4] rounded-2xl overflow-hidden bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-left cursor-pointer"
                  >
                    <img
                      src={photo.url}
                      alt={photo.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent text-white">
                      <div className="text-xs font-semibold truncate">{photo.title}</div>
                      <div className="text-[10.5px] text-zinc-200/90 truncate">{photo.subtitle}</div>
                    </div>
                    <span className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/50 backdrop-blur-xs text-white flex items-center justify-center opacity-85 group-hover:opacity-100 transition-opacity">
                      <ZoomIn className="w-3.5 h-3.5" />
                    </span>
                  </motion.button>
                ))}
              </div>

              {/* Open Any Local Photo to Zoom */}
              <div className="pt-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[48px] px-4 py-3 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 hover:border-rose-500/70 dark:hover:border-rose-400/60 bg-zinc-50 dark:bg-[#161618] flex items-center justify-center gap-2 text-sm font-medium text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4 text-rose-500" />
                  <span>Open a Photo from Device to Zoom</span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

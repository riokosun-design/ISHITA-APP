/**
 * Helpers for managing persistent OPFS (Origin Private File System) storage
 * used by @wllama/wllama to store downloaded GGUF weights inside the app.
 */

export interface OpfsStorageEstimate {
  supported: boolean;
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
  freeBytes: number | null;
}

export interface OpfsModelFileEntry {
  key: string;
  sizeBytes: number;
}

export interface OpfsSpaceCheckResult {
  ok: boolean;
  requiredBytes: number;
  freeBytes: number | null;
  message: string | null;
}

export interface DownloadTelemetry {
  percent: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  phase: 'downloading' | 'installing';
}

export const OPFS_CACHE_DIR_NAME = 'cache';
const SAFETY_BUFFER_MIN_BYTES = 64 * 1024 * 1024; // 64 MB minimum headroom
const SAFETY_BUFFER_RATIO = 0.1; // +10% headroom for WASM / OPFS metadata

export function isOpfsSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage !== 'undefined' &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

/**
 * Requests eviction-proof persistent storage so mobile browsers / Android WebView
 * keep downloaded GGUF weights safe across restarts and low-storage sweeps.
 */
export async function requestPersistentOpfsStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage) return false;
  try {
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) return true;
    }
    if (typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
    return false;
  } catch {
    return false;
  }
}

export async function getOpfsStorageEstimate(): Promise<OpfsStorageEstimate> {
  const supported = isOpfsSupported();
  if (!supported || typeof navigator === 'undefined' || !navigator.storage) {
    return {
      supported,
      persisted: false,
      usageBytes: 0,
      quotaBytes: 0,
      freeBytes: null,
    };
  }

  let persisted = false;
  try {
    if (typeof navigator.storage.persisted === 'function') {
      persisted = await navigator.storage.persisted();
    }
  } catch {
    persisted = false;
  }

  let usageBytes = 0;
  let quotaBytes = 0;
  let freeBytes: number | null = null;
  try {
    if (typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate();
      usageBytes = Math.max(0, Number(est.usage || 0));
      quotaBytes = Math.max(0, Number(est.quota || 0));
      if (quotaBytes > 0) {
        freeBytes = Math.max(0, quotaBytes - usageBytes);
      }
    }
  } catch {
    // estimate unavailable on this WebView; keep defaults safely
  }

  return {
    supported,
    persisted,
    usageBytes,
    quotaBytes,
    freeBytes,
  };
}

/**
 * Pure pre-flight space check before starting a large GGUF download into OPFS.
 */
export function checkOpfsSpaceForModel(
  modelSizeMb: number,
  estimate: Pick<OpfsStorageEstimate, 'supported' | 'freeBytes'>,
): OpfsSpaceCheckResult {
  const modelBytes = Math.max(1, Math.round(modelSizeMb * 1024 * 1024));
  const buffer = Math.max(SAFETY_BUFFER_MIN_BYTES, Math.round(modelBytes * SAFETY_BUFFER_RATIO));
  const requiredBytes = modelBytes + buffer;

  if (!estimate.supported) {
    return {
      ok: false,
      requiredBytes,
      freeBytes: estimate.freeBytes,
      message: 'This phone WebView does not support OPFS offline storage.',
    };
  }

  if (estimate.freeBytes !== null && estimate.freeBytes < requiredBytes) {
    return {
      ok: false,
      requiredBytes,
      freeBytes: estimate.freeBytes,
      message: `Not enough OPFS storage (${formatOpfsBytes(estimate.freeBytes)} free, need ${formatOpfsBytes(requiredBytes)}). Free some space or pick a smaller model.`,
    };
  }

  return {
    ok: true,
    requiredBytes,
    freeBytes: estimate.freeBytes,
    message: null,
  };
}

/**
 * Inspects OPFS `cache/` directory directly to list persisted GGUF weight files.
 */
export async function listOpfsModelFiles(): Promise<OpfsModelFileEntry[]> {
  if (!isOpfsSupported()) return [];
  try {
    const root = await navigator.storage.getDirectory();
    const cacheDir = await root.getDirectoryHandle(OPFS_CACHE_DIR_NAME, { create: false });
    const entries: OpfsModelFileEntry[] = [];
    const iterable = cacheDir as FileSystemDirectoryHandle & {
      entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>;
    };
    if (typeof iterable.entries !== 'function') return [];

    for await (const [name, handle] of iterable.entries()) {
      if (handle.kind !== 'file') continue;
      if (!name.toLowerCase().endsWith('.gguf')) continue;
      try {
        const file = await (handle as FileSystemFileHandle).getFile();
        entries.push({ key: name, sizeBytes: file.size });
      } catch {
        // skip unreadable entry
      }
    }
    return entries;
  } catch {
    // directory may not exist yet before first download
    return [];
  }
}

export function formatOpfsBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1000) return `${(mb / 1024).toFixed(2)} GB`;
  if (mb >= 1) return `${Math.round(mb)} MB`;
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb} KB`;
}

export function computeDownloadTelemetry(params: {
  loaded: number;
  total: number;
  elapsedMs: number;
}): DownloadTelemetry {
  const safeTotal = Math.max(1, Number.isFinite(params.total) ? params.total : 1);
  const safeLoaded = Math.max(0, Math.min(safeTotal, Number.isFinite(params.loaded) ? params.loaded : 0));
  const percent = Math.max(0, Math.min(100, Math.round((safeLoaded / safeTotal) * 100)));
  const elapsedSec = Math.max(0.25, params.elapsedMs / 1000);
  const speedBytesPerSec = safeLoaded > 0 ? safeLoaded / elapsedSec : 0;
  const remaining = Math.max(0, safeTotal - safeLoaded);
  const etaSeconds =
    speedBytesPerSec > 10_000 && remaining > 0
      ? Math.ceil(remaining / speedBytesPerSec)
      : null;

  return {
    percent,
    speedBytesPerSec,
    etaSeconds,
    phase: percent >= 100 ? 'installing' : 'downloading',
  };
}

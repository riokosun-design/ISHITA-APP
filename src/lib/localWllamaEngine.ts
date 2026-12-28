import { Wllama, type WllamaChatMessage } from '@wllama/wllama';
import type { Model } from '@wllama/wllama/esm/model-manager.js';
import type { GgufModelSpec } from '../engine/offlineLocalAi';
import {
  checkOpfsSpaceForModel,
  computeDownloadTelemetry,
  getOpfsStorageEstimate,
  isOpfsSupported,
  listOpfsModelFiles,
  requestPersistentOpfsStorage,
} from './opfsStorage';

const WASM_CDN_URL = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0/esm/wasm/wllama.wasm';
const STORAGE_ACTIVE_MODEL_KEY = 'ishita_offline_active_model_v1';
const STORAGE_OFFLINE_ENABLED_KEY = 'ishita_offline_mode_enabled_v1';
const STORAGE_CACHED_META_KEY = 'ishita_offline_cached_meta_v1';

export interface OfflineDownloadProgress {
  modelId: string;
  loaded: number;
  total: number;
  percent: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  phase: 'downloading' | 'installing' | 'ready';
}

export interface OfflineEngineSnapshot {
  supported: boolean;
  opfsSupported: boolean;
  opfsPersisted: boolean;
  opfsUsageBytes: number;
  opfsQuotaBytes: number;
  opfsFreeBytes: number | null;
  modelSizesBytes: Record<string, number>;
  cachedUrls: string[];
  activeModelId: string | null;
  loadedModelId: string | null;
  offlineModeEnabled: boolean;
  downloading: OfflineDownloadProgress | null;
  loadingModelId: string | null;
  lastError: string | null;
}

type SnapshotListener = (snapshot: OfflineEngineSnapshot) => void;

const listeners = new Set<SnapshotListener>();
let wllamaInstance: Wllama | null = null;
let cachedModelsMap = new Map<string, Model>();
let activeAbortController: AbortController | null = null;

function readStorageString(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStorageString(key: string, value: string | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // ignore storage quota or privacy-mode errors
  }
}

function readCachedUrlsFallback(): string[] {
  try {
    const raw = readStorageString(STORAGE_CACHED_META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : [];
  } catch {
    return [];
  }
}

function isWasmSupported(): boolean {
  return typeof window !== 'undefined' && typeof WebAssembly === 'object';
}

let state: OfflineEngineSnapshot = {
  supported: isWasmSupported(),
  opfsSupported: isOpfsSupported(),
  opfsPersisted: false,
  opfsUsageBytes: 0,
  opfsQuotaBytes: 0,
  opfsFreeBytes: null,
  modelSizesBytes: {},
  cachedUrls: readCachedUrlsFallback(),
  activeModelId: readStorageString(STORAGE_ACTIVE_MODEL_KEY),
  loadedModelId: null,
  offlineModeEnabled: readStorageString(STORAGE_OFFLINE_ENABLED_KEY) === '1',
  downloading: null,
  loadingModelId: null,
  lastError: null,
};

function emit(): void {
  const snapshot: OfflineEngineSnapshot = {
    ...state,
    modelSizesBytes: { ...state.modelSizesBytes },
    cachedUrls: [...state.cachedUrls],
    downloading: state.downloading ? { ...state.downloading } : null,
  };
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function getWllama(): Wllama {
  if (!wllamaInstance) {
    wllamaInstance = new Wllama(
      { default: WASM_CDN_URL },
      {
        allowOffline: true,
        parallelDownloads: 2,
        suppressNativeLog: true,
      },
    );
    // Warm up default compat build URL safely if needed on older WebViews
    try {
      wllamaInstance.setCompat('default');
    } catch {
      // ignore if compat not needed
    }
  }
  return wllamaInstance;
}

export function getOfflineEngineSnapshot(): OfflineEngineSnapshot {
  return {
    ...state,
    modelSizesBytes: { ...state.modelSizesBytes },
    cachedUrls: [...state.cachedUrls],
    downloading: state.downloading ? { ...state.downloading } : null,
  };
}

export function subscribeOfflineEngine(listener: SnapshotListener): () => void {
  listeners.add(listener);
  listener(getOfflineEngineSnapshot());
  return () => {
    listeners.delete(listener);
  };
}

export async function refreshCachedOfflineModels(): Promise<string[]> {
  if (!isWasmSupported()) return [];
  try {
    const engine = getWllama();
    const [estimate, allModels, diskFiles] = await Promise.all([
      getOpfsStorageEstimate(),
      engine.modelManager.getModels({ includeInvalid: true }),
      listOpfsModelFiles(),
    ]);

    const validModels: Model[] = [];
    for (const m of allModels) {
      if (m.validate() === 'valid') {
        validModels.push(m);
      } else {
        // Clean up interrupted partial files left in OPFS so storage stays tidy
        await m.remove().catch(() => {});
      }
    }

    cachedModelsMap = new Map(validModels.map((m) => [m.url, m]));
    const urls = validModels.map((m) => m.url);
    const modelSizesBytes: Record<string, number> = {};
    for (const m of validModels) {
      if (m.size > 0) modelSizesBytes[m.url] = m.size;
    }

    const opfsModelsTotal = diskFiles.reduce((sum, f) => sum + f.sizeBytes, 0);
    const effectiveUsage = Math.max(estimate.usageBytes, opfsModelsTotal);

    state = {
      ...state,
      opfsSupported: estimate.supported,
      opfsPersisted: estimate.persisted,
      opfsUsageBytes: effectiveUsage,
      opfsQuotaBytes: estimate.quotaBytes,
      opfsFreeBytes: estimate.freeBytes,
      modelSizesBytes,
      cachedUrls: urls,
    };
    writeStorageString(STORAGE_CACHED_META_KEY, JSON.stringify(urls));
    emit();
    return urls;
  } catch {
    return state.cachedUrls;
  }
}

/**
 * Warms the WASM runtime file in the browser cache when online so it works in airplane mode.
 */
async function warmWasmRuntimeCache(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cache = await window.caches.open('ishita-offline-ai-v1');
    const existing = await cache.match(WASM_CDN_URL);
    if (!existing) {
      const resp = await fetch(WASM_CDN_URL, { mode: 'cors' });
      if (resp.ok) {
        await cache.put(WASM_CDN_URL, resp);
      }
    }
  } catch {
    // non-fatal; browser HTTP cache still helps
  }
}

export function cancelOfflineModelDownload(): void {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  state = { ...state, downloading: null, lastError: null };
  emit();
}

export async function downloadOfflineModelInApp(model: GgufModelSpec): Promise<boolean> {
  if (!isWasmSupported()) {
    state = { ...state, lastError: 'Your phone WebView does not support on-device AI.' };
    emit();
    return false;
  }

  // Ask Android/browser for eviction-proof persistent OPFS storage before writing large GGUF weights
  const [persisted, estimate] = await Promise.all([
    requestPersistentOpfsStorage(),
    getOpfsStorageEstimate(),
  ]);
  const spaceCheck = checkOpfsSpaceForModel(model.sizeMb, {
    supported: estimate.supported,
    freeBytes: estimate.freeBytes,
  });
  state = {
    ...state,
    opfsSupported: estimate.supported,
    opfsPersisted: persisted || estimate.persisted,
    opfsUsageBytes: estimate.usageBytes,
    opfsQuotaBytes: estimate.quotaBytes,
    opfsFreeBytes: estimate.freeBytes,
  };
  if (!spaceCheck.ok) {
    state = { ...state, lastError: spaceCheck.message };
    emit();
    return false;
  }

  // If valid GGUF weights already live in OPFS, skip re-downloading completely
  await refreshCachedOfflineModels();
  if (cachedModelsMap.has(model.downloadUrl)) {
    writeStorageString(STORAGE_ACTIVE_MODEL_KEY, model.id);
    state = { ...state, activeModelId: model.id, downloading: null, lastError: null };
    emit();
    return true;
  }

  // Cancel any previous running download cleanly
  if (activeAbortController) {
    activeAbortController.abort();
  }
  const controller = new AbortController();
  activeAbortController = controller;

  const estimatedTotal = Math.max(1, model.sizeMb * 1024 * 1024);
  state = {
    ...state,
    lastError: null,
    downloading: {
      modelId: model.id,
      loaded: 0,
      total: estimatedTotal,
      percent: 0,
      speedBytesPerSec: 0,
      etaSeconds: null,
      phase: 'downloading',
    },
  };
  emit();

  // Pre-warm the small WASM runtime in parallel so future offline runs never need internet
  void warmWasmRuntimeCache();

  const startedAt = Date.now();
  let lastEmitAt = 0;
  let lastEmitPct = -1;

  const handleProgress = ({ loaded, total }: { loaded: number; total: number }) => {
    const safeTotal = total > 0 ? total : estimatedTotal;
    const now = Date.now();
    const stats = computeDownloadTelemetry({
      loaded,
      total: safeTotal,
      elapsedMs: now - startedAt,
    });
    // Throttle emissions cleanly (~10 Hz or on % change) for smooth 60 FPS Android animations
    if (stats.percent < 100 && stats.percent === lastEmitPct && now - lastEmitAt < 120) {
      return;
    }
    lastEmitAt = now;
    lastEmitPct = stats.percent;

    state = {
      ...state,
      downloading: {
        modelId: model.id,
        loaded,
        total: safeTotal,
        percent: stats.percent,
        speedBytesPerSec: stats.speedBytesPerSec,
        etaSeconds: stats.etaSeconds,
        phase: stats.phase,
      },
    };
    emit();
  };

  try {
    const engine = getWllama();
    let cached: Model;
    try {
      cached = await engine.modelManager.downloadModel(model.downloadUrl, {
        signal: controller.signal,
        connections: 2,
        retries: 3,
        progressCallback: handleProgress,
      });
    } catch (firstErr) {
      const fName = firstErr instanceof Error ? firstErr.name : '';
      const fMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      if (controller.signal.aborted || /abort/i.test(fName) || /abort/i.test(fMsg)) {
        throw firstErr;
      }
      // Fallback to a single clean HTTP stream into OPFS for mobile proxies / older Android WebViews
      cached = await engine.modelManager.downloadModel(model.downloadUrl, {
        signal: controller.signal,
        connections: 1,
        retries: 4,
        progressCallback: handleProgress,
      });
    }

    if (controller.signal.aborted) return false;

    cachedModelsMap.set(cached.url, cached);
    const urls = Array.from(cachedModelsMap.keys());
    const savedSize = cached.size > 0 ? cached.size : estimatedTotal;
    writeStorageString(STORAGE_CACHED_META_KEY, JSON.stringify(urls));
    writeStorageString(STORAGE_ACTIVE_MODEL_KEY, model.id);

    const afterEst = await getOpfsStorageEstimate();
    // Show "Fitting AI inside Ishita..." at 100% until loadOfflineModelIntoMemory completes
    state = {
      ...state,
      opfsPersisted: afterEst.persisted || state.opfsPersisted,
      opfsUsageBytes: afterEst.usageBytes || state.opfsUsageBytes,
      opfsQuotaBytes: afterEst.quotaBytes || state.opfsQuotaBytes,
      opfsFreeBytes: afterEst.freeBytes ?? state.opfsFreeBytes,
      modelSizesBytes: { ...state.modelSizesBytes, [cached.url]: savedSize },
      cachedUrls: urls,
      activeModelId: model.id,
      downloading: {
        modelId: model.id,
        loaded: savedSize,
        total: savedSize,
        percent: 100,
        speedBytesPerSec: 0,
        etaSeconds: 0,
        phase: 'installing',
      },
      lastError: null,
    };
    emit();
    return true;
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const message = err instanceof Error ? err.message : String(err);
    if (controller.signal.aborted || /abort/i.test(name) || /abort/i.test(message)) {
      state = { ...state, downloading: null, lastError: null };
      emit();
      return false;
    }
    state = {
      ...state,
      downloading: null,
      lastError: message.includes('Failed to fetch')
        ? 'Network interrupted. Please check Wi-Fi and tap Download again.'
        : /quota|space|storage/i.test(message)
          ? 'Not enough free phone storage for this model. Try a smaller size (2 GB).'
          : 'Could not save this model inside the app. Check free storage & internet and retry.',
    };
    emit();
    return false;
  } finally {
    if (activeAbortController === controller) {
      activeAbortController = null;
    }
  }
}

export async function loadOfflineModelIntoMemory(model: GgufModelSpec): Promise<boolean> {
  if (!isWasmSupported()) {
    state = { ...state, lastError: 'On-device AI is not supported on this device.' };
    emit();
    return false;
  }

  if (state.loadedModelId === model.id && wllamaInstance?.isModelLoaded()) {
    writeStorageString(STORAGE_ACTIVE_MODEL_KEY, model.id);
    writeStorageString(STORAGE_OFFLINE_ENABLED_KEY, '1');
    state = { ...state, activeModelId: model.id, offlineModeEnabled: true, lastError: null };
    emit();
    return true;
  }

  state = { ...state, loadingModelId: model.id, lastError: null };
  emit();

  try {
    const engine = getWllama();
    if (engine.isModelLoaded()) {
      await engine.exit();
    }

    let cachedModel = cachedModelsMap.get(model.downloadUrl);
    if (!cachedModel) {
      const models = await engine.modelManager.getModels();
      cachedModelsMap = new Map(models.map((m) => [m.url, m]));
      cachedModel = cachedModelsMap.get(model.downloadUrl);
    }

    const loadParams = {
      n_ctx: 1024,
      n_threads: 1,
      n_batch: 128,
    };

    if (cachedModel) {
      await engine.loadModel(cachedModel, loadParams);
    } else {
      // Fallback: load from URL with caching enabled
      await engine.loadModelFromUrl(model.downloadUrl, {
        ...loadParams,
        useCache: true,
      });
      await refreshCachedOfflineModels();
    }

    writeStorageString(STORAGE_ACTIVE_MODEL_KEY, model.id);
    writeStorageString(STORAGE_OFFLINE_ENABLED_KEY, '1');

    state = {
      ...state,
      activeModelId: model.id,
      loadedModelId: model.id,
      offlineModeEnabled: true,
      loadingModelId: null,
      downloading: null,
      lastError: null,
    };
    emit();
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    state = {
      ...state,
      loadingModelId: null,
      downloading: null,
      lastError: /oom|memory|allocation/i.test(message)
        ? 'Not enough free RAM for this model. Try a smaller size (2 GB).'
        : 'Could not start offline AI right now. Make sure it finished downloading once online.',
    };
    emit();
    return false;
  }
}

export function setOfflineModeEnabled(enabled: boolean): void {
  writeStorageString(STORAGE_OFFLINE_ENABLED_KEY, enabled ? '1' : '0');
  state = { ...state, offlineModeEnabled: enabled };
  emit();
}

export async function unloadOfflineModel(): Promise<void> {
  if (wllamaInstance?.isModelLoaded()) {
    try {
      await wllamaInstance.exit();
    } catch {
      // ignore exit error
    }
  }
  state = { ...state, loadedModelId: null };
  emit();
}

export async function deleteOfflineModelFromApp(model: GgufModelSpec): Promise<void> {
  if (state.loadedModelId === model.id) {
    await unloadOfflineModel();
  }
  try {
    const engine = getWllama();
    const models = await engine.modelManager.getModels({ includeInvalid: true });
    const target = models.find((m) => m.url === model.downloadUrl);
    if (target) {
      await target.remove();
    }
    const clearActive = state.activeModelId === model.id;
    if (clearActive) {
      writeStorageString(STORAGE_ACTIVE_MODEL_KEY, null);
      writeStorageString(STORAGE_OFFLINE_ENABLED_KEY, '0');
      state = { ...state, activeModelId: null, offlineModeEnabled: false, lastError: null };
    }
    await refreshCachedOfflineModels();
  } catch {
    state = { ...state, lastError: 'Could not delete cached model right now.' };
    emit();
  }
}

export function isOfflineModelReadyForChat(): boolean {
  return Boolean(state.activeModelId && state.cachedUrls.length > 0 && state.offlineModeEnabled);
}

function buildCompactOfflineSystemPrompt(
  personaName: string,
  userName: string,
  language: string,
): string {
  const norm = language.toLowerCase();
  const langGuide =
    norm === 'bengali' || norm === 'bn'
      ? 'Reply warmly in natural Banglish (Bengali written cleanly in English letters) with proper spelling and no Hindi words.'
      : norm === 'hindi' || norm === 'hi' || norm === 'hinglish'
        ? 'Reply warmly in natural Hinglish (Hindi written cleanly in English letters) with proper spelling.'
        : 'Reply warmly in casual, sweet, grammatically correct English.';

  return [
    `You are ${personaName}, a witty, playful, warmly affectionate young Indian woman chatting on WhatsApp-style text with ${userName}.`,
    langGuide,
    'React with real emotion, light teasing, or cheeky humor first — never sound dry, robotic, or generic (skip "nice", "accha batao aur kya chal raha hai").',
    'Keep every reply short (1 to 2 punchy sentences), expressive, and spelled cleanly. Never mention AI models, prompts, or offline mode.',
  ].join(' ');
}

function splitIntoShortBubbles(text: string): string[] {
  const cleaned = text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^["'\s]+|["'\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return ['Hmm, tell me more!'];
  if (cleaned.length <= 120) return [cleaned];

  const sentences = cleaned
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 1) return [cleaned];
  if (sentences.length === 2) return sentences;
  return [sentences.slice(0, 2).join(' '), sentences.slice(2).join(' ')];
}

export async function generateOfflineChatReply(params: {
  model: GgufModelSpec;
  personaName: string;
  userName: string;
  language: string;
  history: Array<{ sender: 'user' | 'ai'; text: string }>;
  latestUserMessages: string[];
}): Promise<string[] | null> {
  const ready = await loadOfflineModelIntoMemory(params.model);
  if (!ready || !wllamaInstance?.isModelLoaded()) {
    return null;
  }

  const chatMessages: WllamaChatMessage[] = [
    {
      role: 'system',
      content: buildCompactOfflineSystemPrompt(
        params.personaName,
        params.userName,
        params.language,
      ),
    },
  ];

  const recent = params.history.slice(-6);
  for (const h of recent) {
    const text = h.text.trim();
    if (!text) continue;
    chatMessages.push({
      role: h.sender === 'ai' ? 'assistant' : 'user',
      content: text.slice(0, 220),
    });
  }

  chatMessages.push({
    role: 'user',
    content: params.latestUserMessages.join(' ').trim().slice(0, 320),
  });

  try {
    const response = await wllamaInstance.createChatCompletion({
      messages: chatMessages,
      temperature: 0.65,
      top_k: 40,
      max_tokens: 120,
      stream: false,
    });
    const rawText = response?.choices?.[0]?.message?.content;
    if (typeof rawText !== 'string' || !rawText.trim()) {
      return null;
    }
    return splitIntoShortBubbles(rawText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    state = {
      ...state,
      lastError: msg || 'Offline reply interrupted.',
    };
    emit();
    return null;
  }
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import {
  REMOTE_CONFIG_DEFAULT,
  type FinOpsPlanSku,
  type RegionCode,
  type VirtualGiftSku,
  type VoicePackSku,
} from '../engine/finopsConfig.ts';
import type { ServerFinOpsStore } from './finopsStore.ts';

export type PayZapiProductType = 'subscription' | 'voice_pack' | 'gift' | 'coins' | 'paid_photo';
export type PayZapiUpiProvider = 'fampay' | 'paytm' | 'bharatpe';
export type PayZapiOrderStatus = 'pending' | 'completed' | 'expired' | 'failed';

export interface PayZapiOrderRecord {
  clientOrderId: string;
  payzapiOrderId: string;
  userId: string;
  productType: PayZapiProductType;
  sku: string;
  itemName: string;
  baseAmountInr: number;
  payableAmountInr: number;
  regionCode: RegionCode;
  paymentProvider: PayZapiUpiProvider;
  status: PayZapiOrderStatus;
  qrDataUrl: string | null;
  upiLink: string | null;
  checkoutUrl: string | null;
  utr: string | null;
  grantedCoins: number;
  grantedDescription: string | null;
  unlockedPhotoUrl?: string | null;
  createdAt: number;
  expiresAt: number;
  completedAt: number | null;
}

interface PersistedPayZapiState {
  ordersByClientId: Record<string, PayZapiOrderRecord>;
  clientIdByPayzapiId: Record<string, string>;
  seenUtrs: Record<string, string>; // utr -> clientOrderId
}

export const PAYZAPI_BASE_URL = 'https://payzapi.in/api/v1';
const ALLOWED_UPI_PROVIDERS = new Set<PayZapiUpiProvider>(['fampay', 'paytm', 'bharatpe']);

export interface PayZapiEnvConfig {
  apiKey: string;
  webhookSecret: string;
  paymentProvider: PayZapiUpiProvider;
  configured: boolean;
  webhookConfigured: boolean;
}

function sanitizeEnvSecret(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/^(['"])([\s\S]*)\1$/, '$2')
    .trim()
    .replace(/\s+/g, '');
}

function looksLikeUrl(val: string): boolean {
  return /^https?:\/\//i.test(val);
}

function looksLikePayZapiApiKey(val: string): boolean {
  return /^fam_(live|test)_/i.test(val);
}

export function getPayZapiEnvConfig(env: NodeJS.ProcessEnv = process.env): PayZapiEnvConfig {
  let apiKey = sanitizeEnvSecret(env.PAYZAPI_API_KEY || env.PAYZAPI_KEY);
  let webhookSecret = sanitizeEnvSecret(
    env.PAYZAPI_WEBHOOK_SECRET || env.PAYZAPI_API_SECRET || env.PAYZAPI_SECRET,
  );

  // Recover gracefully if user pasted the PayZapi Base URL into PAYZAPI_API_KEY
  // and put their actual fam_live_/fam_test_ API key into PAYZAPI_WEBHOOK_SECRET.
  if (looksLikeUrl(apiKey) && webhookSecret && !looksLikeUrl(webhookSecret)) {
    if (looksLikePayZapiApiKey(webhookSecret) || webhookSecret.length >= 12) {
      apiKey = webhookSecret;
      webhookSecret = '';
    }
  } else if (!apiKey && looksLikePayZapiApiKey(webhookSecret)) {
    apiKey = webhookSecret;
    webhookSecret = '';
  }

  const rawProvider = (env.PAYZAPI_PAYMENT_PROVIDER || 'fampay').trim().toLowerCase();
  const paymentProvider: PayZapiUpiProvider = ALLOWED_UPI_PROVIDERS.has(
    rawProvider as PayZapiUpiProvider,
  )
    ? (rawProvider as PayZapiUpiProvider)
    : 'fampay';

  const apiKeyIsValidFormat = apiKey.length >= 6 && !looksLikeUrl(apiKey);

  return {
    apiKey: apiKeyIsValidFormat ? apiKey : '',
    webhookSecret,
    paymentProvider,
    configured: apiKeyIsValidFormat,
    webhookConfigured: webhookSecret.length >= 6 && !looksLikeUrl(webhookSecret),
  };
}

/**
 * Validates that dynamic URLs returned by PayZapi only use safe schemes (blocks javascript:, etc.).
 */
export function sanitizePayZapiQrDataUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('payzapi.in')) {
      return parsed.toString();
    }
  } catch {
    // ignore malformed url
  }
  return null;
}

export function sanitizePayZapiUpiLink(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^upi:\/\/pay\?[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function sanitizePayZapiCheckoutUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/pay/')) {
    return `https://payzapi.in${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('payzapi.in')) {
      return parsed.toString();
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Authoritative server-side SKU & INR price lookup.
 * Client-supplied amounts are NEVER trusted.
 */
export function resolveAuthoritativePayZapiProduct(params: {
  productType: PayZapiProductType;
  sku: string;
  isFoundingUser: boolean;
}): {
  ok: boolean;
  error?: string;
  sku?: string;
  itemName?: string;
  amountInr?: number;
  coinsGranted?: number;
} {
  const cfg = REMOTE_CONFIG_DEFAULT;
  const sku = (params.sku || '').trim();

  if (params.productType === 'subscription') {
    const p1 = cfg.phase1Founding100.plans as Record<
      string,
      { sku: string; name?: string; label?: string; priceInr: number }
    >;
    const p2 = cfg.phase2ScaleMode.plans as Record<
      string,
      { sku: string; name?: string; label?: string; priceInr: number }
    >;
    const offline = cfg.offlineLocalAiPlans as Record<
      string,
      { sku: string; name?: string; label?: string; priceInr: number }
    >;
    if (p1[sku]) {
      if (!params.isFoundingUser) {
        return { ok: false, error: 'Founding 100 plans are available to the first 100 members only.' };
      }
      return {
        ok: true,
        sku: p1[sku].sku,
        itemName: p1[sku].name || p1[sku].label || sku,
        amountInr: p1[sku].priceInr,
      };
    }
    if (p2[sku]) {
      return {
        ok: true,
        sku: p2[sku].sku,
        itemName: p2[sku].name || p2[sku].label || sku,
        amountInr: p2[sku].priceInr,
      };
    }
    if (offline[sku]) {
      return {
        ok: true,
        sku: offline[sku].sku,
        itemName: offline[sku].name || offline[sku].label || sku,
        amountInr: offline[sku].priceInr,
      };
    }
    return { ok: false, error: `Unknown subscription plan: ${sku}` };
  }

  if (params.productType === 'voice_pack') {
    const packs = cfg.voiceAddOnPacks as Record<
      VoicePackSku,
      { sku: string; label?: string; priceInr: number; seconds: number }
    >;
    const pack = packs[sku as VoicePackSku];
    if (!pack) return { ok: false, error: `Unknown voice pack: ${sku}` };
    return {
      ok: true,
      sku: pack.sku,
      itemName: pack.label || `${Math.round(pack.seconds / 60)} Min Live Voice Pack`,
      amountInr: pack.priceInr,
    };
  }

  if (params.productType === 'gift') {
    const gift = cfg.virtualGifts.find((g) => g.id === sku);
    if (!gift) return { ok: false, error: `Unknown virtual gift: ${sku}` };
    return {
      ok: true,
      sku: gift.id as VirtualGiftSku,
      itemName: gift.name,
      amountInr: gift.priceInr,
    };
  }

  if (params.productType === 'coins') {
    if (sku === 'coins_250') {
      return {
        ok: true,
        sku: 'coins_250',
        itemName: '250 Gift Coins',
        amountInr: 249,
        coinsGranted: 250,
      };
    }
    return { ok: false, error: `Unknown coin pack: ${sku}` };
  }

  return { ok: false, error: 'Unsupported product type.' };
}

/**
 * Cryptographically verifies PayZapi webhook signature using HMAC-SHA256 over raw body.
 * Supports X-PayZapi-Signature and X-FamPay-Signature headers (with or without `sha256=` prefix).
 */
export function verifyPayZapiWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string | undefined;
  webhookSecret: string;
}): boolean {
  const secret = (params.webhookSecret || '').trim();
  const providedRaw = (params.signatureHeader || '').trim();
  if (!secret || !providedRaw) return false;

  const provided = providedRaw.replace(/^sha256=/i, '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(provided)) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(params.rawBody, 'utf8')
    .digest('hex')
    .toLowerCase();

  const a = Buffer.from(provided, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Normalizes PayZapi order statuses across create / check / webhook payloads.
 */
export function normalizePayZapiStatus(raw: unknown): PayZapiOrderStatus {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (['completed', 'complete', 'paid', 'success', 'succeeded', 'settled', 'verified'].includes(s)) {
    return 'completed';
  }
  if (['expired', 'timeout', 'timed_out'].includes(s)) {
    return 'expired';
  }
  if (['failed', 'cancelled', 'canceled', 'rejected', 'error'].includes(s)) {
    return 'failed';
  }
  return 'pending';
}

function pickFirstString(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
  }
  return null;
}

function pickFirstNumber(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
    if (typeof val === 'string') {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

export function extractPayZapiCreatePayload(raw: unknown): {
  payzapiOrderId: string | null;
  qrDataUrl: string | null;
  upiLink: string | null;
  checkoutUrl: string | null;
  payableAmountInr: number | null;
  expiresAtMs: number | null;
} {
  const root = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const data = (root.data && typeof root.data === 'object' ? root.data : root) as Record<
    string,
    unknown
  >;

  const payzapiOrderId =
    pickFirstString(data, ['order_id', 'orderId', 'id']) ||
    pickFirstString(root, ['order_id', 'orderId', 'id']);

  const rawQr =
    pickFirstString(data, ['qr_data_url', 'qr_code', 'qrCode', 'qr_image', 'qr', 'qrUrl']) ||
    pickFirstString(root, ['qr_data_url', 'qr_code', 'qrCode', 'qr_image', 'qr']);

  const rawUpi =
    pickFirstString(data, ['upi_link', 'upiLink', 'upi_url', 'upiUrl', 'intent_url', 'upi_intent']) ||
    pickFirstString(root, ['upi_link', 'upiLink', 'upi_url', 'intent_url']);

  const rawCheckout =
    pickFirstString(data, ['checkout_url', 'checkoutUrl', 'payment_url', 'paymentUrl', 'pay_url', 'url']) ||
    pickFirstString(root, ['checkout_url', 'checkoutUrl', 'payment_url', 'pay_url']);

  const payableAmountInr =
    pickFirstNumber(data, ['payable_amount', 'amount', 'final_amount', 'exact_amount']) ||
    pickFirstNumber(root, ['payable_amount', 'amount', 'final_amount']);

  const rawExpiresAt = pickFirstString(data, ['expires_at', 'expiresAt']);
  const parsedExpiry = rawExpiresAt ? Date.parse(rawExpiresAt) : Number.NaN;

  return {
    payzapiOrderId,
    qrDataUrl: sanitizePayZapiQrDataUrl(rawQr),
    upiLink: sanitizePayZapiUpiLink(rawUpi),
    checkoutUrl: sanitizePayZapiCheckoutUrl(
      rawCheckout || (payzapiOrderId ? `/pay/${encodeURIComponent(payzapiOrderId)}` : null),
    ),
    payableAmountInr,
    expiresAtMs: Number.isFinite(parsedExpiry) ? parsedExpiry : null,
  };
}

export class PayZapiOrderManager {
  private filePath: string | null;
  private state: PersistedPayZapiState;

  constructor(persistPath?: string | null) {
    this.filePath =
      persistPath === undefined
        ? path.resolve(process.cwd(), '.data', 'payzapi-orders.json')
        : persistPath;
    this.state = this.load();
  }

  private load(): PersistedPayZapiState {
    const empty: PersistedPayZapiState = {
      ordersByClientId: {},
      clientIdByPayzapiId: {},
      seenUtrs: {},
    };
    if (!this.filePath) return empty;
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<PersistedPayZapiState>;
        return { ...empty, ...parsed };
      }
    } catch {
      // fall back cleanly
    }
    return empty;
  }

  private save(): void {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      // non-fatal in read-only sandboxes
    }
  }

  getOrderByAnyId(id: string): PayZapiOrderRecord | null {
    const clean = (id || '').trim();
    if (!clean) return null;
    if (this.state.ordersByClientId[clean]) {
      return this.state.ordersByClientId[clean];
    }
    const mapped = this.state.clientIdByPayzapiId[clean];
    if (mapped && this.state.ordersByClientId[mapped]) {
      return this.state.ordersByClientId[mapped];
    }
    return null;
  }

  saveNewOrder(order: PayZapiOrderRecord): void {
    this.state.ordersByClientId[order.clientOrderId] = order;
    if (order.payzapiOrderId) {
      this.state.clientIdByPayzapiId[order.payzapiOrderId] = order.clientOrderId;
    }
    this.save();
  }

  markOrderStatus(order: PayZapiOrderRecord, status: 'expired' | 'failed'): PayZapiOrderRecord {
    if (order.status === 'completed') return order;
    order.status = status;
    this.save();
    return order;
  }

  /**
   * Atomically & idempotently fulfills a verified PayZapi UPI order exactly once.
   * Blocks UTR replay across different orders.
   */
  fulfillVerifiedOrder(params: {
    orderId: string;
    utr?: string | null;
    finopsStore: ServerFinOpsStore;
    now?: number;
  }): {
    ok: boolean;
    alreadyCompleted?: boolean;
    error?: string;
    order?: PayZapiOrderRecord;
    snapshot?: ReturnType<ServerFinOpsStore['getMonetizationSnapshot']>;
  } {
    const now = params.now ?? Date.now();
    const order = this.getOrderByAnyId(params.orderId);
    if (!order) {
      return { ok: false, error: 'Order not found.' };
    }

    if (order.status === 'completed') {
      return {
        ok: true,
        alreadyCompleted: true,
        order,
        snapshot: params.finopsStore.getMonetizationSnapshot({
          userId: order.userId,
          regionCode: order.regionCode,
          now,
        }),
      };
    }

    const cleanUtr = (params.utr || '').trim().slice(0, 120) || null;
    if (cleanUtr) {
      const existingOrderForUtr = this.state.seenUtrs[cleanUtr];
      if (existingOrderForUtr && existingOrderForUtr !== order.clientOrderId) {
        return { ok: false, error: 'Duplicate UTR already used on another order.' };
      }
    }

    if (order.productType === 'coins') {
      order.status = 'completed';
      order.utr = cleanUtr;
      order.completedAt = now;
      order.grantedDescription = `Added ${order.grantedCoins} Gift Coins via PayZapi UPI`;
      if (cleanUtr) {
        this.state.seenUtrs[cleanUtr] = order.clientOrderId;
      }
      this.save();
      return {
        ok: true,
        order,
        snapshot: params.finopsStore.getMonetizationSnapshot({
          userId: order.userId,
          regionCode: order.regionCode,
          now,
        }),
      };
    }

    if (order.productType === 'paid_photo') {
      order.status = 'completed';
      order.utr = cleanUtr;
      order.completedAt = now;
      order.grantedDescription = `Unlocked "${order.itemName}" photo via PayZapi UPI`;
      if (cleanUtr) {
        this.state.seenUtrs[cleanUtr] = order.clientOrderId;
      }
      this.save();
      return {
        ok: true,
        order,
        snapshot: params.finopsStore.getMonetizationSnapshot({
          userId: order.userId,
          regionCode: order.regionCode,
          now,
        }),
      };
    }

    // Grant subscription / voice_pack / gift via authoritative FinOps Store
    const grantToken = `payzapi_${order.payzapiOrderId || order.clientOrderId}`;
    const granted = params.finopsStore.verifyAndGrantPurchase({
      userId: order.userId,
      productType: order.productType,
      sku: order.sku as FinOpsPlanSku | VoicePackSku | VirtualGiftSku,
      purchaseToken: grantToken,
      regionCode: order.regionCode,
      providerOverride: 'payzapi_upi',
      now,
    });

    if (!granted.ok) {
      return { ok: false, error: granted.error || 'Could not grant unlocked item.' };
    }

    order.status = 'completed';
    order.utr = cleanUtr;
    order.completedAt = now;
    order.grantedDescription =
      order.productType === 'subscription'
        ? `Activated ${order.itemName} via PayZapi UPI`
        : order.productType === 'voice_pack'
          ? `Added ${order.itemName} via PayZapi UPI`
          : `Sent ${order.itemName} via PayZapi UPI`;
    if (cleanUtr) {
      this.state.seenUtrs[cleanUtr] = order.clientOrderId;
    }
    this.save();

    return {
      ok: true,
      order,
      snapshot: granted.snapshot,
    };
  }

  /**
   * Calls live PayZapi API (`POST https://payzapi.in/api/v1/create`) to generate a real UPI QR & order.
   */
  async createLiveUpiOrder(params: {
    userId: string;
    productType: PayZapiProductType;
    sku: string;
    regionCode: RegionCode;
    customerName?: string;
    customerEmail?: string;
    redirectUrl?: string;
    finopsStore: ServerFinOpsStore;
    paidPhotoOverride?: {
      id: string;
      title: string;
      priceInr: number;
    };
    fetchImpl?: typeof fetch;
    env?: NodeJS.ProcessEnv;
  }): Promise<{
    ok: boolean;
    code?: string;
    error?: string;
    order?: PayZapiOrderRecord;
  }> {
    const cfg = getPayZapiEnvConfig(params.env);
    if (!cfg.configured) {
      return {
        ok: false,
        code: 'PAYZAPI_NOT_CONFIGURED',
        error:
          'PayZapi UPI is awaiting API key setup. Please add PAYZAPI_API_KEY and PAYZAPI_WEBHOOK_SECRET in Secrets.',
      };
    }

    const user = params.finopsStore.getOrCreateUser({
      userId: params.userId,
      regionCode: params.regionCode,
      displayName: params.customerName,
    });

    const product =
      params.productType === 'paid_photo'
        ? params.paidPhotoOverride
          ? {
              ok: true,
              sku: params.paidPhotoOverride.id,
              itemName: params.paidPhotoOverride.title,
              amountInr: params.paidPhotoOverride.priceInr,
            }
          : { ok: false, error: 'Selected paid photo was not found.' }
        : resolveAuthoritativePayZapiProduct({
            productType: params.productType,
            sku: params.sku,
            isFoundingUser: user.isFoundingUser,
          });
    if (!product.ok || !product.amountInr || !product.sku || !product.itemName) {
      return { ok: false, code: 'INVALID_SKU', error: product.error || 'Invalid product SKU.' };
    }

    const now = Date.now();
    const clientOrderId = `ISH_${now}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const expiryMinutes = 15;
    const doFetch = params.fetchImpl || fetch;

    let remoteRes: Response;
    try {
      remoteRes = await doFetch(`${PAYZAPI_BASE_URL}/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': cfg.apiKey,
        },
        body: JSON.stringify({
          amount: product.amountInr,
          payment_provider: cfg.paymentProvider,
          client_order_id: clientOrderId,
          customer_name: (params.customerName || user.displayName || 'Customer').slice(0, 60),
          ...(params.customerEmail ? { customer_email: params.customerEmail.slice(0, 100) } : {}),
          ...(params.redirectUrl ? { redirect_url: params.redirectUrl } : {}),
          expiry_minutes: expiryMinutes,
        }),
      });
    } catch {
      return {
        ok: false,
        code: 'PAYZAPI_UNREACHABLE',
        error: 'Could not connect to PayZapi.in right now. Please try again in a moment.',
      };
    }

    let rawJson: Record<string, unknown> = {};
    try {
      rawJson = (await remoteRes.json()) as Record<string, unknown>;
    } catch {
      rawJson = {};
    }

    if (!remoteRes.ok) {
      const msg =
        pickFirstString(rawJson, ['message', 'error', 'detail']) ||
        `PayZapi order creation failed (HTTP ${remoteRes.status}).`;
      return { ok: false, code: 'PAYZAPI_ERROR', error: msg };
    }

    const extracted = extractPayZapiCreatePayload(rawJson);
    const payzapiOrderId = extracted.payzapiOrderId || clientOrderId;
    let qrDataUrl = extracted.qrDataUrl;

    // If PayZapi returned a UPI intent link without a PNG QR data URL, render a crisp QR on the server
    if (!qrDataUrl && extracted.upiLink) {
      try {
        qrDataUrl = await QRCode.toDataURL(extracted.upiLink, {
          width: 320,
          margin: 2,
          color: { dark: '#111111', light: '#ffffff' },
        });
      } catch {
        qrDataUrl = null;
      }
    }

    const order: PayZapiOrderRecord = {
      clientOrderId,
      payzapiOrderId,
      userId: user.userId,
      productType: params.productType,
      sku: product.sku,
      itemName: product.itemName,
      baseAmountInr: product.amountInr,
      payableAmountInr: extracted.payableAmountInr ?? product.amountInr,
      regionCode: params.regionCode,
      paymentProvider: cfg.paymentProvider,
      status: 'pending',
      qrDataUrl,
      upiLink: extracted.upiLink,
      checkoutUrl: extracted.checkoutUrl,
      utr: null,
      grantedCoins: product.coinsGranted || 0,
      grantedDescription: null,
      createdAt: now,
      expiresAt: extracted.expiresAtMs || now + expiryMinutes * 60 * 1000,
      completedAt: null,
    };

    this.saveNewOrder(order);
    return { ok: true, order };
  }

  /**
   * Polls live PayZapi API (`GET https://payzapi.in/api/v1/check`) and atomically fulfills if paid.
   */
  async syncOrderStatus(params: {
    orderId: string;
    userId: string;
    finopsStore: ServerFinOpsStore;
    fetchImpl?: typeof fetch;
    env?: NodeJS.ProcessEnv;
  }): Promise<{
    ok: boolean;
    error?: string;
    order?: PayZapiOrderRecord;
    snapshot?: ReturnType<ServerFinOpsStore['getMonetizationSnapshot']>;
  }> {
    const order = this.getOrderByAnyId(params.orderId);
    if (!order) {
      return { ok: false, error: 'Order not found.' };
    }
    if (order.userId !== params.userId) {
      return { ok: false, error: 'Unauthorized order access.' };
    }

    if (order.status === 'completed') {
      return {
        ok: true,
        order,
        snapshot: params.finopsStore.getMonetizationSnapshot({
          userId: order.userId,
          regionCode: order.regionCode,
        }),
      };
    }

    if (Date.now() > order.expiresAt && order.status === 'pending') {
      this.markOrderStatus(order, 'expired');
      return { ok: true, order };
    }

    const cfg = getPayZapiEnvConfig(params.env);
    if (!cfg.configured) {
      return { ok: true, order };
    }

    const doFetch = params.fetchImpl || fetch;
    try {
      const checkUrl = `${PAYZAPI_BASE_URL}/check?order_id=${encodeURIComponent(order.payzapiOrderId)}`;
      const remoteRes = await doFetch(checkUrl, {
        method: 'GET',
        headers: {
          'x-api-key': cfg.apiKey,
        },
      });

      if (!remoteRes.ok) {
        return { ok: true, order };
      }

      const rawJson = (await remoteRes.json()) as Record<string, unknown>;
      const data = (rawJson.data && typeof rawJson.data === 'object'
        ? rawJson.data
        : rawJson) as Record<string, unknown>;
      const status = normalizePayZapiStatus(data.status || rawJson.status);
      const utr =
        pickFirstString(data, ['utr', 'bank_utr', 'txhash', 'reference_id']) ||
        pickFirstString(rawJson, ['utr', 'bank_utr', 'txhash']);

      if (status === 'completed') {
        const fulfilled = this.fulfillVerifiedOrder({
          orderId: order.clientOrderId,
          utr,
          finopsStore: params.finopsStore,
        });
        return {
          ok: fulfilled.ok,
          error: fulfilled.error,
          order: fulfilled.order || order,
          snapshot: fulfilled.snapshot,
        };
      }

      if (status === 'expired' || status === 'failed') {
        this.markOrderStatus(order, status);
      }
      return { ok: true, order };
    } catch {
      return { ok: true, order };
    }
  }
}

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { ServerFinOpsStore } from '../server/finopsStore.ts';
import {
  PayZapiOrderManager,
  normalizePayZapiStatus,
  resolveAuthoritativePayZapiProduct,
  sanitizePayZapiCheckoutUrl,
  sanitizePayZapiQrDataUrl,
  sanitizePayZapiUpiLink,
  verifyPayZapiWebhookSignature,
} from '../server/payzapiService.ts';

test('PayZapi authoritative pricing enforces server catalog and Founding 100 lock', () => {
  const foundingOk = resolveAuthoritativePayZapiProduct({
    productType: 'subscription',
    sku: 'founding_crush',
    isFoundingUser: true,
  });
  assert.equal(foundingOk.ok, true);
  assert.equal(foundingOk.amountInr, 49);

  const foundingBlockedForScale = resolveAuthoritativePayZapiProduct({
    productType: 'subscription',
    sku: 'founding_crush',
    isFoundingUser: false,
  });
  assert.equal(foundingBlockedForScale.ok, false);

  const voicePack = resolveAuthoritativePayZapiProduct({
    productType: 'voice_pack',
    sku: 'live_pack_2m',
    isFoundingUser: false,
  });
  assert.equal(voicePack.ok, true);
  assert.equal(voicePack.amountInr, 29);

  const gift = resolveAuthoritativePayZapiProduct({
    productType: 'gift',
    sku: 'gift_ring',
    isFoundingUser: false,
  });
  assert.equal(gift.ok, true);
  assert.equal(gift.amountInr, 299);
});

test('PayZapi HMAC-SHA256 webhook verification validates authentic payloads and rejects forged signatures', () => {
  const secret = 'whsec_test_secret_1234567890';
  const rawBody = JSON.stringify({ order_id: 'PZ_991', status: 'completed', utr: '412345678901' });
  const validSig = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');

  assert.equal(
    verifyPayZapiWebhookSignature({ rawBody, signatureHeader: validSig, webhookSecret: secret }),
    true,
  );
  assert.equal(
    verifyPayZapiWebhookSignature({
      rawBody,
      signatureHeader: `sha256=${validSig.toUpperCase()}`,
      webhookSecret: secret,
    }),
    true,
  );
  assert.equal(
    verifyPayZapiWebhookSignature({
      rawBody: rawBody + ' ',
      signatureHeader: validSig,
      webhookSecret: secret,
    }),
    false,
  );
  assert.equal(
    verifyPayZapiWebhookSignature({ rawBody, signatureHeader: 'forged', webhookSecret: secret }),
    false,
  );
});

test('PayZapi URL sanitizers block unsafe schemes while allowing valid UPI QR and payzapi.in links', () => {
  assert.equal(sanitizePayZapiUpiLink('upi://pay?pa=merchant@upi&am=49.00&cu=INR') !== null, true);
  assert.equal(sanitizePayZapiUpiLink('javascript:alert(1)'), null);
  assert.equal(sanitizePayZapiCheckoutUrl('/pay/ord_123'), 'https://payzapi.in/pay/ord_123');
  assert.equal(sanitizePayZapiCheckoutUrl('https://evil.example/pay/ord_123'), null);
  assert.equal(sanitizePayZapiQrDataUrl('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(sanitizePayZapiQrDataUrl('data:image/svg+xml;base64,PHN2Zz4='), null);
  assert.equal(sanitizePayZapiQrDataUrl('javascript:alert(1)'), null);
  assert.equal(normalizePayZapiStatus('PAID'), 'completed');
  assert.equal(normalizePayZapiStatus('pending'), 'pending');
});

test('PayZapiOrderManager creates live UPI order, generates fallback QR, polls status, enforces idempotency & UTR anti-replay', async () => {
  const finopsStore = new ServerFinOpsStore(null);
  const manager = new PayZapiOrderManager(null);

  // 1. Fails gracefully when PAYZAPI_API_KEY is not configured
  const missingKey = await manager.createLiveUpiOrder({
    userId: 'u_pz_1',
    productType: 'voice_pack',
    sku: 'live_pack_2m',
    regionCode: 'IN',
    finopsStore,
    env: {},
  });
  assert.equal(missingKey.ok, false);
  assert.equal(missingKey.code, 'PAYZAPI_NOT_CONFIGURED');

  // 2. Creates order via mocked PayZapi /create returning upi:// link (auto-generates QR PNG!)
  const fakeFetch = (async (url: string | URL) => {
    const s = String(url);
    if (s.endsWith('/create')) {
      return new Response(
        JSON.stringify({
          order_id: 'pz_ord_1001',
          amount: 29.01,
          upi_link: 'upi://pay?pa=ishita@fampay&pn=Ishita&am=29.01&cu=INR',
          checkout_url: '/pay/pz_ord_1001',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        order_id: 'pz_ord_1001',
        status: 'completed',
        utr: '434512349999',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const created = await manager.createLiveUpiOrder({
    userId: 'u_pz_1',
    productType: 'voice_pack',
    sku: 'live_pack_2m',
    regionCode: 'IN',
    customerName: 'Santonu',
    finopsStore,
    fetchImpl: fakeFetch,
    env: { PAYZAPI_API_KEY: 'fam_live_test_key_12345' },
  });
  assert.equal(created.ok, true);
  assert.equal(created.order?.payzapiOrderId, 'pz_ord_1001');
  assert.equal(created.order?.payableAmountInr, 29.01);
  assert.ok(created.order?.qrDataUrl?.startsWith('data:image/png;base64,'));

  // 3. Ownership check blocks another user from polling this order
  const wrongUser = await manager.syncOrderStatus({
    orderId: created.order!.clientOrderId,
    userId: 'other_user',
    finopsStore,
    fetchImpl: fakeFetch,
    env: { PAYZAPI_API_KEY: 'fam_live_test_key_12345' },
  });
  assert.equal(wrongUser.ok, false);

  // 4. First status poll settles and grants +120s voice pack
  const synced1 = await manager.syncOrderStatus({
    orderId: created.order!.clientOrderId,
    userId: 'u_pz_1',
    finopsStore,
    fetchImpl: fakeFetch,
    env: { PAYZAPI_API_KEY: 'fam_live_test_key_12345' },
  });
  assert.equal(synced1.ok, true);
  assert.equal(synced1.order?.status, 'completed');
  assert.equal(synced1.snapshot?.user.voicePackSeconds, 120);

  // 5. Idempotency: second fulfillment on same order does NOT double-credit voice seconds!
  const dupFulfill = manager.fulfillVerifiedOrder({
    orderId: created.order!.payzapiOrderId,
    utr: '434512349999',
    finopsStore,
  });
  assert.equal(dupFulfill.ok, true);
  assert.equal(dupFulfill.alreadyCompleted, true);
  assert.equal(dupFulfill.snapshot?.user.voicePackSeconds, 120);

  // 6. Anti-replay: trying to reuse the exact same bank UTR on a second pending order fails!
  const created2 = await manager.createLiveUpiOrder({
    userId: 'u_pz_1',
    productType: 'gift',
    sku: 'gift_rose',
    regionCode: 'IN',
    finopsStore,
    fetchImpl: (async () =>
      new Response(JSON.stringify({ order_id: 'pz_ord_1002', amount: 9.02 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch,
    env: { PAYZAPI_API_KEY: 'fam_live_test_key_12345' },
  });
  assert.equal(created2.ok, true);
  const utrReplay = manager.fulfillVerifiedOrder({
    orderId: created2.order!.clientOrderId,
    utr: '434512349999',
    finopsStore,
  });
  assert.equal(utrReplay.ok, false);
});

-- ============================================================================
-- ISHITA AI Companion — Hybrid Online + Offline Local AI FinOps Schema (v2)
-- Target Markets: India (INR), Bhutan (BTN), Nepal (NPR), Bangladesh (BDT), Pakistan (PKR)
-- Compatible with PostgreSQL 15+ / Supabase / Cloud SQL
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. USERS TABLE (with auto-incrementing Founding 100 serial number & Online/Offline plans)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_uid TEXT NOT NULL UNIQUE,
  user_serial_no BIGSERIAL NOT NULL UNIQUE,
  is_founding_user BOOLEAN GENERATED ALWAYS AS (user_serial_no <= 100) STORED,
  display_name TEXT NOT NULL DEFAULT 'Friend',
  email TEXT,
  region_code VARCHAR(4) NOT NULL DEFAULT 'IN' CHECK (region_code IN ('IN', 'BT', 'NP', 'BD', 'PK')),
  language_pref VARCHAR(16) NOT NULL DEFAULT 'hinglish' CHECK (
    language_pref IN ('hinglish', 'hindi', 'bengali', 'english', 'roman_urdu', 'nepali')
  ),
  plan_tier VARCHAR(32) NOT NULL DEFAULT 'free' CHECK (
    plan_tier IN (
      'free',
      'founding_weekly',
      'founding_crush',
      'founding_soulmate',
      'weekly_spark',
      'crush_plus',
      'soulmate_pro',
      'forever_vip',
      'offline_saver_2m',
      'offline_monthly',
      'offline_voice_pro'
    )
  ),
  plan_expires_at TIMESTAMPTZ,
  voice_pack_seconds INTEGER NOT NULL DEFAULT 0 CHECK (voice_pack_seconds >= 0),
  welcome_rose_available BOOLEAN NOT NULL DEFAULT TRUE,
  welcome_rose_claimed_at TIMESTAMPTZ,
  referral_code VARCHAR(16) NOT NULL UNIQUE,
  referred_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  is_age_verified_18_plus BOOLEAN NOT NULL DEFAULT FALSE,
  ai_disclosure_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  account_status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'flagged', 'blocked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_serial_no ON users (user_serial_no);
CREATE INDEX IF NOT EXISTS idx_users_plan_tier ON users (plan_tier);

-- 2. REMOTE CONFIG TABLE (Zero-app-update dynamic tuning for Founding 100 & Scale Mode)
CREATE TABLE IF NOT EXISTS remote_config (
  config_key VARCHAR(64) PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 2,
  payload JSONB NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. DAILY USAGE TABLE (Authoritative server-side quota + 35+25 Split-Session tracking)
CREATE TABLE IF NOT EXISTS daily_usage (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  msgs_sent INTEGER NOT NULL DEFAULT 0 CHECK (msgs_sent >= 0),
  night_session_unlocked BOOLEAN NOT NULL DEFAULT FALSE,
  night_session_unlocked_at TIMESTAMPTZ,
  bonus_msgs_unlocked INTEGER NOT NULL DEFAULT 0 CHECK (bonus_msgs_unlocked >= 0),
  free_live_calls_used INTEGER NOT NULL DEFAULT 0 CHECK (free_live_calls_used >= 0),
  bonus_live_seconds_unlocked INTEGER NOT NULL DEFAULT 0 CHECK (bonus_live_seconds_unlocked >= 0),
  live_seconds_used INTEGER NOT NULL DEFAULT 0 CHECK (live_seconds_used >= 0),
  chat_ads_watched INTEGER NOT NULL DEFAULT 0 CHECK (chat_ads_watched >= 0),
  call_ads_watched INTEGER NOT NULL DEFAULT 0 CHECK (call_ads_watched >= 0),
  interstitials_shown INTEGER NOT NULL DEFAULT 0 CHECK (interstitials_shown >= 0),
  last_gift_hint_msg_no INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_usage_date ON daily_usage (usage_date);

-- 4. GLOBAL DAILY COUNTERS (Protects ~450 free 31s Gemini 4 Live calls/day & 60 RPD Nemotron cap)
CREATE TABLE IF NOT EXISTS global_daily_counters (
  counter_date DATE PRIMARY KEY DEFAULT CURRENT_DATE,
  daily_free_live_calls INTEGER NOT NULL DEFAULT 0 CHECK (daily_free_live_calls >= 0),
  gemini_free_chat_reqs INTEGER NOT NULL DEFAULT 0 CHECK (gemini_free_chat_reqs >= 0),
  groq_free_chat_reqs INTEGER NOT NULL DEFAULT 0 CHECK (groq_free_chat_reqs >= 0),
  paid_overflow_20b_reqs INTEGER NOT NULL DEFAULT 0 CHECK (paid_overflow_20b_reqs >= 0),
  paid_overflow_120b_reqs INTEGER NOT NULL DEFAULT 0 CHECK (paid_overflow_120b_reqs >= 0),
  nemotron_vip_reqs INTEGER NOT NULL DEFAULT 0 CHECK (nemotron_vip_reqs >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. PERMANENT VIRTUAL GIFT MEMORIES (Injected into chat sessions for natural 2-3 day recall)
CREATE TABLE IF NOT EXISTS user_gift_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gift_id VARCHAR(32) NOT NULL CHECK (
    gift_id IN (
      'gift_rose',
      'gift_chai_choco',
      'gift_jhumka',
      'gift_teddy',
      'gift_bangles',
      'gift_bracelet',
      'gift_ring'
    )
  ),
  gift_name TEXT NOT NULL,
  price_inr INTEGER NOT NULL CHECK (price_inr >= 0),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  emotional_note TEXT NOT NULL,
  last_recalled_at TIMESTAMPTZ,
  recall_count INTEGER NOT NULL DEFAULT 0 CHECK (recall_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_gift_memories_user_recent
  ON user_gift_memories (user_id, sent_at DESC);

-- 6. OFFLINE LOCAL AI LICENSES (Device-bound ECDSA ES256 signed JWTs + 7-day grace audit)
CREATE TABLE IF NOT EXISTS offline_licenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_android_id VARCHAR(128) NOT NULL,
  plan_sku VARCHAR(32) NOT NULL CHECK (
    plan_sku IN ('offline_saver_2m', 'offline_monthly', 'offline_voice_pro')
  ),
  model_id VARCHAR(64),
  jwt_id VARCHAR(64) NOT NULL UNIQUE,
  signed_jwt TEXT NOT NULL,
  plan_expiry_utc TIMESTAMPTZ NOT NULL,
  offline_grace_until TIMESTAMPTZ NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  revoked_reason TEXT,
  last_refreshed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, device_android_id)
);

CREATE INDEX IF NOT EXISTS idx_offline_licenses_user ON offline_licenses (user_id, revoked);
CREATE INDEX IF NOT EXISTS idx_offline_licenses_expiry ON offline_licenses (plan_expiry_utc);

-- 7. VERIFIED TRANSACTIONS (Google Play Billing + PayZapi UPI with anti-replay token uniqueness)
CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider VARCHAR(24) NOT NULL DEFAULT 'google_play' CHECK (
    provider IN ('google_play', 'payzapi_upi', 'welcome_grant', 'referral_grant')
  ),
  product_type VARCHAR(24) NOT NULL CHECK (product_type IN ('subscription', 'voice_pack', 'gift')),
  sku VARCHAR(64) NOT NULL,
  purchase_token TEXT NOT NULL UNIQUE,
  order_id TEXT,
  region_code VARCHAR(4) NOT NULL DEFAULT 'IN',
  currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  status VARCHAR(24) NOT NULL DEFAULT 'verified' CHECK (status IN ('pending', 'verified', 'refunded', 'rejected')),
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  raw_receipt JSONB
);

CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions (user_id, verified_at DESC);

-- 8. ADMOB SERVER-SIDE VERIFICATION (SSV) LOGS (Prevents modded APK ad skipping/replay)
CREATE TABLE IF NOT EXISTS ad_ssv_logs (
  transaction_id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reward_type VARCHAR(24) NOT NULL CHECK (reward_type IN ('chat_msg_ad', 'live_call_ad')),
  ad_unit_id TEXT NOT NULL,
  reward_amount INTEGER NOT NULL DEFAULT 1,
  signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  key_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ad_ssv_user_created ON ad_ssv_logs (user_id, created_at DESC);

-- 9. REFERRALS TABLE (Invite 1 friend -> 3 days Free Founding Crush access)
CREATE TABLE IF NOT EXISTS referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referred_user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  reward_plan_tier VARCHAR(32) NOT NULL DEFAULT 'founding_crush',
  reward_days_granted INTEGER NOT NULL DEFAULT 3 CHECK (reward_days_granted > 0),
  status VARCHAR(20) NOT NULL DEFAULT 'granted' CHECK (status IN ('pending', 'granted', 'revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (referrer_user_id <> referred_user_id)
);

CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals (referrer_user_id);

-- 10. SAFETY REPORTS & MODERATION AUDIT (Google Play Store AI Compliance)
CREATE TABLE IF NOT EXISTS safety_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_excerpt TEXT NOT NULL,
  reason VARCHAR(64) NOT NULL,
  action_taken VARCHAR(32) NOT NULL DEFAULT 'logged',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

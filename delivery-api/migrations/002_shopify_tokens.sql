
-- Alreyada Fulfillment App
-- Migration 002: encrypted Shopify offline tokens
-- Target: existing DEV D1 database

CREATE TABLE IF NOT EXISTS shopify_tokens (
    shop_domain TEXT PRIMARY KEY,

    access_token_ciphertext TEXT NOT NULL,
    access_token_iv TEXT NOT NULL,

    refresh_token_ciphertext TEXT NOT NULL,
    refresh_token_iv TEXT NOT NULL,

    access_token_expires_at TEXT NOT NULL,
    refresh_token_expires_at TEXT NOT NULL,

    scope TEXT,

    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_shopify_tokens_access_expiry
    ON shopify_tokens (access_token_expires_at);

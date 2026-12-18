import { encrypt, decrypt } from './crypto.js';
import {
  DIRECT_PROXY_SENTINEL,
  PROXY_SCHEMES,
  getProxyBypassPlatforms,
  isProxyActive,
  isProxyExtraKeysOnly,
} from './proxy.js';
import type { Db } from '../db/types.js';

/**
 * Per-key proxy override (#590) — storage and presentation helpers.
 *
 * A proxy URL routinely carries `user:pass@` credentials, so it is stored the
 * same way the API key on that row is: AES-256-GCM ciphertext + iv + auth tag
 * (see the 20260810_000001_api_key_proxy migration). Everything outside the DB
 * layer speaks in plain strings, with '' meaning "no override".
 */

/** The three columns that hold a key's encrypted proxy URL. */
export interface EncryptedProxyColumns {
  proxy_encrypted: string | null;
  proxy_iv: string | null;
  proxy_auth_tag: string | null;
}

export interface KeyPoolCandidateRow extends Partial<EncryptedProxyColumns> {
  id: number;
  platform: string;
  base_url?: string | null;
  cloud_id?: string | null;
  enabled?: number;
}

/** The accepted schemes, spelled for humans (error messages, docs). */
const SCHEME_LIST = 'http, https, socks4, socks4a, socks5 or socks5h';

export const KEY_PROXY_URL_ERROR =
  `proxyUrl must be a valid proxy URL using ${SCHEME_LIST} (e.g. socks5://user:pass@host:1080), or '' to clear it`;

/** Longest proxy URL accepted — generous for credentials, bounded for the DB. */
export const KEY_PROXY_URL_MAX = 2048;

/**
 * True when `url` is storable as a per-key override: either '' (no override)
 * or a parseable URL on one of the schemes the proxy layer can dispatch
 * through. Deliberately the SAME scheme list the global proxy validator uses
 * (routes/settings.ts), so a URL that works globally works per-key.
 */
export function isValidKeyProxyUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.length > KEY_PROXY_URL_MAX) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (!PROXY_SCHEMES.includes(parsed.protocol)) return false;
  // `http://` parses fine but names no host to connect to.
  return parsed.hostname !== '';
}

/**
 * Encrypt a per-key proxy URL for storage. '' (or whitespace) clears the
 * override, which is all three columns NULL.
 */
export function encryptProxyUrl(url: string): { encrypted: string | null; iv: string | null; authTag: string | null } {
  const trimmed = url.trim();
  if (!trimmed) return { encrypted: null, iv: null, authTag: null };
  const { encrypted, iv, authTag } = encrypt(trimmed);
  return { encrypted, iv, authTag };
}

/**
 * Read a per-key proxy URL back off a row. Returns '' for "no override" and
 * also for a row that cannot be decrypted (a DB carried over to a different
 * ENCRYPTION_KEY): a failed decrypt must degrade to the global proxy, never
 * take the request down — the key itself fails loudly on the same row anyway.
 */
export function decryptProxyUrl(row: Partial<EncryptedProxyColumns> | undefined | null): string {
  if (!row?.proxy_encrypted || !row.proxy_iv || !row.proxy_auth_tag) return '';
  try {
    return decrypt(row.proxy_encrypted, row.proxy_iv, row.proxy_auth_tag).trim();
  } catch {
    console.warn('[proxy] A key\'s proxy override could not be decrypted — falling back to the global proxy.');
    return '';
  }
}

/**
 * Deterministically find the primary key ID in this provider pool so restarts
 * never change which key stays direct and which extra keys go via the relay.
 * Single-key providers naturally select their sole enabled key as primary.
 */
export function findPrimaryPoolKeyId(db: Db, platform: string, baseUrl?: string | null): number | null {
  try {
    const primary = platform === 'custom'
      ? db.prepare(`
          SELECT id FROM api_keys
           WHERE platform = 'custom' AND COALESCE(base_url, '') = COALESCE(?, '') AND enabled = 1
           ORDER BY CASE WHEN cloud_id IS NOT NULL AND cloud_id != '' THEN 0 ELSE 1 END ASC, cloud_id ASC, id ASC
           LIMIT 1
        `).get(baseUrl ?? '') as { id: number } | undefined
      : db.prepare(`
          SELECT id FROM api_keys
           WHERE platform = ? AND enabled = 1
           ORDER BY CASE WHEN cloud_id IS NOT NULL AND cloud_id != '' THEN 0 ELSE 1 END ASC, cloud_id ASC, id ASC
           LIMIT 1
        `).get(platform) as { id: number } | undefined;
    return primary?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Resolve the effective proxy string passed into `withKeyProxy(...)`:
 * 1. Explicit per-key forward proxy override (`decryptProxyUrl(row)`) always wins.
 * 2. When `extraKeysOnly` is enabled alongside an active global proxy/relay
 *    (and the platform is not in the bypass list), the primary key (or sole key)
 *    for the provider returns `DIRECT_PROXY_SENTINEL` so it runs direct on the
 *    server, while additional keys return `''` and ride the global proxy/relay.
 * 3. Otherwise returns `''` (normal global proxy or direct fallback).
 */
export function resolveEffectiveKeyProxy(
  row: KeyPoolCandidateRow | undefined | null,
  db?: Db | null,
): string {
  if (!row) return '';
  const explicit = decryptProxyUrl(row);
  if (explicit) return explicit;
  if (!isProxyExtraKeysOnly() || !isProxyActive()) return '';
  const bypassed = new Set(getProxyBypassPlatforms().map(p => p.toLowerCase()));
  if (bypassed.has(row.platform.toLowerCase())) return '';
  if (!db) return '';
  const primaryId = findPrimaryPoolKeyId(db, row.platform, row.base_url);
  if (primaryId === null || primaryId === Number(row.id)) {
    return DIRECT_PROXY_SENTINEL;
  }
  return '';
}

export type EffectiveKeyProxyRole = 'custom' | 'primary_direct' | 'extra_relay' | 'global' | 'direct';

export function getKeyProxyRole(
  row: KeyPoolCandidateRow,
  db: Db,
): EffectiveKeyProxyRole {
  if (decryptProxyUrl(row)) return 'custom';
  if (!isProxyActive()) return 'direct';
  const bypassed = new Set(getProxyBypassPlatforms().map(p => p.toLowerCase()));
  if (bypassed.has(row.platform.toLowerCase())) return 'direct';
  if (!isProxyExtraKeysOnly()) return 'global';
  if (row.enabled !== undefined && row.enabled !== 1) return 'direct';
  const primaryId = findPrimaryPoolKeyId(db, row.platform, row.base_url);
  return primaryId === null || primaryId === Number(row.id) ? 'primary_direct' : 'extra_relay';
}

/**
 * Render a proxy URL for the dashboard with any embedded password removed —
 * the counterpart of maskKey() for this field. The username stays visible
 * (it identifies the account without being the secret):
 *   socks5://alice:hunter2@proxy.internal:1080 → socks5://alice:***@proxy.internal:1080
 * '' stays ''.
 */
export function maskProxyUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  // Split on the LAST '@' before the first '/' of the path so a password
  // containing '@' can't shorten the match.
  const schemeEnd = trimmed.indexOf('://');
  if (schemeEnd < 0) return trimmed.replace(/:[^:@]*@/, ':***@');
  const scheme = trimmed.slice(0, schemeEnd + 3);
  const rest = trimmed.slice(schemeEnd + 3);
  const pathStart = rest.search(/[/?#]/);
  const authority = pathStart < 0 ? rest : rest.slice(0, pathStart);
  const tail = pathStart < 0 ? '' : rest.slice(pathStart);
  const at = authority.lastIndexOf('@');
  if (at < 0) return trimmed;
  const userinfo = authority.slice(0, at);
  const host = authority.slice(at + 1);
  const colon = userinfo.indexOf(':');
  // Userinfo with no password has nothing to hide.
  if (colon < 0) return trimmed;
  return `${scheme}${userinfo.slice(0, colon)}:***@${host}${tail}`;
}

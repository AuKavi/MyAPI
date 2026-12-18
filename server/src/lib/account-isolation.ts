import type { Request, Response } from 'express';
import { decrypt } from './crypto.js';
import { isAnonymousCredential } from '../providers/openai-compat.js';
import { resolveProvider } from '../providers/index.js';
import type { SessionUser } from '../services/auth.js';
import type { Platform } from '@freellmapi/shared/types.js';

export function sessionUserOf(req: Request): SessionUser | undefined {
  return (req as { user?: SessionUser }).user;
}

export function isLocalPasswordSession(req: Request): boolean {
  return sessionUserOf(req)?.authSource === 'password';
}

export function byokDisabledResponse(res: Response): void {
  res.status(403).json({
    error: {
      message: 'BYOK API keys are not saved in local accounts. Use keyless providers locally or sign in with Google to save BYOK keys.',
      type: 'byok_disabled_for_local_account',
    },
  });
}

export function decryptKeySafe(row: {
  encrypted_key: string;
  iv: string;
  auth_tag: string;
}): string | null {
  try {
    return decrypt(row.encrypted_key, row.iv, row.auth_tag);
  } catch {
    return null;
  }
}

export function isNonByokRow(row: {
  platform: string;
  encrypted_key: string;
  iv: string;
  auth_tag: string;
}): boolean {
  const plaintext = decryptKeySafe(row);
  if (!isAnonymousCredential(plaintext)) return false;
  if (row.platform === 'custom') return true;
  return resolveProvider(row.platform as Platform)?.keyless === true;
}

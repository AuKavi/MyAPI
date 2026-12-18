import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLACEHOLDER_PROJECT_ID = 'remixed-project-id';
export const ALLOWED_OWNER_EMAIL = 'mymoneyinbank911@gmail.com';

export function isAllowedOwnerEmail(email: string | null | undefined): boolean {
  if (typeof email !== 'string') return false;
  return email.trim().toLowerCase() === ALLOWED_OWNER_EMAIL;
}

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  name?: string;
}

function resolveProjectId(): string | null {
  const fromEnv = process.env.FIREBASE_PROJECT_ID?.trim();
  if (fromEnv && fromEnv !== PLACEHOLDER_PROJECT_ID) return fromEnv;

  const candidates = [
    path.resolve(__dirname, '../../../firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(process.cwd(), '../firebase-applet-config.json'),
  ];
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { projectId?: unknown };
      const projectId = typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
      if (projectId && projectId !== PLACEHOLDER_PROJECT_ID) {
        return projectId;
      }
    } catch {
      // Ignore malformed/unreadable config files and try next location.
    }
  }
  return null;
}

function getFirebaseAdminApp(): App | null {
  const projectId = resolveProjectId();
  if (!projectId) return null;
  if (getApps().length > 0) return getApp();
  return initializeApp({ projectId });
}

export function isFirebaseAuthConfigured(): boolean {
  return resolveProjectId() !== null;
}

/**
 * Verify a client-side Firebase ID token via firebase-admin/auth.
 * `verifyIdToken` validates Google's public JWKs and requires no IAM permissions,
 * so it works on Google-hosted Starter Tier projects.
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseToken | null> {
  const trimmed = idToken.trim();
  if (!trimmed) return null;

  const app = getFirebaseAdminApp();
  if (!app) return null;

  try {
    const decoded = await getAuth(app).verifyIdToken(trimmed);
    const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    if (!email || decoded.email_verified !== true) {
      return null;
    }
    return {
      uid: decoded.uid,
      email,
      ...(typeof decoded.name === 'string' && decoded.name.trim() ? { name: decoded.name.trim() } : {}),
    };
  } catch {
    return null;
  }
}

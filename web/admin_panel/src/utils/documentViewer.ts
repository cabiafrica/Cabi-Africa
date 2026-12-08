const getUserPortalOrigin = (): string => {
  const configured = import.meta.env.VITE_USER_PORTAL_URL as string | undefined;
  if (configured && configured.trim()) {
    return configured.trim().replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    return 'http://localhost:3000';
  }
  return 'https://cabi.africa';
};

export const getUserPortalApiUrl = (): string => `${getUserPortalOrigin()}/api`;

export const getAdminAuthToken = (): string | null => {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('authToken') || localStorage.getItem('token') || null;
};

const SAFE_INLINE_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

/**
 * Resolves and opens a private document URL (`/api/documents/...`) using the admin Bearer token,
 * streaming the Blob into a new tab ONLY for same-origin document endpoints and safe MIME types.
 */
export async function openAuthenticatedDocument(rawUrl?: string | null): Promise<void> {
  if (!rawUrl || typeof rawUrl !== 'string') return;
  const trimmed = rawUrl.trim();
  if (!trimmed) return;

  const trustedOrigin = getUserPortalOrigin();
  let parsed: URL;
  try {
    parsed = trimmed.startsWith('/') ? new URL(trimmed, trustedOrigin) : new URL(trimmed);
  } catch {
    return;
  }

  // Strictly block non-http(s) schemes (javascript:, data:, vbscript:, file:, etc.)
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return;
  }

  const isTrustedSameOriginDoc =
    parsed.origin === new URL(trustedOrigin).origin && parsed.pathname.startsWith('/api/documents/');

  if (!isTrustedSameOriginDoc) {
    window.open(parsed.toString(), '_blank', 'noopener,noreferrer');
    return;
  }

  const token = getAdminAuthToken();
  if (!token) {
    throw new Error('Admin session token missing. Please sign in again to view protected documents.');
  }

  const response = await fetch(parsed.toString(), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Unable to load document (HTTP ${response.status}).`);
  }

  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!SAFE_INLINE_MIME_TYPES.has(contentType)) {
    throw new Error(`Blocked unsafe document MIME type: ${contentType || 'unknown'}.`);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  window.open(objectUrl, '_blank', 'noopener,noreferrer');
  // Revoke object URL after allowing the browser tab to load it
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

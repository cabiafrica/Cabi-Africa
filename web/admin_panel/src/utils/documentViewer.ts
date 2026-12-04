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

/**
 * Resolves and opens a private document URL (`/api/documents/...`) using the admin Bearer token,
 * streaming the Blob into a new tab so sensitive KYC/vehicle documents never rely on unauthenticated anchors.
 */
export async function openAuthenticatedDocument(rawUrl?: string | null): Promise<void> {
  if (!rawUrl || typeof rawUrl !== 'string') return;
  const trimmed = rawUrl.trim();
  if (!trimmed || /^javascript:/i.test(trimmed)) return;

  const isPrivateApiDoc =
    trimmed.startsWith('/api/documents/') ||
    /^https?:\/\/[^/]+\/api\/documents\//i.test(trimmed);

  if (!isPrivateApiDoc) {
    const resolved = trimmed.startsWith('/') ? `${getUserPortalOrigin()}${trimmed}` : trimmed;
    window.open(resolved, '_blank', 'noopener,noreferrer');
    return;
  }

  const fullUrl = trimmed.startsWith('/') ? `${getUserPortalOrigin()}${trimmed}` : trimmed;
  const token = getAdminAuthToken();
  if (!token) {
    throw new Error('Admin session token missing. Please sign in again to view protected documents.');
  }

  const response = await fetch(fullUrl, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    throw new Error(`Unable to load document (HTTP ${response.status}).`);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  window.open(objectUrl, '_blank', 'noopener,noreferrer');
  // Revoke object URL after allowing the browser tab to load it
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

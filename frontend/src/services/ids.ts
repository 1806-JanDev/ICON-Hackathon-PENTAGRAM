/** Random identifiers. Uses the Web Crypto API when present. */
export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // RFC 4122 v4 layout from Math.random as a last resort (non-secure contexts only).
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** 32 hex characters, the public ticket token format. */
export function newToken(): string {
  return newId().replace(/-/g, '');
}

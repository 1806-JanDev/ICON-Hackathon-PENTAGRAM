/** Random identifiers for new tickets. Uses the Web Crypto API when present. */
export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function newToken(): string {
  return newId().replace(/-/g, '');
}

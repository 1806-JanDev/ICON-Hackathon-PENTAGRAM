import { newId } from './ids';

const KEY = 'branchpulse.device-id';
let memoryId: string | null = null;

/**
 * Random identifier for this browser, used only to find "My tickets" and to
 * enforce the 3-active-ticket limit (D6). It is not linked to any person.
 * Falls back to an in-memory id when storage is blocked.
 */
export function getDeviceId(): string {
  try {
    const stored = window.localStorage.getItem(KEY);
    if (stored) return stored;
    const created = newId();
    window.localStorage.setItem(KEY, created);
    return created;
  } catch {
    memoryId ??= newId();
    return memoryId;
  }
}

import { DEMO_STATE_VERSION } from '@/data/seed';
import type { DemoState } from '@/domain/types';

const STORAGE_KEY = 'branchpulse.demo-state';

/**
 * Demo state lives only in this browser. Storage can be unavailable (private
 * mode, blocked cookies), so every access is wrapped and failures are ignored.
 */
export function loadDemoState(): DemoState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DemoState>;
    if (parsed.version !== DEMO_STATE_VERSION || !Array.isArray(parsed.tickets)) return null;
    return parsed as DemoState;
  } catch {
    return null;
  }
}

export function saveDemoState(state: DemoState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the demo keeps working in memory.
  }
}

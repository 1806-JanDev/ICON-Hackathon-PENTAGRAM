import type { DomainFailure, ErrorCode } from './types';

export function fail(code: ErrorCode, error: string): DomainFailure {
  return { ok: false, code, error };
}

/** HTTP status for each error code (design.md section 5). */
export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  NOT_FOUND: 404,
  SERVICE_NOT_OFFERED: 422,
  TICKET_LIMIT_REACHED: 429,
  TICKET_NOT_CANCELLABLE: 409,
  COUNTER_CLOSED: 409,
  COUNTER_BUSY: 409,
  QUEUE_EMPTY: 409,
  NO_CURRENT_TICKET: 409,
  CONFLICT: 409,
  NOT_QUALIFIED: 422,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  RATE_LIMITED: 429,
  NOT_AVAILABLE: 403,
  INTERNAL_ERROR: 500,
};

import { HttpErrorResponse } from '@angular/common/http';
import type { ErrorCode, FieldError, Problem } from './generated';

/** Codes from the contract plus two client-side ones for failures that carry no problem+json body. */
export type AppErrorCode = ErrorCode | 'NETWORK' | 'UNKNOWN';

/** Typed error produced from an RFC 7807 problem+json response (or a transport failure). */
export class ApiError extends Error {
  constructor(
    readonly code: AppErrorCode,
    readonly status: number,
    message: string,
    readonly detail?: string,
    readonly fieldErrors: readonly FieldError[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Human-facing text: the server's `detail` when present, otherwise the title. */
  get userMessage(): string {
    return this.detail ?? this.message;
  }

  hasCode(...codes: AppErrorCode[]): boolean {
    return codes.includes(this.code);
  }
}

const ERROR_CODES: readonly ErrorCode[] = [
  'VALIDATION_FAILED',
  'RANGE_TOO_LARGE',
  'UNAUTHORIZED',
  'INVALID_CREDENTIALS',
  'TOKEN_EXPIRED',
  'NOT_FOUND',
  'EMAIL_TAKEN',
  'PROJECT_NAME_TAKEN',
  'PROJECT_HAS_ENTRIES',
  'PROJECT_ARCHIVED',
  'ENTRY_OVERLAP',
  'TIMER_ALREADY_RUNNING',
  'TIMER_NOT_RUNNING',
  'INTERNAL',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value);
}

/** Bodies can arrive as an object (json), a string (text response type) or nothing. */
export function parseProblem(body: unknown): Problem | null {
  let candidate: unknown = body;
  if (typeof body === 'string') {
    try {
      candidate = JSON.parse(body);
    } catch {
      return null;
    }
  }
  if (!isRecord(candidate) || !isErrorCode(candidate['code'])) return null;
  const fieldErrors = Array.isArray(candidate['errors'])
    ? candidate['errors'].filter(
        (e): e is FieldError =>
          isRecord(e) && typeof e['field'] === 'string' && typeof e['message'] === 'string',
      )
    : undefined;
  return {
    type: typeof candidate['type'] === 'string' ? candidate['type'] : 'about:blank',
    title: typeof candidate['title'] === 'string' ? candidate['title'] : candidate['code'],
    status: typeof candidate['status'] === 'number' ? candidate['status'] : 0,
    code: candidate['code'],
    detail: typeof candidate['detail'] === 'string' ? candidate['detail'] : undefined,
    errors: fieldErrors,
  };
}

/** Reads the problem `code` of a raw HTTP error, if it carries one. */
export function problemCode(error: unknown): ErrorCode | null {
  return error instanceof HttpErrorResponse ? (parseProblem(error.error)?.code ?? null) : null;
}

/** Maps anything thrown by the HTTP layer to an {@link ApiError}. Idempotent. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return new ApiError('NETWORK', 0, 'Cannot reach the server. Check your connection.');
    }
    const problem = parseProblem(error.error);
    if (problem) {
      return new ApiError(
        problem.code,
        error.status,
        problem.title,
        problem.detail,
        problem.errors ?? [],
      );
    }
    return new ApiError('UNKNOWN', error.status, `Unexpected server response (${error.status})`);
  }
  if (error instanceof Error) return new ApiError('UNKNOWN', 0, error.message);
  return new ApiError('UNKNOWN', 0, 'Something went wrong');
}

/** Convenience for catch blocks that only need text to show. */
export function errorMessage(error: unknown): string {
  return toApiError(error).userMessage;
}

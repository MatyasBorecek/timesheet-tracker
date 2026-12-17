import { HttpErrorResponse } from '@angular/common/http';
import { ApiError, errorMessage, parseProblem, problemCode, toApiError } from './api-error';

const overlapProblem = {
  type: 'https://stint.dev/problems/entry-overlap',
  title: 'Entry overlaps',
  status: 409,
  code: 'ENTRY_OVERLAP',
  detail: 'Overlaps an entry 09:00–10:00.',
};

describe('parseProblem', () => {
  it('parses a full problem object', () => {
    expect(parseProblem(overlapProblem)).toEqual({ ...overlapProblem, errors: undefined });
  });

  it('parses a problem delivered as a JSON string (text response type)', () => {
    expect(parseProblem(JSON.stringify(overlapProblem))?.code).toBe('ENTRY_OVERLAP');
  });

  it('fills defaults for missing optional members', () => {
    expect(parseProblem({ code: 'NOT_FOUND' })).toEqual({
      type: 'about:blank',
      title: 'NOT_FOUND',
      status: 0,
      code: 'NOT_FOUND',
      detail: undefined,
      errors: undefined,
    });
  });

  it('keeps only well-formed field errors', () => {
    const problem = parseProblem({
      code: 'VALIDATION_FAILED',
      title: 'Invalid',
      status: 400,
      errors: [
        { field: 'name', message: 'Required' },
        { field: 'color' },
        { message: 'no field' },
        'nope',
        null,
        { field: 'date', message: 'Bad date', extra: 1 },
      ],
    });
    expect(problem?.errors).toEqual([
      { field: 'name', message: 'Required' },
      { field: 'date', message: 'Bad date', extra: 1 },
    ]);
  });

  it('ignores a non-array errors member', () => {
    expect(parseProblem({ code: 'VALIDATION_FAILED', errors: 'x' })?.errors).toBeUndefined();
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a number', 42],
    ['an array', [overlapProblem]],
    ['invalid JSON text', '{oops'],
    ['plain text', 'Internal Server Error'],
    ['an object without code', { title: 'x', status: 500 }],
    ['an unknown code', { ...overlapProblem, code: 'SOMETHING_ELSE' }],
    ['a non-string code', { ...overlapProblem, code: 409 }],
  ])('returns null for %s', (_label, body) => {
    expect(parseProblem(body)).toBeNull();
  });
});

describe('problemCode', () => {
  it('reads the code of an HttpErrorResponse problem body', () => {
    const error = new HttpErrorResponse({ status: 401, error: { code: 'TOKEN_EXPIRED' } });
    expect(problemCode(error)).toBe('TOKEN_EXPIRED');
  });

  it('returns null for non-problem bodies and non-HTTP errors', () => {
    expect(problemCode(new HttpErrorResponse({ status: 500, error: 'boom' }))).toBeNull();
    expect(problemCode(new Error('x'))).toBeNull();
    expect(problemCode({ code: 'TOKEN_EXPIRED' })).toBeNull();
  });
});

describe('toApiError', () => {
  it('maps a problem+json HTTP error to a typed ApiError', () => {
    const error = toApiError(
      new HttpErrorResponse({ status: 409, statusText: 'Conflict', error: overlapProblem }),
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ApiError');
    expect(error.code).toBe('ENTRY_OVERLAP');
    expect(error.status).toBe(409);
    expect(error.message).toBe('Entry overlaps');
    expect(error.detail).toBe('Overlaps an entry 09:00–10:00.');
    expect(error.fieldErrors).toEqual([]);
  });

  it('uses the HTTP status, not the body status', () => {
    const error = toApiError(
      new HttpErrorResponse({ status: 404, error: { code: 'NOT_FOUND', status: 500 } }),
    );
    expect(error.status).toBe(404);
  });

  it('carries field errors', () => {
    const error = toApiError(
      new HttpErrorResponse({
        status: 400,
        error: {
          code: 'VALIDATION_FAILED',
          title: 'Validation failed',
          errors: [{ field: 'name', message: 'Required' }],
        },
      }),
    );
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.fieldErrors).toEqual([{ field: 'name', message: 'Required' }]);
  });

  it('maps status 0 to NETWORK regardless of body', () => {
    const error = toApiError(
      new HttpErrorResponse({ status: 0, error: new ProgressEvent('error') }),
    );
    expect(error.code).toBe('NETWORK');
    expect(error.status).toBe(0);
    expect(error.userMessage).toMatch(/Cannot reach the server/);
  });

  it('maps a non-problem HTTP error to UNKNOWN with a generic message', () => {
    const error = toApiError(
      new HttpErrorResponse({ status: 502, statusText: 'Bad Gateway', error: '<html>' }),
    );
    expect(error.code).toBe('UNKNOWN');
    expect(error.status).toBe(502);
    expect(error.userMessage).toBe('Unexpected server response (502)');
  });

  it('shows a generic message for a non-problem 500 without a status text', () => {
    const error = toApiError(new HttpErrorResponse({ status: 500, statusText: '', error: null }));
    expect(error.userMessage).toBe('Unexpected server response (500)');
  });

  it('is idempotent: an ApiError is returned as the same instance', () => {
    const original = new ApiError('NOT_FOUND', 404, 'Not found');
    expect(toApiError(original)).toBe(original);
    const mapped = toApiError(new HttpErrorResponse({ status: 0 }));
    expect(toApiError(toApiError(mapped))).toBe(mapped);
  });

  it('wraps plain Errors and unknown throwables as UNKNOWN', () => {
    const fromError = toApiError(new TypeError('boom'));
    expect(fromError.code).toBe('UNKNOWN');
    expect(fromError.status).toBe(0);
    expect(fromError.message).toBe('boom');

    const fromString = toApiError('weird');
    expect(fromString.code).toBe('UNKNOWN');
    expect(fromString.message).toBe('Something went wrong');
  });
});

describe('ApiError', () => {
  it('userMessage prefers detail and falls back to the title', () => {
    expect(new ApiError('NOT_FOUND', 404, 'Not found', 'Project p1 not found').userMessage).toBe(
      'Project p1 not found',
    );
    expect(new ApiError('NOT_FOUND', 404, 'Not found').userMessage).toBe('Not found');
  });

  it('hasCode matches any of the given codes', () => {
    const error = new ApiError('ENTRY_OVERLAP', 409, 'Overlap');
    expect(error.hasCode('ENTRY_OVERLAP')).toBe(true);
    expect(error.hasCode('NOT_FOUND', 'ENTRY_OVERLAP')).toBe(true);
    expect(error.hasCode('NOT_FOUND')).toBe(false);
    expect(error.hasCode()).toBe(false);
  });

  it('defaults fieldErrors to an empty list', () => {
    expect(new ApiError('INTERNAL', 500, 'x').fieldErrors).toEqual([]);
  });
});

describe('errorMessage', () => {
  it('returns the user message of any error', () => {
    expect(errorMessage(new HttpErrorResponse({ status: 409, error: overlapProblem }))).toBe(
      'Overlaps an entry 09:00–10:00.',
    );
    expect(errorMessage(new HttpErrorResponse({ status: 0 }))).toMatch(/Cannot reach/);
  });
});

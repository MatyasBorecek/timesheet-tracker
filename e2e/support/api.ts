import type { APIRequestContext } from '@playwright/test';
import type { TestUser } from './data';

export interface ApiSession {
  accessToken: string;
  headers: Record<string, string>;
}

/** Registers `user` straight through the REST API (setup shortcut for tests that are not about sign-up). */
export async function registerViaApi(request: APIRequestContext, user: TestUser): Promise<ApiSession> {
  const response = await request.post('/api/v1/auth/register', {
    data: { email: user.email, password: user.password, displayName: user.name },
  });
  if (!response.ok()) throw new Error(`register failed: ${response.status()} ${await response.text()}`);
  const body = (await response.json()) as { accessToken: string };
  return { accessToken: body.accessToken, headers: { Authorization: `Bearer ${body.accessToken}` } };
}

export async function createProjectViaApi(
  request: APIRequestContext,
  session: ApiSession,
  name: string,
): Promise<string> {
  const response = await request.post('/api/v1/projects', {
    headers: session.headers,
    data: { name, color: '#FF6B1A' },
  });
  if (!response.ok()) throw new Error(`create project failed: ${response.status()} ${await response.text()}`);
  return ((await response.json()) as { id: string }).id;
}

/** Raw response so tests can assert on rejections (e.g. 409 `ENTRY_OVERLAP`). */
export function createEntryViaApi(
  request: APIRequestContext,
  session: ApiSession,
  entry: { projectId: string; date: string; startMinute: number; durationMinutes: number; note?: string },
) {
  return request.post('/api/v1/entries', { headers: session.headers, data: entry });
}

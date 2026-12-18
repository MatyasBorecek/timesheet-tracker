import { randomUUID } from 'node:crypto';

export const TIME_ZONE = 'Europe/Prague';
export const PASSWORD = 'correct horse battery staple';

export interface TestUser {
  name: string;
  email: string;
  password: string;
}

/** A user nobody else uses: every test registers its own, so tests are independent and parallel-safe. */
export function newUser(label = 'user'): TestUser {
  const id = randomUUID().slice(0, 8);
  return { name: `E2E ${label} ${id}`, email: `e2e-${label}-${id}@example.test`, password: PASSWORD };
}

/** A project name that cannot collide with another test's. */
export function newProjectName(label = 'Project'): string {
  return `${label} ${randomUUID().slice(0, 6)}`;
}

/** Today's date (YYYY-MM-DD) as the browser under test sees it. */
export function todayIso(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: TIME_ZONE });
}

/** Monday (YYYY-MM-DD) of the week containing `iso`. */
export function mondayOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const offset = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}

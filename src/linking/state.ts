import { randomBytes } from 'node:crypto';

type PendingLink = { guildId: string; userId: string; expiresAt: number };
const pending = new Map<string, PendingLink>();
const LIFETIME_MS = 10 * 60 * 1000;

export function createLink(guildId: string, userId: string): string {
  const now = Date.now();
  for (const [key, link] of pending) {
    if (link.expiresAt <= now || (link.guildId === guildId && link.userId === userId)) pending.delete(key);
  }
  const state = randomBytes(32).toString('base64url');
  pending.set(state, { guildId, userId, expiresAt: now + LIFETIME_MS });
  return state;
}

export function consumeLink(state: string): PendingLink | undefined {
  const link = pending.get(state);
  pending.delete(state);
  return link && link.expiresAt > Date.now() ? link : undefined;
}

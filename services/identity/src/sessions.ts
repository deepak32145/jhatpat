import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { ObjectId } from 'mongodb';
import type { Config } from './config.js';
import type { Db } from './db.js';

/** Two tabs may refresh at the same moment; the loser still presents the previous token. */
const REUSE_GRACE_MS = 30_000;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export interface Refreshed {
  userId: ObjectId;
  /** Null when a parallel request already rotated the token and set the new cookie. */
  refreshToken: string | null;
}

export function createSessions(db: Db, config: Config) {
  const lifetimeMs = config.SESSION_TTL_DAYS * 86_400_000;

  return {
    lifetimeSeconds: lifetimeMs / 1000,

    async start(userId: ObjectId): Promise<string> {
      const id = randomUUID();
      const secret = randomBytes(32).toString('base64url');
      await db.sessions.insertOne({
        _id: id,
        userId,
        currentHash: sha256(secret),
        previousHash: null,
        rotatedAt: new Date(),
        expiresAt: new Date(Date.now() + lifetimeMs),
      });
      return `${id}.${secret}`;
    },

    /** Rotates the refresh token. Reuse of an old token ends the session, because it signals theft. */
    async refresh(token: string): Promise<Refreshed | null> {
      const [id, secret] = token.split('.');
      if (!id || !secret) return null;
      const presented = sha256(secret);
      const nextSecret = randomBytes(32).toString('base64url');
      const now = new Date();

      const rotated = await db.sessions.findOneAndUpdate(
        { _id: id, currentHash: presented, expiresAt: { $gt: now } },
        {
          $set: {
            currentHash: sha256(nextSecret),
            previousHash: presented,
            rotatedAt: now,
            expiresAt: new Date(now.getTime() + lifetimeMs),
          },
        },
      );
      if (rotated) return { userId: rotated.userId, refreshToken: `${id}.${nextSecret}` };

      const session = await db.sessions.findOne({ _id: id, expiresAt: { $gt: now } });
      if (!session) return null;
      if (session.previousHash === presented && now.getTime() - session.rotatedAt.getTime() < REUSE_GRACE_MS) {
        return { userId: session.userId, refreshToken: null };
      }
      await db.sessions.deleteOne({ _id: id });
      return null;
    },

    async end(token: string): Promise<void> {
      const [id, secret] = token.split('.');
      if (!id || !secret) return;
      const hash = sha256(secret);
      await db.sessions.deleteOne({ _id: id, $or: [{ currentHash: hash }, { previousHash: hash }] });
    },

    async endAll(userId: ObjectId): Promise<void> {
      await db.sessions.deleteMany({ userId });
    },
  };
}

export type Sessions = ReturnType<typeof createSessions>;

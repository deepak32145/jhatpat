import { createPrivateKey, createPublicKey } from 'node:crypto';
import { SignJWT, calculateJwkThumbprint, exportJWK, jwtVerify, type JWK } from 'jose';
import type { Config } from './config.js';
import type { Role, UserDoc } from './db.js';
import { unauthorized } from './errors.js';

export interface AccessClaims {
  userId: string;
  role: Role;
}

export async function createTokens(config: Config) {
  const privateKey = createPrivateKey(Buffer.from(config.JWT_PRIVATE_KEY_B64, 'base64').toString('utf8'));
  const publicKey = createPublicKey(privateKey);
  const publicJwk: JWK = await exportJWK(publicKey);
  const kid = await calculateJwkThumbprint(publicJwk);
  const jwks = { keys: [{ ...publicJwk, kid, alg: 'RS256', use: 'sig' }] };

  return {
    jwks,
    sign(user: UserDoc): Promise<string> {
      return new SignJWT({ role: user.role, name: user.name, phone: user.phone })
        .setProtectedHeader({ alg: 'RS256', kid })
        .setSubject(user._id.toHexString())
        .setIssuer(config.JWT_ISSUER)
        .setAudience(config.JWT_AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(`${config.ACCESS_TOKEN_TTL_SECONDS}s`)
        .sign(privateKey);
    },
    async verify(token: string): Promise<AccessClaims> {
      try {
        const { payload } = await jwtVerify(token, publicKey, {
          algorithms: ['RS256'],
          issuer: config.JWT_ISSUER,
          audience: config.JWT_AUDIENCE,
        });
        return { userId: payload.sub!, role: payload['role'] as Role };
      } catch {
        throw unauthorized();
      }
    },
  };
}

export type Tokens = Awaited<ReturnType<typeof createTokens>>;

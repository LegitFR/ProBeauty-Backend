import { createHash, createPublicKey, timingSafeEqual, type JsonWebKey } from 'node:crypto';

import jwt, { type JwtHeader, type JwtPayload } from 'jsonwebtoken';

import { prisma } from '@/configs/db';
import { envConfig } from '@/configs/env';

const APPLE_ISSUER = 'https://appleid.apple.com';
const APPLE_JWKS_URL = 'https://appleid.apple.com/auth/keys';
const JWKS_TTL_MS = 60 * 60 * 1000;

interface AppleJwk {
  kty: string;
  kid: string;
  use?: string;
  alg?: string;
  n: string;
  e: string;
}

export interface AppleUserInfo {
  sub: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
}

let cachedKeys: { keys: AppleJwk[]; fetchedAt: number } | null = null;

async function getAppleKeys(forceRefresh = false): Promise<AppleJwk[]> {
  if (!forceRefresh && cachedKeys && Date.now() - cachedKeys.fetchedAt < JWKS_TTL_MS) {
    return cachedKeys.keys;
  }

  const response = await fetch(APPLE_JWKS_URL);
  if (!response.ok) {
    throw new Error('Unable to fetch Apple public keys');
  }

  const body = (await response.json()) as { keys?: AppleJwk[] };
  if (!body.keys?.length) {
    throw new Error('Apple public keys response was empty');
  }

  cachedKeys = { keys: body.keys, fetchedAt: Date.now() };
  return body.keys;
}

async function findSigningKey(kid: string): Promise<AppleJwk> {
  let key = (await getAppleKeys()).find((k) => k.kid === kid);
  if (!key) {
    // Apple rotates keys; refresh once before giving up.
    key = (await getAppleKeys(true)).find((k) => k.kid === kid);
  }
  if (!key) {
    throw new Error('Apple signing key not found');
  }
  return key;
}

function isTrue(value: unknown): boolean {
  return value === true || value === 'true';
}

/**
 * Verifies a "Sign in with Apple" identity token (JWT signed by Apple).
 * When a raw nonce is supplied, the token's nonce claim must equal its SHA-256 hash.
 */
export const verifyAppleToken = async (
  identityToken: string,
  rawNonce?: string
): Promise<AppleUserInfo> => {
  const decodedHeader = jwt.decode(identityToken, { complete: true });
  const header = decodedHeader?.header as JwtHeader | undefined;
  if (!header?.kid || header.alg !== 'RS256') {
    throw new Error('Invalid Apple identity token');
  }

  const jwk = await findSigningKey(header.kid);
  const publicKey = createPublicKey({ key: jwk as unknown as JsonWebKey, format: 'jwk' });

  let payload: JwtPayload;
  try {
    payload = jwt.verify(identityToken, publicKey, {
      algorithms: ['RS256'],
      issuer: APPLE_ISSUER,
      audience: envConfig.APPLE_CLIENT_ID,
    }) as JwtPayload;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    throw new Error(`Apple token verification failed: ${message}`);
  }

  if (!payload.sub) {
    throw new Error('Subject missing from Apple token');
  }

  if (rawNonce) {
    const expected = createHash('sha256').update(rawNonce).digest('hex');
    const actual = typeof payload.nonce === 'string' ? payload.nonce : '';
    const a = Buffer.from(expected);
    const b = Buffer.from(actual);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new Error('Apple token nonce mismatch');
    }
  }

  return {
    sub: payload.sub,
    email: typeof payload.email === 'string' ? payload.email.toLowerCase() : undefined,
    emailVerified: isTrue(payload.email_verified),
  };
};

export const findOrCreateAppleUser = async (profile: AppleUserInfo, fullName?: string) => {
  const existingByApple = await prisma.user.findUnique({ where: { appleId: profile.sub } });

  if (existingByApple) {
    if (!existingByApple.isActive) {
      throw new Error('This account has been deactivated');
    }
    return prisma.user.update({
      where: { id: existingByApple.id },
      data: { lastLogin: new Date() },
    });
  }

  // Apple only includes the email on the first authorization, so a new
  // user without one cannot be created.
  if (!profile.email) {
    throw new Error('Email not provided by Apple. Remove ProBeauty from your Apple ID and retry.');
  }

  const existingByEmail = await prisma.user.findUnique({ where: { email: profile.email } });

  if (existingByEmail) {
    // Only link to an existing account when Apple vouches for the email.
    if (!profile.emailVerified) {
      throw new Error('Email not verified by Apple');
    }
    return prisma.user.update({
      where: { id: existingByEmail.id },
      data: {
        appleId: profile.sub,
        authProvider: existingByEmail.password || existingByEmail.googleId ? 'both' : 'apple',
        lastLogin: new Date(),
        isActive: true,
        otpVerified: true,
      },
    });
  }

  return prisma.user.create({
    data: {
      name: fullName?.trim() || profile.email.split('@')[0],
      email: profile.email,
      appleId: profile.sub,
      password: null,
      authProvider: 'apple',
      role: 'customer',
      isActive: true,
      otpVerified: true,
      lastLogin: new Date(),
    },
  });
};

import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';

import { prisma } from '@/configs/db';
import { envConfig } from '@/configs/env';

declare module 'express' {
  interface Request {
    user?: {
      id: string;
      role: string;
    };
  }
}

const { ACCESS_SECRET_KEY } = envConfig;

export const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

  if (!token) {
    res.status(401).json({ message: 'No token provided', code: 'NO_TOKEN' });
    return;
  }

  try {
    const decoded = jwt.verify(token, ACCESS_SECRET_KEY) as { userId: string; role: string };
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId, isActive: true },
      select: { id: true, role: true },
    });
    if (!user) {
      res.status(401).json({ message: 'User not found', code: 'USER_NOT_FOUND' });
      return;
    }
    req.user = { id: user.id, role: user.role };
    next();
  } catch (error) {
    // Provide specific error code for expired tokens so frontend can trigger refresh
    if (error instanceof jwt.TokenExpiredError) {
      res.status(401).json({
        success: false,
        message: 'Access token has expired',
        code: 'ACCESS_TOKEN_EXPIRED',
      });
      return;
    }
    res.status(401).json({
      success: false,
      message: 'Invalid Token',
      code: 'INVALID_TOKEN',
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
};

/**
 * For public routes: records who is asking, if they sent a token, and never rejects.
 * Only use it to hide content from that person, never to grant access. An expired
 * token still identifies them, so their blocked users stay hidden.
 */
export const identifyViewer = (req: Request, _res: Response, next: NextFunction): void => {
  const token = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.split(' ')[1]
    : null;

  if (token) {
    try {
      const decoded = jwt.verify(token, ACCESS_SECRET_KEY, { ignoreExpiration: true }) as {
        userId: string;
        role: string;
      };
      req.user = { id: decoded.userId, role: decoded.role };
    } catch {
      // Invalid token: treat the request as anonymous.
    }
  }
  next();
};

export const authorize =
  (roles: string[]) =>
  (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ message: 'Access denied' });
      return;
    }
    next();
  };

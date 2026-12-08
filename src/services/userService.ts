import bcrypt from 'bcryptjs';

import { prisma } from '@/configs/db';
import { sendEmailChangeOtpEmail, sendEmailChangeSuccessEmail } from '@/services/emailService';
import { AppError } from '@/utils/AppError';

export const getUserWithCommerce = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      bookings: true,
      orders: {
        include: {
          orderItems: true,
          payments: true,
        },
      },
      cart: {
        include: {
          cartItems: {
            include: {
              product: true,
            },
          },
        },
      },
      addresses: true,
    },
  });

  return user;
};

export const updateUserProfile = async (
  userId: string,
  data: {
    name?: string;
    phone?: string;
  }
) => {
  const updatedUser = await prisma.user.update({
    where: { id: userId },
    data,
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
    },
  });

  return updatedUser;
};

export const initiateEmailChange = async (userId: string, newEmail: string) => {
  const existing = await prisma.user.findUnique({
    where: { email: newEmail },
    select: { id: true },
  });

  if (existing) {
    const error = new Error('Email already in use');
    (error as Error & { status?: number }).status = 409;
    throw error;
  }

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const hashedOtp = await bcrypt.hash(otp, 10);
  const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      otp: hashedOtp,
      otpExpiresAt,
    },
    select: {
      id: true,
      name: true,
      email: true,
    },
  });

  await sendEmailChangeOtpEmail(newEmail, user.name, otp);

  return user;
};

export const confirmEmailChange = async (userId: string, newEmail: string, otp: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!user || !user.otp || !user.otpExpiresAt) {
    const error = new Error('OTP expired or invalid');
    (error as Error & { status?: number }).status = 400;
    throw error;
  }

  if (new Date() > user.otpExpiresAt) {
    const error = new Error('OTP expired or invalid');
    (error as Error & { status?: number }).status = 400;
    throw error;
  }

  const isValid = await bcrypt.compare(otp, user.otp);
  if (!isValid) {
    const error = new Error('Invalid OTP');
    (error as Error & { status?: number }).status = 400;
    throw error;
  }

  const existing = await prisma.user.findUnique({
    where: { email: newEmail },
    select: { id: true },
  });

  if (existing && existing.id !== userId) {
    const error = new Error('Email already in use');
    (error as Error & { status?: number }).status = 409;
    throw error;
  }

  const updatedUser = await prisma.$transaction(async (tx) => {
    const result = await tx.user.update({
      where: { id: userId },
      data: {
        email: newEmail,
        otp: null,
        otpExpiresAt: null,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
      },
    });

    return result;
  });

  await sendEmailChangeSuccessEmail(updatedUser.email, updatedUser.name);

  return updatedUser;
};

/**
 * Deletes a user's account (App Store guideline 5.1.1(v)).
 *
 * Personal data and user-generated content are removed. Orders, payments and
 * bookings are kept because they are needed for accounting and tax records, but
 * they are detached from any personal data by anonymising the user row.
 */
export const deleteUserAccount = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      ownedSalons: { select: { id: true }, take: 1 },
      staffProfiles: { select: { id: true }, take: 1 },
    },
  });

  if (!user) {
    throw new AppError('User not found', 404);
  }

  if (user.ownedSalons.length > 0 || user.staffProfiles.length > 0) {
    throw new AppError(
      'Salon owner and staff accounts cannot be deleted in the app. Please contact support@probeautyapp.com.',
      409
    );
  }

  await prisma.$transaction([
    prisma.booking.updateMany({
      where: {
        userId,
        startTime: { gt: new Date() },
        status: { notIn: ['CANCELLED', 'COMPLETED'] },
      },
      data: { status: 'CANCELLED' },
    }),
    prisma.deviceToken.deleteMany({ where: { userId } }),
    prisma.notification.deleteMany({ where: { userId } }),
    prisma.address.deleteMany({ where: { userId } }),
    prisma.favourite.deleteMany({ where: { userId } }),
    prisma.salonFavourite.deleteMany({ where: { userId } }),
    prisma.review.deleteMany({ where: { userId } }),
    prisma.reviewReport.deleteMany({ where: { reporterId: userId } }),
    prisma.userBlock.deleteMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] } }),
    prisma.staffReview.deleteMany({ where: { userId } }),
    prisma.cart.deleteMany({ where: { userId } }),
    prisma.user.update({
      where: { id: userId },
      data: {
        name: 'Deleted user',
        email: `deleted-${userId}@deleted.invalid`,
        phone: null,
        password: null,
        googleId: null,
        appleId: null,
        refreshToken: null,
        otp: null,
        otpExpiresAt: null,
        isActive: false,
      },
    }),
  ]);
};

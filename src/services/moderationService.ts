import type { Prisma } from '@prisma/client';

import { prisma } from '@/configs/db';
import { envConfig } from '@/configs/env';
import sendEmail from '@/services/sendEmail';
import { AppError } from '@/utils/AppError';

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const findReview = async (reviewId: string) => {
  const review = await prisma.review.findUnique({
    where: { id: reviewId },
    include: {
      user: { select: { id: true, name: true } },
      salon: { select: { name: true } },
    },
  });

  if (!review) {
    throw new AppError('Review not found', 404);
  }
  return review;
};

type ReviewWithContext = Awaited<ReturnType<typeof findReview>>;

// Moderation emails must never make the user's report or block fail.
const notifySupport = (subject: string, review: ReviewWithContext, detail: string) => {
  const rows = [
    ['Action', detail],
    ['Salon', review.salon.name],
    ['Review ID', review.id],
    ['Author', `${review.user.name} (${review.user.id})`],
    ['Rating', String(review.rating)],
    ['Comment', review.comment ?? ''],
  ];
  const html = `<p>Please review this within 24 hours.</p>${rows
    .map(([label, value]) => `<p><b>${label}:</b> ${escapeHtml(value)}</p>`)
    .join('')}`;

  sendEmail(envConfig.SUPPORT_EMAIL, subject, html).catch((error) => {
    console.error(`Moderation email failed for review ${review.id}:`, error);
  });
};

export async function reportReview(reviewId: string, reporterId: string, reason: string) {
  const review = await findReview(reviewId);

  if (review.userId === reporterId) {
    throw new AppError('You cannot report your own review', 400);
  }

  const { count } = await prisma.reviewReport.createMany({
    data: [{ reviewId, reporterId, reason }],
    skipDuplicates: true,
  });

  if (count > 0) {
    console.warn(`Review ${reviewId} reported by ${reporterId}: ${reason}`);
    notifySupport('Review reported', review, `Reported as "${reason}" by user ${reporterId}`);
  }
}

export async function blockReviewAuthor(reviewId: string, blockerId: string) {
  const review = await findReview(reviewId);

  if (review.userId === blockerId) {
    throw new AppError('You cannot block yourself', 400);
  }

  const { count } = await prisma.userBlock.createMany({
    data: [{ blockerId, blockedId: review.userId }],
    skipDuplicates: true,
  });

  if (count > 0) {
    console.warn(`User ${review.userId} blocked by ${blockerId} from review ${reviewId}`);
    notifySupport('User blocked', review, `Author blocked by user ${blockerId}`);
  }
}

/** Hides reviews the viewer reported, and everything written by people they blocked. */
export async function getHiddenReviewsFilter(viewerId: string): Promise<Prisma.ReviewWhereInput> {
  const blocks = await prisma.userBlock.findMany({
    where: { blockerId: viewerId },
    select: { blockedId: true },
  });

  return {
    userId: { notIn: blocks.map((block) => block.blockedId) },
    reports: { none: { reporterId: viewerId } },
  };
}

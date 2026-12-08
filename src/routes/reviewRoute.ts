import { Router } from 'express';

import {
  createReview,
  getReview,
  getReviewsBySalon,
  getMyReviews,
  updateReview,
  deleteReview,
  reportReview,
  blockReviewAuthor,
} from '@/controllers/reviewController';
import { authenticate, identifyViewer } from '@/middlewares/auth/authenticate';
import { validateRequest } from '@/middlewares/validateRequest';
import {
  createReviewSchema,
  updateReviewSchema,
  reviewIdParamsSchema,
  salonIdParamsSchema,
  reviewQuerySchema,
  reportReviewSchema,
} from '@/schemas/reviewSchema';

const router = Router();

/**
 * @route   POST /api/v1/reviews
 * @desc    Create a new review
 * @access  Private
 */
router.post('/', authenticate, validateRequest({ body: createReviewSchema }), createReview);

/**
 * @route   GET /api/v1/reviews/user/me
 * @desc    Get current user's reviews
 * @access  Private
 */
router.get('/user/me', authenticate, validateRequest({ query: reviewQuerySchema }), getMyReviews);

/**
 * @route   GET /api/v1/reviews/salon/:salonId
 * @desc    Get reviews by salon ID
 * @access  Public
 */
router.get(
  '/salon/:salonId',
  identifyViewer,
  validateRequest({ params: salonIdParamsSchema, query: reviewQuerySchema }),
  getReviewsBySalon
);

/**
 * @route   GET /api/v1/reviews/:id
 * @desc    Get a single review by ID
 * @access  Public
 */
router.get('/:id', validateRequest({ params: reviewIdParamsSchema }), getReview);

/**
 * @route   PATCH /api/v1/reviews/:id
 * @desc    Update a review (owner only)
 * @access  Private
 */
router.patch(
  '/:id',
  authenticate,
  validateRequest({
    params: reviewIdParamsSchema,
    body: updateReviewSchema,
  }),
  updateReview
);

/**
 * @route   DELETE /api/v1/reviews/:id
 * @desc    Delete a review (owner only)
 * @access  Private
 */
router.delete(
  '/:id',
  authenticate,
  validateRequest({ params: reviewIdParamsSchema }),
  deleteReview
);

/**
 * @route   POST /api/v1/reviews/:id/report
 * @desc    Report a review for moderation
 * @access  Private
 */
router.post(
  '/:id/report',
  authenticate,
  validateRequest({ params: reviewIdParamsSchema, body: reportReviewSchema }),
  reportReview
);

/**
 * @route   POST /api/v1/reviews/:id/block-author
 * @desc    Block the author of a review
 * @access  Private
 */
router.post(
  '/:id/block-author',
  authenticate,
  validateRequest({ params: reviewIdParamsSchema }),
  blockReviewAuthor
);

export default router;

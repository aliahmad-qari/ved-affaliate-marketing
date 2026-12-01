import rateLimit from 'express-rate-limit';

export const campaignShortLinkRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.status(429).type('html').send('Too many campaign link requests. Please try again shortly.');
  },
});

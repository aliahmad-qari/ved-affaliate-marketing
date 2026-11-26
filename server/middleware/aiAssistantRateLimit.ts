import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

function limitResponse(_req: any, res: any) {
  res.set({ 'Cache-Control': 'private, no-store, max-age=0', Pragma: 'no-cache' });
  res.status(429).json({ success: false, message: 'The assistant is receiving many requests. Please wait a moment and try again.' });
}

export const publicAssistantRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: limitResponse,
});

export const partnerAssistantIpRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: limitResponse,
});

export const partnerAssistantRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  keyGenerator: (req: any) => req.user?.partnerId ? `partner:${String(req.user.partnerId).toUpperCase()}` : ipKeyGenerator(req.ip || ''),
  standardHeaders: true,
  legacyHeaders: false,
  handler: limitResponse,
});

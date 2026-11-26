import type { Request, Response, NextFunction } from 'express';
import { getGeneralAssistantAnswer, getPartnerPrivateAssistantAnswer, getPublicAssistantAnswer } from '../services/aiAssistantService.ts';

function setPrivateResponseHeaders(res: Response) {
  res.set({ 'Cache-Control': 'private, no-store, max-age=0', Pragma: 'no-cache', Vary: 'Cookie, Authorization' });
}

function validBody(body: unknown): body is { message: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  const keys = Object.keys(body);
  return keys.length === 1 && keys[0] === 'message' && typeof (body as any).message === 'string' && (body as any).message.trim().length > 0 && (body as any).message.length <= 1200;
}

function featureDisabled(res: Response) {
  res.status(404).json({ success: false, message: 'VED AI Assistant is not enabled.' });
}

export async function postPublicAssistant(req: Request, res: Response, next: NextFunction): Promise<void> {
  setPrivateResponseHeaders(res);
  if (process.env.VED_AI_ASSISTANT_ENABLED !== 'true') { featureDisabled(res); return; }
  if (!validBody(req.body)) { res.status(400).json({ success: false, message: 'Send one question using the message field (up to 1,200 characters).' }); return; }
  try {
    const data = await getPublicAssistantAnswer(req.body.message);
    res.json({ success: true, data });
  } catch (error: any) {
    if (error?.status === 400) { res.status(400).json({ success: false, message: error.message }); return; }
    next(error);
  }
}

export async function postPartnerAssistant(req: Request, res: Response, next: NextFunction): Promise<void> {
  setPrivateResponseHeaders(res);
  if (process.env.VED_AI_ASSISTANT_ENABLED !== 'true') { featureDisabled(res); return; }
  if (!validBody(req.body)) { res.status(400).json({ success: false, message: 'Send one question using the message field (up to 1,200 characters).' }); return; }
  try {
    // Identity and referral code come only from requireAuth's current database-backed session.
    const partnerId = String(req.user?.partnerId || '').trim().toUpperCase();
    const referralCode = String(req.user?.referralCode || '').trim().toUpperCase();
    if (!partnerId || !referralCode || req.authRole !== 'PARTNER') { res.status(401).json({ success: false, message: 'Please sign in to your active partner account.' }); return; }
    const data = await getPartnerPrivateAssistantAnswer({ message: req.body.message, partnerId, referralCode, req });
    res.json({ success: true, data });
  } catch (error: any) {
    if (error?.status === 400 || error?.status === 401) { res.status(error.status).json({ success: false, message: error.message }); return; }
    next(error);
  }
}

// Public FAQ fallback is exported for focused security tests; it never receives account data.
export { getGeneralAssistantAnswer };

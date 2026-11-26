import { Router } from 'express';
import {
  getProfile,
  updateProfile,
  changePassword,
  submitKyc,
} from '../controllers/partnerController.ts';
import {
  getDashboard,
  getPartnerCampaigns,
  submitLead,
  getPartnerLeads,
  getPartnerEarnings,
  getPartnerWallet,
  requestWithdrawal,
  getPartnerReferrals,
  updateLead,
} from '../controllers/partnerDataController.ts';
import { requireAuth, requireRole } from '../middleware/authMiddleware.ts';
import notificationRoutes from './notificationRoutes.ts';
import { getPartnerReportCampaigns, downloadPartnerLeadReport } from '../controllers/partnerReportController.ts';
import { uploadPartnerProfilePhoto, removePartnerProfilePhoto } from '../controllers/partnerPhotoController.ts';
import { createPartnerSubTeamLink, listPartnerSubTeamLinks, updatePartnerSubTeamLink } from '../controllers/partnerSubTeamController.ts';
import { getPartnerMonthlyLeaderboard } from '../controllers/monthlyLeaderboardController.ts';
import multer from 'multer';
import { postPartnerAssistant } from '../controllers/aiAssistantController.ts';
import { partnerAssistantIpRateLimit, partnerAssistantRateLimit } from '../middleware/aiAssistantRateLimit.ts';

const router = Router();
const profilePhotoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1, parts: 1 } });

// Even authentication failures for the personalized assistant must never be cached.
router.use('/assistant', (_req, res, next) => { res.set({ 'Cache-Control': 'private, no-store, max-age=0', Pragma: 'no-cache', Vary: 'Cookie, Authorization' }); next(); }, partnerAssistantIpRateLimit);
// All partner routes require authentication
router.use(requireAuth, requireRole('PARTNER'));

// Milestone 3: Dashboard & Financial Endpoints
router.get('/dashboard', getDashboard);
router.post('/assistant', partnerAssistantRateLimit, postPartnerAssistant);
router.get('/campaigns', getPartnerCampaigns);
router.get('/sub-team-links', listPartnerSubTeamLinks);
router.get('/monthly-leaderboard', getPartnerMonthlyLeaderboard);
router.post('/sub-team-links', createPartnerSubTeamLink);
router.patch('/sub-team-links/:id', updatePartnerSubTeamLink);
router.post('/leads', submitLead);
router.get('/leads', getPartnerLeads);
router.get('/lead-campaigns', getPartnerReportCampaigns);
router.get('/reports/leads.csv', downloadPartnerLeadReport);
router.patch('/leads/:leadId', updateLead); // Update existing lead (works on LIVE and PAUSED campaigns)
router.get('/earnings', getPartnerEarnings);
router.get('/wallet', getPartnerWallet);
router.post('/wallet/withdraw', requestWithdrawal);
router.get('/referrals', getPartnerReferrals);
router.use('/notifications', notificationRoutes);

// Milestone 2: Profile & Security Endpoints
router.get('/profile', getProfile);
router.patch('/profile', updateProfile);
router.post('/profile/photo', profilePhotoUpload.single('photo'), uploadPartnerProfilePhoto);
router.delete('/profile/photo', removePartnerProfilePhoto);
router.post('/kyc', submitKyc);
router.patch('/password', changePassword);

export default router;

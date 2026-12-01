import { Router } from 'express';
import multer from 'multer';
import { requireAuth, requireRole } from '../middleware/authMiddleware.ts';
import {
  archiveAdminCampaign,
  createAdminCampaign,
  getAdminCampaigns,
  getAdminPartnerKyc,
  getAuditLogs,
  getBusinessSettings,
  listAdminPartners,
  listAdminReferrals,
  listAdminSupportTickets,
  updateAdminCampaign,
  updateAdminPartner,
  updateAdminPartnerPayoutSettings,
  updateAdminSupportTicket,
  updateBusinessSettings,
  uploadCampaignLogo,
} from '../controllers/adminController.ts';
import { adjustAdminLeadPayout, getAdminDashboard, listAdminLeads, markAdminLeadPaid, reviewAdminLead } from '../controllers/adminLeadController.ts';
import { listWithdrawals, updateWithdrawal } from '../controllers/adminWithdrawalController.ts';
import { sendAdminNotification, listAdminAnnouncements, saveAdminAnnouncement, listAdminNotifications } from '../controllers/adminCommunicationController.ts';
import { exportAdminCampaignWorkbook, exportAdminReport } from '../controllers/adminReportController.ts';
import { updateEnquiryProcess } from '../controllers/adminEnquiryController.ts';
import { getLeadCampaignOptions, getPartnerLeadLedger, getAdminLeadDetail } from '../controllers/adminPartnerLedgerController.ts';
import { reverseLeadApproval, getPartnerBalanceAdjustments } from '../controllers/adminReversalController.ts';
import {
  approveMonthlyReward, approveMonthlyRewardPolicy, generateMonthlyRewards,
  getAdminMonthlyLeaderboard, saveMonthlyRewardPolicy, updateMonthlyRewardPayment,
} from '../controllers/monthlyLeaderboardController.ts';
import { confirmAdvertiserReceipt, rejectPercentagePayoutEvidence, submitPercentagePayoutEvidence, verifyPercentagePayoutEvidence } from '../controllers/percentagePayoutController.ts';
import { requirePercentagePayoutReadiness } from '../middleware/percentagePayoutReadiness.ts';
import { exportAdminClickReport } from '../controllers/adminClickReportController.ts';
import { confirmInitialCampaignAnnouncement, getInitialCampaignAnnouncementPreview, getInitialCampaignAnnouncementStatus, retryCampaignAnnouncementFailures } from '../controllers/campaignAnnouncementController.ts';

const router = Router();
const logoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter(_req, file, callback) {
    callback(null, ['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype));
  },
});

router.use(requireAuth, requireRole('ADMIN'));
router.get('/dashboard', getAdminDashboard);
router.get('/campaigns', getAdminCampaigns);
router.post('/campaigns', createAdminCampaign);
router.patch('/campaigns/:id', updateAdminCampaign);
router.get('/campaign-email/initial/preview', getInitialCampaignAnnouncementPreview);
router.get('/campaign-email/initial', getInitialCampaignAnnouncementStatus);
router.post('/campaign-email/initial', confirmInitialCampaignAnnouncement);
router.post('/campaign-email-events/:eventId/retry', retryCampaignAnnouncementFailures);
router.delete('/campaigns/:id', archiveAdminCampaign);
router.post('/campaigns/:id/logo', logoUpload.single('logo'), uploadCampaignLogo);
router.get('/partners', listAdminPartners);
router.get('/referrals', listAdminReferrals);
router.get('/monthly-leaderboard', getAdminMonthlyLeaderboard);
router.put('/monthly-leaderboard/reward-policy', saveMonthlyRewardPolicy);
router.post('/monthly-leaderboard/reward-policy/client-approval', approveMonthlyRewardPolicy);
router.post('/monthly-leaderboard/rewards/generate', generateMonthlyRewards);
router.post('/monthly-leaderboard/rewards/:id/approve', approveMonthlyReward);
router.patch('/monthly-leaderboard/rewards/:id/payment', updateMonthlyRewardPayment);
router.get('/partners/:id/kyc', getAdminPartnerKyc);
router.get('/partners/:id/leads', getPartnerLeadLedger);
router.get('/partners/:id/balance-adjustments', getPartnerBalanceAdjustments);
router.patch('/partners/:id', updateAdminPartner);
router.patch('/partners/:id/payout-settings', updateAdminPartnerPayoutSettings);
router.get('/leads', listAdminLeads);
router.get('/lead-campaigns', getLeadCampaignOptions);
router.get('/leads/:id', getAdminLeadDetail);
router.patch('/leads/:id/process', updateEnquiryProcess);
router.patch('/leads/:id/review', reviewAdminLead);
router.patch('/leads/:id/reverse-approval', reverseLeadApproval);
router.patch('/leads/:id/payout', adjustAdminLeadPayout);
router.patch('/leads/:id/paid', markAdminLeadPaid);
router.patch('/leads/:id/percentage-payout/evidence', requirePercentagePayoutReadiness, submitPercentagePayoutEvidence);
router.patch('/leads/:id/percentage-payout/verify', requirePercentagePayoutReadiness, verifyPercentagePayoutEvidence);
router.patch('/leads/:id/percentage-payout/reject', requirePercentagePayoutReadiness, rejectPercentagePayoutEvidence);
router.patch('/leads/:id/percentage-payout/confirm-receipt', requirePercentagePayoutReadiness, confirmAdvertiserReceipt);
router.get('/withdrawals', listWithdrawals);
router.patch('/withdrawals/:id', updateWithdrawal);
router.get('/settings', getBusinessSettings);
router.patch('/settings', updateBusinessSettings);
router.get('/support', listAdminSupportTickets);
router.patch('/support/:id', updateAdminSupportTicket);
router.get('/audit', getAuditLogs);
router.get('/reports/campaign-report.xlsx', exportAdminCampaignWorkbook);
router.get('/reports/clicks.csv', (req, res, next) => exportAdminClickReport(req, res, next, 'csv'));
router.get('/reports/clicks.xlsx', (req, res, next) => exportAdminClickReport(req, res, next, 'xlsx'));
router.get('/reports/:type.csv', exportAdminReport);
router.get('/announcements', listAdminAnnouncements);
router.post('/announcements', saveAdminAnnouncement);
router.patch('/announcements/:id', saveAdminAnnouncement);
router.get('/notifications', listAdminNotifications);
router.post('/notifications', sendAdminNotification);

export default router;

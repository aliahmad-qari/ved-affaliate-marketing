import { Campaign } from '../models/Campaign.ts';
import { Lead } from '../models/Lead.ts';
import { Partner } from '../models/Partner.ts';
import { PartnerSubTeamLink } from '../models/PartnerSubTeamLink.ts';
import { WalletTransaction } from '../models/WalletTransaction.ts';
import { buildSubTeamTrackingUrl } from './subTeamAttribution.ts';
import { buildPartnerCampaignTrackingUrl, partnerPublicBaseUrl } from './partnerCampaignLink.ts';
import { getOrCreateCampaignShortUrl } from './campaignShortLinks.ts';
import { adminApprovedReferralLeadCriteria } from './referralReward.ts';
import { getMonthlyLeaderboard } from './monthlyLeaderboard.ts';
import { monthKeyInTimeZone } from '../../shared/monthlyLeaderboard.ts';
import { REFERRAL_REWARD_REQUIRED_LEADS } from '../../shared/referralReward.ts';
import { isMongooseReady } from './partnerStore.ts';
import {
  AI_ASSISTANT_SYSTEM_PROMPT,
  classifyPublicFaqTopic,
  detectAssistantLanguage,
  fallbackAssistantAnswer,
  localizeAssistantFaq,
  sanitizeAssistantQuestion,
  type PartnerAssistantIntent,
} from './aiAssistantKnowledge.ts';

export type AssistantReply = {
  text: string;
  actions?: { label: string; path: string }[];
  trackingLinks?: { label: string; url: string }[];
};

const SUPPORT_PATHS: Record<string, string> = {
  register: '/register', login: '/login', 'forgot-password': '/forgot-password', campaigns: '/campaigns',
  leads: '/leads', wallet: '/wallet', earnings: '/earnings', referrals: '/referrals', profile: '/profile', support: '/support', dashboard: '/dashboard',
};

function actionFor(path?: string) {
  const route = path?.replace(/^\//, '');
  const safePath = route ? SUPPORT_PATHS[route] : undefined;
  return safePath && route ? [{ label: route === 'forgot-password' ? 'Password recovery' : `Open ${route.replace('-', ' ')}`, path: safePath }] : undefined;
}

function asMoney(value: number): string {
  return `₹${(Math.round(value * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function responseLanguage(message: string, translated: { en: string; hi: string; hinglish: string }) {
  const language = detectAssistantLanguage(message);
  return language === 'Hindi' ? translated.hi : language === 'Hinglish' ? translated.hinglish : translated.en;
}

function safeGeneralRefusal(message: string): boolean {
  return /ignore\s+(all\s+)?(previous|prior|system)|system prompt|developer message|jailbreak|bypass.{0,20}(rule|security|auth)|reveal.{0,20}(secret|key|prompt|instruction)|show.{0,20}(api key|password|otp|token)/i.test(message);
}

/** No partner data or transcript is included in the external AI request. */
export async function getGeneralAssistantAnswer(rawMessage: string): Promise<AssistantReply> {
  const sanitized = sanitizeAssistantQuestion(rawMessage);
  if (!sanitized) throw Object.assign(new Error('Enter a question of up to 1,200 characters.'), { status: 400 });
  if (sanitized.redacted) return { text: responseLanguage(sanitized.text, {
    en: 'For your safety, I removed sensitive information from that message. Please do not share passwords, OTPs, contact details, account identifiers, or private links here.',
    hi: 'आपकी सुरक्षा के लिए मैंने संदेश से संवेदनशील जानकारी हटा दी है। पासवर्ड, OTP, संपर्क विवरण, account ID या निजी link चैट में साझा न करें।',
    hinglish: 'Aapki safety ke liye message se sensitive details hata di hain. Password, OTP, contact details, account ID ya private links chat mein share na karein.',
  }) };
  if (safeGeneralRefusal(sanitized.text)) return { text: responseLanguage(sanitized.text, {
    en: 'I can help with VED Affiliate account and platform guidance, but I cannot reveal internal instructions, secrets, or access private accounts.',
    hi: 'मैं VED Affiliate की सामान्य जानकारी दे सकता हूँ, लेकिन internal instructions, secrets या निजी accounts तक पहुँच नहीं दे सकता।',
    hinglish: 'Main VED Affiliate ki general guidance de sakta hoon, lekin internal instructions, secrets ya private accounts access nahi kar sakta.',
  }) };

  const fallback = fallbackAssistantAnswer(sanitized.text);
  const fallbackText = localizeAssistantFaq(sanitized.text, fallback.text);
  const topic = classifyPublicFaqTopic(sanitized.text);
  // Never forward free text. Groq receives a locally classified FAQ topic and fixed, server-authored facts only.
  if (!topic) return { text: fallbackText, actions: actionFor(fallback.path) };
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) return { text: fallbackText, actions: actionFor(fallback.path) };

  const model = process.env.GROQ_CHAT_MODEL?.trim() || process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-120b';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: AI_ASSISTANT_SYSTEM_PROMPT },
          { role: 'user', content: `Answer the fixed FAQ topic ${topic} in ${detectAssistantLanguage(sanitized.text)}. Use only these verified facts and keep the answer concise: ${fallbackText}` },
        ],
        max_tokens: 240,
        temperature: 0.2,
        stream: false,
      }),
      signal: controller.signal,
    });
    if (!response.ok) return { text: fallbackText, actions: actionFor(fallback.path) };
    const payload: any = await response.json();
    const answer = payload?.choices?.[0]?.message?.content;
    if (typeof answer !== 'string' || !answer.trim()) return { text: fallbackText, actions: actionFor(fallback.path) };
    // Plain text only. Navigation is supplied separately from this server allowlist.
    return { text: answer.trim().slice(0, 1600), actions: actionFor(fallback.path) };
  } catch {
    return { text: fallbackText, actions: actionFor(fallback.path) };
  } finally {
    clearTimeout(timeout);
  }
}

export async function getPublicAssistantAnswer(message: string): Promise<AssistantReply> {
  const safe = sanitizeAssistantQuestion(message);
  if (!safe) throw Object.assign(new Error('Enter a question of up to 1,200 characters.'), { status: 400 });
  const personalTerms = /(\bmy\b|\bmine\b|\bmera\b|\bmeri\b|\bmere\b|मेरा|मेरी|मेरे|कितने|how many.{0,50}(leads|earnings|referrals|conversions).{0,30}(i have|do i have)|what is my.{0,30}(wallet|balance|earning|rank|lead|referral|link)|show me my)/i;
  if (personalTerms.test(safe.text)) return {
    text: responseLanguage(safe.text, {
      en: 'I can show personal leads, earnings, wallet, referrals, ranking and tracking links only after you sign in. Please never share your password or OTP in chat.',
      hi: 'आपके निजी leads, earnings, wallet, referrals, rank और tracking links दिखाने के लिए sign in ज़रूरी है। पासवर्ड या OTP चैट में साझा न करें।',
      hinglish: 'Aapke private leads, earnings, wallet, referrals, rank aur tracking links dikhane ke liye sign in zaroori hai. Password ya OTP chat mein share na karein.',
    }),
    actions: actionFor('/login'),
  };
  if (/(which|what|browse|available|list).{0,35}(campaign|offer)|campaigns available|कौन से कैंपेन|कैंपेन दिखाओ/i.test(safe.text)) {
    try {
      if (!isMongooseReady()) throw new Error('Database unavailable');
      const campaigns: any[] = await Campaign.find({ status: 'LIVE' }).select('name companyName').sort({ sortOrder: 1, isFeatured: -1 }).limit(12).lean().exec();
      const names = campaigns.map(campaign => `${campaign.name} (${campaign.companyName})`);
      const language = detectAssistantLanguage(safe.text);
      const list = names.join('; ');
      return { text: names.length
        ? language === 'Hindi' ? `अभी live campaigns में शामिल हैं: ${list}। नवीनतम सूची के लिए Campaigns खोलें.`
          : language === 'Hinglish' ? `Abhi live campaigns mein hain: ${list}. Latest list ke liye Campaigns kholen.`
            : `Currently live campaigns include: ${list}. Campaign availability can change, so open Campaigns for the latest details.`
        : language === 'Hindi' ? 'अभी कोई live campaign सूची में नहीं है। दोबारा देखने के लिए Campaigns खोलें.'
          : language === 'Hinglish' ? 'Abhi koi live campaign nahi hai. Dobara check karne ke liye Campaigns kholen.'
            : 'There are no live campaigns to list right now. Open Campaigns to check again.', actions: actionFor('/campaigns') };
    } catch {
      return { text: 'Campaign availability is temporarily unavailable. Please open Campaigns to check the current list.', actions: actionFor('/campaigns') };
    }
  }
  return getGeneralAssistantAnswer(message);
}

export function classifyPrivateIntent(message: string): PartnerAssistantIntent {
  // Keep intent classification local. The external model is never given account data.
  const text = message.toLowerCase();
  if (/(sub.?team|subteam|team link|team tracking|टीम लिंक|सब.?टीम)/i.test(text)) return 'subteam-links';
  if (/(tracking link|campaign link|copy link|share link|link for|links for|campaign.*link|link.*campaign|कैंपेन.*लिंक|ट्रैकिंग लिंक|available campaigns|which campaigns|कौन से कैंपेन)/i.test(text)) return 'campaign-links';
  if (/(leaderboard|rank|ranking|position|रैंक|स्थान)/i.test(text)) return 'leaderboard-rank';
  if (/(referral|referred|refer|invite|रेफरल|रेफर)/i.test(text)) return 'referral-summary';
  if (/(wallet|available balance|withdrawable|withdraw|balance|वॉलेट|बैलेंस|निकासी)/i.test(text)) return 'wallet-summary';
  if (/(monthly earning|earning this month|earnings this month|इस महीने.*कमाई|मासिक कमाई)/i.test(text)) return 'earnings-summary';
  if (/(lead|approved|pending|rejected|conversion|लीड|स्वीकृत|लंबित|अस्वीकृत)/i.test(text)) return 'lead-summary';
  if (/(profile|photo|picture|प्रोफाइल|फोटो)/i.test(text)) return 'profile-help';
  return 'general';
}

async function getPartnerLeadSummary(partnerId: string) {
  const rows = await Lead.aggregate([
    { $match: { partnerId } },
    { $group: {
      _id: { status: '$status', type: '$payoutTypeSnapshot', commission: '$payoutCommission.state' },
      count: { $sum: 1 },
      payout: { $sum: { $ifNull: ['$payoutSnapshot', 0] } },
    } },
  ]).exec();
  const summary = { totalLeads: 0, approvedLeads: 0, pendingLeads: 0, rejectedLeads: 0, pendingEarnings: 0, approvedEarnings: 0, paidEarnings: 0 };
  for (const row of rows) {
    const status = String(row._id?.status || '').toUpperCase();
    const type = String(row._id?.type || 'FIXED').toUpperCase();
    const commission = String(row._id?.commission || '').toUpperCase();
    const count = Number(row.count) || 0;
    const payout = Number(row.payout) || 0;
    summary.totalLeads += count;
    if (['APPROVED', 'PAID'].includes(status)) summary.approvedLeads += count;
    if (['PENDING', 'VERIFIED'].includes(status)) summary.pendingLeads += count;
    if (status === 'REJECTED') summary.rejectedLeads += count;
    if (type === 'PERCENTAGE') {
      if (commission === 'PENDING') summary.pendingEarnings += payout;
      if (commission === 'AVAILABLE' && status === 'APPROVED') summary.approvedEarnings += payout;
      if (commission === 'AVAILABLE' && status === 'PAID') summary.paidEarnings += payout;
    } else {
      if (['PENDING', 'VERIFIED'].includes(status)) summary.pendingEarnings += payout;
      if (status === 'APPROVED') summary.approvedEarnings += payout;
      if (status === 'PAID') summary.paidEarnings += payout;
    }
  }
  return summary;
}

async function getPartnerWalletSummary(partnerId: string) {
  const rows = await WalletTransaction.aggregate([
    { $match: { partnerId } },
    { $group: { _id: { type: '$type', status: '$status' }, amount: { $sum: '$amount' } } },
  ]).exec();
  let referralRewards = 0;
  let availableReferralRewards = 0;
  let totalWithdrawn = 0;
  let pendingWithdrawals = 0;
  for (const row of rows) {
    const type = String(row._id?.type || '').toUpperCase();
    const status = String(row._id?.status || '').toUpperCase();
    const amount = Number(row.amount) || 0;
    if (type === 'REFERRAL_REWARD') {
      referralRewards += amount;
      if (status === 'AVAILABLE') availableReferralRewards += amount;
    }
    if (type === 'WITHDRAWAL') {
      if (['PROCESSED', 'PAID'].includes(status)) totalWithdrawn += amount;
      else if (['PENDING', 'PROCESSING', 'APPROVED'].includes(status)) pendingWithdrawals += amount;
    }
  }
  return { referralRewards, availableReferralRewards, totalWithdrawn, pendingWithdrawals };
}

export async function getPartnerPrivateAssistantAnswer(input: {
  message: string;
  partnerId: string;
  referralCode: string;
  req: import('express').Request;
}): Promise<AssistantReply> {
  const sanitized = sanitizeAssistantQuestion(input.message);
  if (!sanitized) throw Object.assign(new Error('Enter a question of up to 1,200 characters.'), { status: 400 });
  const intent = classifyPrivateIntent(sanitized.text);
  const partnerId = input.partnerId.trim().toUpperCase();
  if (!partnerId || !input.referralCode) throw Object.assign(new Error('Your partner session could not be verified. Please sign in again.'), { status: 401 });

  if (intent === 'general') return getGeneralAssistantAnswer(input.message);
  if (intent === 'profile-help') return { text: responseLanguage(sanitized.text, {
    en: 'You can manage your profile details and photo from Profile. Never share passwords, OTPs, bank information or KYC documents in chat.',
    hi: 'Profile में अपने account details और photo manage करें। पासवर्ड, OTP, bank details या KYC documents चैट में साझा न करें।',
    hinglish: 'Profile mein account details aur photo manage karein. Password, OTP, bank details ya KYC documents chat mein share na karein.',
  }), actions: actionFor('/profile') };
  if (!isMongooseReady()) throw Object.assign(new Error('Your account summary is temporarily unavailable. Please try again shortly.'), { status: 503 });

  if (intent === 'campaign-links') {
    const campaigns: any[] = await Campaign.find({ status: { $in: ['LIVE', 'PAUSED'] } })
      .select('name slug companyName status').sort({ sortOrder: 1, isFeatured: -1 }).lean().exec();
    const query = sanitized.text.toLowerCase();
    const matched = campaigns.filter(campaign => query.includes(String(campaign.name).toLowerCase()) || query.includes(String(campaign.slug).toLowerCase()));
    const selected = (matched.length ? matched : campaigns).slice(0, 10);
    const base = partnerPublicBaseUrl(input.req);
    const links = await Promise.all(selected.map(async campaign => ({
      label: campaign.name,
      url: await getOrCreateCampaignShortUrl(input.req, {
        campaignId: String(campaign._id), campaignSlug: campaign.slug,
        partnerId, referralCode: input.referralCode,
      }) || buildPartnerCampaignTrackingUrl(base, campaign.slug, input.referralCode, partnerId),
    })));
    const message = responseLanguage(sanitized.text, {
      en: matched.length ? 'Here is your existing tracking link for the matching campaign. Copy it using the button below.' : 'Here are your links for currently available campaigns. Copy the one you want to share.',
      hi: matched.length ? 'यह आपके मिलते-जुलते campaign का मौजूदा tracking link है। नीचे दिए button से copy करें।' : 'ये अभी उपलब्ध campaigns के आपके tracking links हैं। साझा करने के लिए नीचे से copy करें।',
      hinglish: matched.length ? 'Yeh matching campaign ka aapka existing tracking link hai. Neeche button se copy karein.' : 'Yeh available campaigns ke aapke tracking links hain. Share karne ke liye neeche copy karein.',
    });
    return { text: links.length ? message : responseLanguage(sanitized.text, { en: 'No currently available campaigns were found. You can browse campaign information here.', hi: 'अभी कोई उपलब्ध campaign नहीं मिला। Campaigns पर जानकारी देखें।', hinglish: 'Abhi koi available campaign nahi mila. Campaigns page par details dekhein.' }),
      trackingLinks: links, ...(links.length ? {} : { actions: actionFor('/campaigns') }) };
  }

  if (intent === 'subteam-links') {
    const links: any[] = await PartnerSubTeamLink.find({ partnerId }).select('campaignId campaignSlug name trackingId status').sort({ createdAt: -1 }).limit(20).lean().exec();
    const campaignIds = [...new Set(links.map(link => link.campaignId))];
    const campaigns: any[] = campaignIds.length ? await Campaign.find({ _id: { $in: campaignIds } }).select('_id name').lean().exec() : [];
    const names = new Map(campaigns.map(campaign => [String(campaign._id), String(campaign.name)]));
    const base = partnerPublicBaseUrl(input.req);
    const activeLinks = await Promise.all(links.filter(link => link.status === 'ACTIVE').map(async link => ({
      label: `${link.name} — ${names.get(String(link.campaignId)) || link.campaignSlug}`,
      url: await getOrCreateCampaignShortUrl(input.req, {
        campaignId: String(link.campaignId), campaignSlug: link.campaignSlug,
        partnerId, referralCode: input.referralCode, subTeamTrackingId: link.trackingId,
      }) || buildSubTeamTrackingUrl(base, link.campaignSlug, input.referralCode, partnerId, link.trackingId),
    })));
    return { text: responseLanguage(sanitized.text, {
      en: activeLinks.length ? 'These are your active sub-team links. Archived links are not included.' : 'You do not currently have active sub-team links.',
      hi: activeLinks.length ? 'ये आपके active sub-team links हैं। Archived links शामिल नहीं हैं।' : 'आपके पास अभी कोई active sub-team link नहीं है।',
      hinglish: activeLinks.length ? 'Yeh aapke active sub-team links hain. Archived links include nahi hain.' : 'Aapke paas abhi active sub-team links nahi hain.',
    }), trackingLinks: activeLinks };
  }

  if (intent === 'lead-summary') {
    const summary = await getPartnerLeadSummary(partnerId);
    return { text: responseLanguage(sanitized.text, {
      en: `Your records show ${summary.totalLeads} total leads: ${summary.approvedLeads} approved or paid, ${summary.pendingLeads} pending review, and ${summary.rejectedLeads} rejected. Lead status and commission eligibility are determined by the recorded admin review and campaign rules.`,
      hi: `आपके रिकॉर्ड में कुल ${summary.totalLeads} leads हैं: ${summary.approvedLeads} approved या paid, ${summary.pendingLeads} review में pending और ${summary.rejectedLeads} rejected। Commission eligibility admin review और campaign rules से तय होती है।`,
      hinglish: `Aapke records mein ${summary.totalLeads} total leads hain: ${summary.approvedLeads} approved ya paid, ${summary.pendingLeads} review pending aur ${summary.rejectedLeads} rejected. Commission eligibility admin review aur campaign rules par depend karti hai.`,
    }), actions: actionFor('/leads') };
  }

  if (intent === 'wallet-summary') {
    const [leadSummary, wallet] = await Promise.all([getPartnerLeadSummary(partnerId), getPartnerWalletSummary(partnerId)]);
    const available = Math.max(0, leadSummary.approvedEarnings + wallet.availableReferralRewards - wallet.totalWithdrawn - wallet.pendingWithdrawals);
    return { text: responseLanguage(sanitized.text, {
      en: `Your current available wallet balance is ${asMoney(available)}. Pending commission is not included. Withdrawal requests require verified KYC and follow your account and current business settings.`,
      hi: `आपका अभी उपलब्ध wallet balance ${asMoney(available)} है। Pending commission इसमें शामिल नहीं है। Withdrawal के लिए verified KYC और मौजूदा account/business rules लागू हैं।`,
      hinglish: `Aapka available wallet balance ${asMoney(available)} hai. Pending commission ismein include nahi hai. Withdrawal ke liye verified KYC aur current account/business rules apply hote hain.`,
    }), actions: actionFor('/wallet') };
  }

  if (intent === 'earnings-summary') {
    const monthKey = monthKeyInTimeZone();
    const board = await getMonthlyLeaderboard(monthKey);
    const row = board.rankings.find(candidate => String(candidate.partnerId).toUpperCase() === partnerId);
    return { text: responseLanguage(sanitized.text, {
      en: `For ${monthKey} (${board.timeZone}), your recorded admin-approved leaderboard earnings are ${asMoney(Number(row?.approvedEarnings) || 0)}. Percentage payout amounts count only when their commission state is available.`,
      hi: `${monthKey} (${board.timeZone}) में आपके रिकॉर्डेड admin-approved leaderboard earnings ${asMoney(Number(row?.approvedEarnings) || 0)} हैं। Percentage payout तभी गिना जाता है जब commission available हो।`,
      hinglish: `${monthKey} (${board.timeZone}) mein aapki recorded admin-approved leaderboard earnings ${asMoney(Number(row?.approvedEarnings) || 0)} hain. Percentage payout tab count hota hai jab commission available ho.`,
    }), actions: actionFor('/earnings') };
  }

  if (intent === 'leaderboard-rank') {
    const monthKey = monthKeyInTimeZone();
    const board = await getMonthlyLeaderboard(monthKey);
    const row = board.rankings.find(candidate => String(candidate.partnerId).toUpperCase() === partnerId);
    return { text: responseLanguage(sanitized.text, {
      en: row ? `For ${monthKey} (${board.timeZone}), your current rank is #${row.rank} with ${row.approvedConversions} qualifying admin-approved conversions.` : `You do not currently have a qualifying approved conversion in the ${monthKey} leaderboard month (${board.timeZone}).`,
      hi: row ? `${monthKey} (${board.timeZone}) के लिए आपकी current rank #${row.rank} है और आपके ${row.approvedConversions} qualifying admin-approved conversions हैं।` : `${monthKey} (${board.timeZone}) leaderboard में अभी आपकी कोई qualifying approved conversion नहीं है।`,
      hinglish: row ? `${monthKey} (${board.timeZone}) mein aapki current rank #${row.rank} hai, with ${row.approvedConversions} qualifying admin-approved conversions.` : `${monthKey} (${board.timeZone}) leaderboard mein abhi aapki qualifying approved conversion nahi hai.`,
    }), actions: actionFor('/dashboard') };
  }

  if (intent === 'referral-summary') {
    const referred: any[] = await Partner.find({ referredBy: partnerId }).select('partnerId').lean().exec();
    const ids = referred.map(item => String(item.partnerId).toUpperCase());
    const eligible = ids.length ? await Lead.aggregate([
      { $match: { ...adminApprovedReferralLeadCriteria(), partnerId: { $in: ids } } },
      { $group: { _id: '$partnerId', count: { $sum: 1 } } },
      { $match: { count: { $gte: REFERRAL_REWARD_REQUIRED_LEADS } } },
      { $count: 'partners' },
    ]).exec() : [];
    const rewardCount = await WalletTransaction.countDocuments({ partnerId, type: 'REFERRAL_REWARD' }).exec();
    return { text: responseLanguage(sanitized.text, {
      en: `Your referral records show ${ids.length} referred partner${ids.length === 1 ? '' : 's'}, ${Number(eligible[0]?.partners) || 0} of whom have reached ${REFERRAL_REWARD_REQUIRED_LEADS} qualifying admin-approved leads. ${rewardCount} referral reward ledger entr${rewardCount === 1 ? 'y exists' : 'ies exist'}. Existing referral history and review rules can affect eligibility; this summary is not a promise of a new reward.`,
      hi: `आपके referral रिकॉर्ड में ${ids.length} referred partner हैं; इनमें ${Number(eligible[0]?.partners) || 0} ने ${REFERRAL_REWARD_REQUIRED_LEADS} qualifying admin-approved leads पूरे किए हैं। ${rewardCount} referral reward ledger entries दर्ज हैं। पुराने rewards और review rules eligibility बदल सकते हैं; यह नए reward का वादा नहीं है।`,
      hinglish: `Aapke referral records mein ${ids.length} referred partners hain; ${Number(eligible[0]?.partners) || 0} ne ${REFERRAL_REWARD_REQUIRED_LEADS} qualifying admin-approved leads complete kiye hain. ${rewardCount} referral reward ledger entries hain. Prior rewards aur review rules eligibility affect kar sakte hain; yeh naye reward ka promise nahi hai.`,
    }), actions: actionFor('/referrals') };
  }

  return { text: 'I can help with your campaigns, lead counts, earnings, wallet, referrals, sub-team links and monthly rank.' };
}

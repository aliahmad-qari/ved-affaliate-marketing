import type { AssistantAction, AssistantTrackingLink } from '../../services/aiAssistantApi.ts';

const SAFE_ROUTES = new Set(['/', '/register', '/login', '/forgot-password', '/campaigns', '/leads', '/wallet', '/earnings', '/referrals', '/profile', '/support', '/dashboard']);

export function validateAssistantAction(action: AssistantAction): AssistantAction | null {
  return action && SAFE_ROUTES.has(action.path) && typeof action.label === 'string' && action.label.length <= 60 ? action : null;
}

export function validateAssistantTrackingLink(link: AssistantTrackingLink, currentOrigin: string, development = false): AssistantTrackingLink | null {
  if (!link || typeof link.label !== 'string' || link.label.length > 180 || typeof link.url !== 'string') return null;
  try {
    const url = new URL(link.url);
    const current = new URL(currentOrigin);
    const officialHost = ['vedaffiliatepvtltd.com', 'www.vedaffiliatepvtltd.com'].includes(url.hostname.toLowerCase());
    const sameHost = url.hostname.toLowerCase() === current.hostname.toLowerCase();
    const localDev = ['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol === 'http:';
    const safeProtocol = url.protocol === 'https:' || (localDev && development);
    const safeShortLink = /^\/c\/[A-Za-z0-9_-]{16}$/.test(url.pathname) && url.search === '' && url.hash === '';
    const safeLongLink = /^\/campaigns\/[A-Za-z0-9%_-]+$/.test(url.pathname)
      && Boolean(url.searchParams.get('ref')) && Boolean(url.searchParams.get('pid'));
    if (!safeProtocol || (!sameHost && !officialHost) || (!safeShortLink && !safeLongLink)) return null;
    return { label: link.label, url: url.toString() };
  } catch { return null; }
}

export function validateAssistantTrackingLinks(links: unknown, currentOrigin: string, development = false): AssistantTrackingLink[] {
  if (!Array.isArray(links)) return [];
  return links.map(link => validateAssistantTrackingLink(link, currentOrigin, development))
    .filter((link): link is AssistantTrackingLink => Boolean(link));
}

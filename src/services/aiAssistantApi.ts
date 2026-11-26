import { getInMemoryToken } from './authApi.ts';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

export type AssistantAction = { label: string; path: string };
export type AssistantTrackingLink = { label: string; url: string };
export type AssistantReply = { text: string; actions?: AssistantAction[]; trackingLinks?: AssistantTrackingLink[] };

export async function sendAssistantMessage(message: string, authenticatedPartner: boolean, signal: AbortSignal): Promise<AssistantReply> {
  const headers = new Headers({ Accept: 'application/json', 'Content-Type': 'application/json' });
  const token = getInMemoryToken();
  if (authenticatedPartner && token) headers.set('Authorization', `Bearer ${token}`);
  const endpoint = authenticatedPartner ? '/api/partner/assistant' : '/api/public/support/assistant';
  const response = await fetch(`${API_BASE}${endpoint}`, {
    method: 'POST', headers, credentials: 'include', signal,
    cache: 'no-store', body: JSON.stringify({ message }),
  });
  const result: any = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error: any = new Error(result.message || 'The assistant could not respond. Please try again.');
    error.status = response.status;
    throw error;
  }
  if (!result?.success || typeof result.data?.text !== 'string') throw new Error('The assistant returned an invalid response. Please try again.');
  return result.data as AssistantReply;
}

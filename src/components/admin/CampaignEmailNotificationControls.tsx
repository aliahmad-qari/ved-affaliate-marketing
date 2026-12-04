import React, { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../../services/adminApi.ts';

type Preview = {
  enabled: boolean; storageReady: boolean; eligibleRecipientCount: number;
  confirmationKey: string;
  dailyUsage: { day: string; used: number; limit: number; remaining: number };
  events: Array<{ _id: string; state: string; counts: { sent: number; pending: number; processing: number; failed: number; skipped: number; unknown: number } }>;
  approvalDigest: string;
  existingEvent: { _id: string; state: string; counts: { sent: number; pending: number; processing: number; failed: number; skipped: number; unknown: number } } | null;
  preview: { subject: string; htmlContent: string; textContent: string; campaignCount: number; campaigns: Array<{ name: string; companyName: string; campaignType: string }>; payoutNote: string };
};

export const CampaignEmailNotificationControls: React.FC = () => {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [status, setStatus] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const refreshStatus = useCallback(async () => {
    try { const response = await adminApi.get('/admin/campaign-email/initial'); setStatus(response.data || null); }
    catch { /* Notification status cannot affect campaign management. */ }
  }, []);
  useEffect(() => { void refreshStatus(); }, [refreshStatus]);
  useEffect(() => {
    const processing = Boolean((status?.event && status.event.state !== 'COMPLETE') || status?.events?.some((event: any) => event.state !== 'COMPLETE'));
    const timer = window.setInterval(() => { void refreshStatus(); }, processing ? 15_000 : 60_000);
    return () => window.clearInterval(timer);
  }, [status?.event?._id, status?.event?.state, status?.events, refreshStatus]);

  const openPreview = async () => {
    setBusy(true); setError(''); setNotice('');
    try { const response = await adminApi.get('/admin/campaign-email/initial/preview'); setPreview(response.data); }
    catch (caught: any) { setError(caught?.message || 'Could not load the recipient preview.'); }
    finally { setBusy(false); }
  };
  const queue = async () => {
    if (!preview || !window.confirm(`Queue a combined current-live-campaign email for ${preview.eligibleRecipientCount} eligible partners? This uses one of today's two admin-confirmed announcements.`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await adminApi.post('/admin/campaign-email/initial', { confirm: true, approvalDigest: preview.approvalDigest, confirmationKey: preview.confirmationKey });
      setNotice(response.data?.data?.alreadyExists ? 'This confirmation was already accepted; it did not use another daily opportunity.' : 'Combined announcement queued. Delivery will run in the background.');
      setPreview(null); await refreshStatus();
    } catch (caught: any) { setError(caught?.message || 'The announcement could not be queued.'); await refreshStatus(); }
    finally { setBusy(false); }
  };
  const retryFailed = async () => {
    const eventId = status?.event?._id;
    return retryEvent(eventId);
  };
  const retryEvent = async (eventId?: string) => {
    if (!eventId || !window.confirm('Retry failed recipients only? Sent and ambiguous deliveries will not be resent.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await adminApi.post(`/admin/campaign-email-events/${eventId}/retry`, { confirm: true });
      setNotice(`Queued ${response.data?.data?.retried || 0} failed recipient(s) for retry.`); await refreshStatus();
    } catch (caught: any) { setError(caught?.message || 'Failed recipients could not be retried.'); }
    finally { setBusy(false); }
  };
  const dailyUsage = status?.dailyUsage || preview?.dailyUsage || { day: '', used: 0, limit: 2, remaining: 0 };
  const counts = status?.counts || preview?.existingEvent?.counts;
  return <section className="rounded-xl border border-[#D4AF37]/20 bg-[#070B14]/70 p-4 text-xs text-slate-300">
    <div className="flex flex-wrap items-center gap-3">
      <div className="min-w-0 flex-1"><h3 className="font-semibold text-white">Daily Live Campaign Announcements</h3><p className="mt-1 text-slate-400">Send a combined email for all currently LIVE campaigns up to twice per day. Admin confirmation is required.</p></div>
      <span aria-live="polite" className="rounded border border-[#D4AF37]/30 px-2 py-1 text-[#E5C35A]">Today's usage: {dailyUsage.used}/{dailyUsage.limit}</span>
      <button type="button" className="rounded border border-[#D4AF37]/50 px-3 py-2 font-semibold text-[#E5C35A] hover:bg-[#D4AF37]/10 disabled:opacity-50" onClick={() => void openPreview()} disabled={busy || dailyUsage.used >= dailyUsage.limit}>{busy ? 'Loading…' : 'Preview combined email'}</button>
      {counts && <span>Sent {counts.sent} · Pending {counts.pending} · Failed {counts.failed} · Skipped {counts.skipped} · Unknown {counts.unknown}</span>}
      {counts?.failed > 0 && <button type="button" className="rounded border border-amber-500/50 px-3 py-2 text-amber-200 disabled:opacity-50" onClick={() => void retryFailed()} disabled={busy}>Retry failed recipients</button>}
    </div>
    {status?.events?.map((item: any) => <div key={item._id} className="mt-2 flex flex-wrap items-center gap-2 text-slate-400"><span>{item.createdAt ? new Date(item.createdAt).toLocaleString() : 'Announcement'} · Sent {item.counts?.sent || 0} · Pending {item.counts?.pending || 0} · Failed {item.counts?.failed || 0} · Skipped {item.counts?.skipped || 0} · Unknown {item.counts?.unknown || 0}</span>{item.counts?.failed > 0 && <button type="button" className="rounded border border-amber-500/50 px-2 py-1 text-amber-200 disabled:opacity-50" onClick={() => void retryEvent(item._id)} disabled={busy}>Retry failed</button>}</div>)}
    {notice && <p className="mt-2 text-emerald-300" role="status">{notice}</p>}{error && <p className="mt-2 text-rose-300" role="alert">{error}</p>}
    {preview && <div className="mt-3 space-y-2 rounded border border-[#263650] bg-[#0B1325] p-3">
      <h4 className="font-semibold text-white">Combined email preview</h4><p>Live campaigns: {preview.preview.campaignCount}</p><p>Eligible existing partners: {preview.eligibleRecipientCount}</p><p>Today's announcement usage: {preview.dailyUsage.used}/{preview.dailyUsage.limit}</p><p><span className="text-slate-500">Subject:</span> {preview.preview.subject}</p>
      <ul className="list-inside list-disc text-slate-300">{preview.preview.campaigns.map((campaign, index) => <li key={`${campaign.name}-${index}`}>{campaign.name} · {campaign.campaignType}</li>)}</ul>
      <p className="text-slate-400">{preview.preview.payoutNote}</p>
      <iframe title="Combined campaign email preview" sandbox="" srcDoc={preview.preview.htmlContent} className="h-[420px] w-full rounded border border-[#263650] bg-white" referrerPolicy="no-referrer" />
      <details className="rounded border border-[#263650] p-2"><summary className="cursor-pointer text-slate-300">Plain-text preview</summary><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap text-slate-300">{preview.preview.textContent}</pre></details>
      {!preview.enabled && <p className="text-amber-200">Campaign email notifications are disabled.</p>}{!preview.storageReady && <p className="text-amber-200">Required notification collections/indexes are not prepared.</p>}{dailyUsage.used >= dailyUsage.limit && <p className="text-amber-200">Today's two announcements have already been confirmed. More confirmations are available after the next Asia/Kolkata calendar day begins.</p>}
      <div className="flex gap-2 pt-1"><button type="button" className="rounded bg-[#D4AF37] px-3 py-2 font-semibold text-[#071020] disabled:opacity-50" onClick={() => void queue()} disabled={busy || !preview.enabled || !preview.storageReady || dailyUsage.used >= dailyUsage.limit || preview.eligibleRecipientCount === 0 || preview.preview.campaignCount === 0}>Confirm announcement</button><button type="button" className="rounded border border-[#263650] px-3 py-2" onClick={() => setPreview(null)}>Cancel</button></div>
    </div>}
  </section>;
};

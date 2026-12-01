import React, { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../../services/adminApi.ts';

type Preview = {
  enabled: boolean; storageReady: boolean; eligibleRecipientCount: number;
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
    if (!status?.event || status.event.state === 'COMPLETE') return;
    const timer = window.setInterval(() => { void refreshStatus(); }, 15_000);
    return () => window.clearInterval(timer);
  }, [status?.event?._id, status?.event?.state, refreshStatus]);

  const openPreview = async () => {
    setBusy(true); setError(''); setNotice('');
    try { const response = await adminApi.get('/admin/campaign-email/initial/preview'); setPreview(response.data); }
    catch (caught: any) { setError(caught?.message || 'Could not load the recipient preview.'); }
    finally { setBusy(false); }
  };
  const queue = async () => {
    if (!preview || !window.confirm(`Send one combined current-live-campaign email to ${preview.eligibleRecipientCount} eligible partners? This one-time announcement cannot be sent again.`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await adminApi.post('/admin/campaign-email/initial', { confirm: true, approvalDigest: preview.approvalDigest });
      setNotice(response.data?.data?.alreadyExists ? 'The one-time initial announcement already exists.' : 'Combined announcement queued. Delivery will run in the background.');
      setPreview(null); await refreshStatus();
    } catch (caught: any) { setError(caught?.message || 'The announcement could not be queued.'); }
    finally { setBusy(false); }
  };
  const retryFailed = async () => {
    const eventId = status?.event?._id;
    if (!eventId || !window.confirm('Retry failed recipients only? Sent and ambiguous deliveries will not be resent.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await adminApi.post(`/admin/campaign-email-events/${eventId}/retry`, { confirm: true });
      setNotice(`Queued ${response.data?.data?.retried || 0} failed recipient(s) for retry.`); await refreshStatus();
    } catch (caught: any) { setError(caught?.message || 'Failed recipients could not be retried.'); }
    finally { setBusy(false); }
  };
  const counts = status?.counts || preview?.existingEvent?.counts;
  return <section className="rounded-xl border border-[#D4AF37]/20 bg-[#070B14]/70 p-4 text-xs text-slate-300">
    <div className="flex flex-wrap items-center gap-3">
      <div className="min-w-0 flex-1"><h3 className="font-semibold text-white">One-time live campaign announcement</h3><p className="mt-1 text-slate-400">Admin-confirmed combined email for campaigns currently LIVE. Future first publications are announced separately once; edits and reactivations do not send.</p></div>
      <button type="button" className="rounded border border-[#D4AF37]/50 px-3 py-2 font-semibold text-[#E5C35A] hover:bg-[#D4AF37]/10 disabled:opacity-50" onClick={() => void openPreview()} disabled={busy || Boolean(status?.event)}>{busy ? 'Loading…' : status?.event ? 'Initial announcement recorded' : 'Preview initial email'}</button>
      {counts && <span>Sent {counts.sent} · Pending {counts.pending} · Failed {counts.failed} · Skipped {counts.skipped} · Unknown {counts.unknown}</span>}
      {counts?.failed > 0 && <button type="button" className="rounded border border-amber-500/50 px-3 py-2 text-amber-200 disabled:opacity-50" onClick={() => void retryFailed()} disabled={busy}>Retry failed recipients</button>}
    </div>
    {notice && <p className="mt-2 text-emerald-300" role="status">{notice}</p>}{error && <p className="mt-2 text-rose-300" role="alert">{error}</p>}
    {preview && <div className="mt-3 space-y-2 rounded border border-[#263650] bg-[#0B1325] p-3">
      <h4 className="font-semibold text-white">One-time email preview</h4><p>Live campaigns: {preview.preview.campaignCount}</p><p>Eligible existing partners: {preview.eligibleRecipientCount}</p><p><span className="text-slate-500">Subject:</span> {preview.preview.subject}</p>
      <ul className="list-inside list-disc text-slate-300">{preview.preview.campaigns.map((campaign, index) => <li key={`${campaign.name}-${index}`}>{campaign.name} · {campaign.campaignType}</li>)}</ul>
      <p className="text-slate-400">{preview.preview.payoutNote}</p>
      <iframe title="Combined campaign email preview" sandbox="" srcDoc={preview.preview.htmlContent} className="h-[420px] w-full rounded border border-[#263650] bg-white" referrerPolicy="no-referrer" />
      <details className="rounded border border-[#263650] p-2"><summary className="cursor-pointer text-slate-300">Plain-text preview</summary><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap text-slate-300">{preview.preview.textContent}</pre></details>
      {!preview.enabled && <p className="text-amber-200">Campaign email notifications are disabled.</p>}{!preview.storageReady && <p className="text-amber-200">Required notification collections/indexes are not prepared.</p>}{preview.existingEvent && <p className="text-amber-200">The initial announcement already exists ({preview.existingEvent.state}); only failed recipients can be retried.</p>}
      <div className="flex gap-2 pt-1"><button type="button" className="rounded bg-[#D4AF37] px-3 py-2 font-semibold text-[#071020] disabled:opacity-50" onClick={() => void queue()} disabled={busy || !preview.enabled || !preview.storageReady || Boolean(preview.existingEvent) || preview.eligibleRecipientCount === 0 || preview.preview.campaignCount === 0}>Confirm and send once</button><button type="button" className="rounded border border-[#263650] px-3 py-2" onClick={() => setPreview(null)}>Cancel</button></div>
    </div>}
  </section>;
};

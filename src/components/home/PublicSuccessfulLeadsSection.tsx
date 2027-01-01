import React, { useEffect, useState } from 'react';
import { fetchPublicSuccessfulLeads, type PublicSuccessfulLeadPartner } from '../../services/api.ts';
import { monthlyLeaderboardTableLayout as tableLayout } from '../monthlyLeaderboardTableLayout.ts';

const monthLabel = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-IN', {
  month: 'long', year: 'numeric', timeZone: 'UTC',
});
const money = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value);

export function PublicSuccessfulLeadsSection() {
  const [rows, setRows] = useState<PublicSuccessfulLeadPartner[]>([]);
  const [month, setMonth] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetchPublicSuccessfulLeads(controller.signal)
      .then(result => { setRows(result.rankings); setMonth(result.monthKey); })
      .catch(() => setRows([]))
      .finally(() => { if (!controller.signal.aborted) setLoaded(true); });
    return () => controller.abort();
  }, []);

  return <section aria-labelledby="public-successful-leads-title" className="border-b border-[#E1E7EF] bg-[#F1F5F9] py-10 sm:py-14">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <div className="mb-6 text-center">
        <p className="text-xs font-bold uppercase tracking-[.18em] text-[#991B1B]">Verified partner results · UTC</p>
        <h2 id="public-successful-leads-title" className="mt-2 text-2xl font-bold text-[#090E1A] sm:text-3xl">Monthly Top Partners</h2>
        {month && <p className="mt-1 text-sm text-[#64748B]">{monthLabel(month)}</p>}
      </div>
      {loaded && !rows.length
        ? <p className="rounded-xl border border-[#CBD5E1] bg-white p-5 text-center text-sm text-[#64748B]">No admin-approved conversions this month yet.</p>
        : !loaded
          ? <p role="status" className="rounded-xl border border-[#CBD5E1] bg-white p-5 text-center text-sm text-[#64748B]">Loading monthly rankings…</p>
          : <div className="mx-auto max-w-3xl overflow-hidden rounded-xl border border-[#CBD5E1] bg-white">
            <table className={tableLayout.table}>
              <colgroup>{tableLayout.columnWidths.map((width, index) => <col key={index} className={width} />)}</colgroup>
              <thead className="border-b border-[#E1E7EF] bg-[#F1F5F9] text-[10px] uppercase tracking-wide text-[#64748B] sm:text-xs"><tr><th className={tableLayout.header}>Rank</th><th className={tableLayout.header}>Partner</th><th className={`${tableLayout.header} text-right`}>Approved Leads</th><th className={`${tableLayout.header} text-right`}>Earnings (₹)</th></tr></thead>
              <tbody>{rows.map((row, index) => <tr key={`${row.rank}-${index}`} className="border-b border-[#E1E7EF] last:border-0 text-[#334155]">
                <td className={`${tableLayout.cell} font-bold text-[#991B1B]`}>#{row.rank}</td><td className={`${tableLayout.partnerCell} font-medium`}>{row.partnerName}</td>
                <td className={`${tableLayout.cell} text-right font-semibold text-[#991B1B]`}>{row.approvedConversions.toLocaleString('en-IN')}</td><td className={`${tableLayout.cell} text-right font-semibold`}>{money(row.approvedEarnings)}</td>
              </tr>)}</tbody>
            </table>
          </div>}
    </div>
  </section>;
}

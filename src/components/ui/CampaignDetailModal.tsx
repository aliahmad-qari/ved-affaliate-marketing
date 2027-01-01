import React from 'react';
import { X, CheckCircle2, ShieldCheck, ArrowRight, Building, Award } from 'lucide-react';
import { Campaign } from '../../types/campaign.ts';
import { payoutBasisLabel } from '../../../shared/percentagePayout.ts';
import { StatusBadge } from './StatusBadge.tsx';
import { Button } from './Button.tsx';
import { VedLogo } from './VedLogo.tsx';

interface CampaignDetailModalProps {
  campaign: Campaign | null;
  isOpen: boolean;
  onClose: () => void;
  onSelectRegister: () => void;
  continueUrl?: string;
  isPartner?: boolean;
  isTrackingLanding?: boolean;
}

export const CampaignDetailModal: React.FC<CampaignDetailModalProps> = ({
  campaign,
  isOpen,
  onClose,
  onSelectRegister,
  continueUrl,
  isPartner = false,
  isTrackingLanding = false,
}) => {
  if (!isOpen || !campaign) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-sm overflow-y-auto">
      <div 
        className="relative w-full max-w-xl bg-white border border-[#CBD5E1] rounded-2xl p-5 sm:p-7 shadow-2xl text-left my-6 text-[#090E1A]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="campaign-modal-title"
      >
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-2 rounded-lg bg-[#F1F5F9] text-[#64748B] hover:text-[#090E1A] border border-[#CBD5E1] transition-colors cursor-pointer"
          aria-label="Close dialog"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="flex items-start gap-3.5 pr-8 mb-5">
          <VedLogo size="sm" variant="badge" className="mt-0.5 shrink-0" />
          <div>
            <div className="flex items-center gap-1.5 mb-1 flex-wrap text-xs text-[#64748B]">
              <span className="flex items-center gap-1 font-medium text-[#991B1B]">
                <Building className="w-3.5 h-3.5" />
                {campaign.companyName}
              </span>
              <span aria-hidden="true">·</span>
              <StatusBadge status={campaign.status} />
            </div>
            <h2 id="campaign-modal-title" className="text-lg sm:text-xl font-bold text-[#090E1A]">
              {campaign.name}
            </h2>
          </div>
        </div>

        {/* Content Body */}
        <div className="space-y-4">
          <p className="text-xs sm:text-sm text-[#334155] bg-[#F1F5F9] border border-[#E1E7EF] rounded-xl p-3.5 leading-relaxed">
            {campaign.description}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-[#F1F5F9] border border-[#E1E7EF] rounded-xl p-3.5">
              <div className="text-xs text-[#64748B] mb-1 flex items-center gap-1 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                Required Action
              </div>
              <p className="text-xs sm:text-sm font-semibold text-[#334155]">{campaign.requiredAction}</p>
            </div>

            {!isTrackingLanding && <div className="bg-[#F1F5F9] border border-[#E1E7EF] rounded-xl p-3.5">
              <div className="text-xs text-[#64748B] mb-1 flex items-center gap-1 font-medium">
                <Award className="w-3.5 h-3.5 text-[#B91C1C]" />
                Potential Payout
              </div>
              <p className="text-xs sm:text-sm font-semibold text-[#991B1B]">
                {campaign.payoutType === 'PERCENTAGE' && campaign.payoutBasis
                  ? `${campaign.payoutRateSnapshot ?? campaign.payoutPercentage ?? 'Not configured'}% of ${payoutBasisLabel(campaign.payoutBasis)}`
                  : campaign.payout ? `₹${campaign.payout}` : 'Admin Configured'}
              </p>
              <p className="text-[10px] text-[#64748B] mt-0.5">{campaign.payoutTerms}</p>
            </div>}
          </div>

          {campaign.rules && campaign.rules.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#64748B] mb-2 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#B91C1C]" />
                Campaign Conditions
              </h3>
              <ul className="space-y-1.5 text-xs text-[#334155] bg-[#F1F5F9] border border-[#E1E7EF] rounded-xl p-3">
                {campaign.rules.map((rule, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#B91C1C] mt-1 shrink-0" />
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!isTrackingLanding && <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#64748B] mb-2 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#B91C1C]" />
              Terms & Conditions
            </h3>
            <dl className="space-y-2 text-xs bg-[#F1F5F9] border border-[#E1E7EF] rounded-xl p-3">
              {[
                ['Eligibility', campaign.terms?.eligibility || 'New customers only, as defined by the campaign provider.'],
                ['Required Action', campaign.requiredAction],
                ['Potential Payout', campaign.payoutType === 'PERCENTAGE' && campaign.payoutBasis
                  ? `${campaign.payoutRateSnapshot ?? campaign.payoutPercentage ?? 'Not configured'}% of ${payoutBasisLabel(campaign.payoutBasis)} after advertiser validation and VED receipt confirmation. ${campaign.payoutTerms}`
                  : campaign.payout ? `₹${campaign.payout} per eligible, verified lead. ${campaign.payoutTerms}` : campaign.payoutTerms],
                ['Validation / Rejection', campaign.terms?.validationRejection || 'Leads that fail provider validation, are incomplete, or are ineligible will be rejected.'],
                ['Payout Timeline', campaign.terms?.payoutTimeline || 'Payout is credited after Admin verification and provider validation.'],
                ['Duplicate / Fraud Rules', campaign.terms?.duplicateFraudRules || 'Duplicate, self-referred, or fraudulent submissions are rejected and may lead to account suspension.'],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[#991B1B] font-semibold">{label}</dt>
                  <dd className="text-[#334155] mt-0.5 whitespace-pre-line">{value}</dd>
                </div>
              ))}
            </dl>
          </div>}

          <div className="bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg p-3 text-[11px] text-[#334155] leading-relaxed">
            <span className="text-[#991B1B] font-semibold">Verification Rule: </span>
            Submissions are audited manually by VED Admin before release to wallet.
          </div>
        </div>

        {/* Modal Footer */}
        <div className="mt-6 pt-4 border-t border-[#E1E7EF] flex items-center justify-between gap-3">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>

          {continueUrl && campaign.status === 'LIVE' && (
            <a
              href={continueUrl}
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#DC2626] to-[#991B1B] px-3.5 py-2 min-h-9 text-[13px] font-semibold text-white hover:from-[#B91C1C] hover:to-[#7F1D1D]"
            >
              <span>Continue to {campaign.companyName}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          )}

          {!isPartner && <Button
            variant="primary"
            size="sm"
            onClick={() => {
              onClose();
              onSelectRegister();
            }}
          >
            <span>Register to Promote</span>
            <ArrowRight className="w-3.5 h-3.5 ml-1" />
          </Button>}
        </div>
      </div>
    </div>
  );
};

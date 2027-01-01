import React from 'react';
import { UserPlus, Compass, Send, ShieldCheck, Wallet, ArrowDownToLine, AlertCircle } from 'lucide-react';

export const HowItWorksSection: React.FC = () => {
  const steps = [
    {
      num: '01',
      title: 'Partner Registration',
      desc: 'Sign up with KYC and bank details.',
      icon: UserPlus,
    },
    {
      num: '02',
      title: 'Choose Campaign',
      desc: 'Explore active campaigns across financial service categories.',
      icon: Compass,
    },
    {
      num: '03',
      title: 'Share Link or Submit Lead',
      desc: 'Use a partner tracking link, or submit a lead manually where needed.',
      icon: Send,
    },
    {
      num: '04',
      title: 'Track & Verify',
      desc: 'Authorized provider callbacks can update conversions automatically; Admin review remains available.',
      icon: ShieldCheck,
      highlight: true,
    },
    {
      num: '05',
      title: 'Commission Credited',
      desc: 'Approved leads release wallet earnings.',
      icon: Wallet,
    },
    {
      num: '06',
      title: 'Withdraw Payout',
      desc: 'Withdrawal request to registered Bank / UPI, subject to verification and processing (Min ₹200).',
      icon: ArrowDownToLine,
    },
  ];

  return (
    <section className="py-12 sm:py-16 bg-[#F1F5F9] border-b border-[#E1E7EF]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Header */}
        <div className="text-center max-w-xl mx-auto mb-10">
          <div className="text-xs uppercase tracking-wider text-[#991B1B] font-semibold mb-1">
            Simple 6 Steps
          </div>
          <h2 className="text-3xl sm:text-4xl font-bold text-[#090E1A]">
            How It Works
          </h2>
          <p className="text-sm sm:text-base text-[#334155] mt-1">
            From registration to verified bank withdrawal.
          </p>
        </div>

        {/* 6 Steps Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 sm:gap-4">
          {steps.map((step, idx) => {
            const Icon = step.icon;
            return (
              <div
                key={idx}
                className={`bg-white border rounded-xl p-4 flex flex-col justify-between shadow-sm transition-colors ${
                  step.highlight
                    ? 'border-[#F59E0B] shadow-[0_0_15px_rgba(245,158,11,0.15)]'
                    : 'border-[#CBD5E1]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-mono font-bold text-[#991B1B]">
                      {step.num}
                    </span>
                    <span className="rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-2"><Icon aria-hidden="true" className="w-5 h-5 text-[#B91C1C]" strokeWidth={1.8} /></span>
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-[#090E1A] mb-1">
                    {step.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#334155] leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Rule Notice */}
        <div className="mt-8 bg-white border border-[#F59E0B]/50 rounded-xl p-3.5 sm:p-4 flex items-center gap-3 text-sm text-[#334155]">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            <strong className="text-[#090E1A]">Verification Policy: </strong>
            Conversion updates require an authorized provider API, webhook, or postback. Payout follows the campaign rules and VED verification policy.
          </span>
        </div>

      </div>
    </section>
  );
};

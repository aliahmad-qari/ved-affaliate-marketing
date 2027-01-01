import React, { useEffect, useState } from 'react';
import { fetchCampaigns } from '../services/api.ts';
import { HeroSection } from '../components/home/HeroSection.tsx';
import { CampaignCategoriesSection } from '../components/home/CampaignCategoriesSection.tsx';
import { StatsSection } from '../components/home/StatsSection.tsx';
import { FeaturedCampaignsSection } from '../components/home/FeaturedCampaignsSection.tsx';
import { HowItWorksSection } from '../components/home/HowItWorksSection.tsx';
import { WhyChooseSection } from '../components/home/WhyChooseSection.tsx';
import { Campaign } from '../types/campaign.ts';
import { Button } from '../components/ui/Button.tsx';
import tradingBackground from '../assets/images/hero-trading-workstation.webp';
import { PublicSuccessfulLeadsSection } from '../components/home/PublicSuccessfulLeadsSection.tsx';
import { ArrowRight, MessageSquare } from 'lucide-react';

interface HomePageProps {
  campaigns: Campaign[];
  isLoadingCampaigns: boolean;
  onSelectCampaign: (campaign: Campaign) => void;
  onNavigate: (tab: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  campaigns,
  onSelectCampaign,
  onNavigate,
}) => {
  const [featuredCampaigns, setFeaturedCampaigns] = useState<Campaign[]>([]);
  const [loadingFeatured, setLoadingFeatured] = useState(true);
  useEffect(() => {
    let active = true;
    fetchCampaigns({ status: 'LIVE', featured: true }, { allowFallback: false })
      .then(result => { if (active) setFeaturedCampaigns(result.data); })
      .catch(() => { if (active) setFeaturedCampaigns([]); })
      .finally(() => { if (active) setLoadingFeatured(false); });
    return () => { active = false; };
  }, []);
  return (
    <div className="space-y-0">
      <HeroSection onNavigate={onNavigate} />
      
      <StatsSection />
      <PublicSuccessfulLeadsSection />
      <CampaignCategoriesSection onNavigate={onNavigate} />

      <FeaturedCampaignsSection
        campaigns={featuredCampaigns}
        isLoading={loadingFeatured}
        onSelectCampaign={onSelectCampaign}
        onNavigate={onNavigate}
      />

      <HowItWorksSection />

      <WhyChooseSection />

      {/* Conversion Banner Section with Gold Accent Border */}
      <section className="py-10 sm:py-14 bg-[#F1F5F9] border-b border-[#E1E7EF] relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="ved-home-cta overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-sm lg:grid lg:grid-cols-[minmax(220px,30%)_1fr] lg:gap-10">
            <div className="ved-home-cta-media h-52 overflow-hidden sm:h-60 lg:h-auto lg:min-h-full">
              <img src={tradingBackground} alt="" aria-hidden="true" loading="lazy" width={1536} height={1024} className="h-full w-full object-cover object-right" />
            </div>
            <div className="max-w-2xl px-5 py-6 sm:px-8 sm:py-8 lg:px-0 lg:py-10 lg:pr-10">
              <p className="mb-3 text-xs font-bold uppercase tracking-[.18em] text-[#991B1B]">Become a partner today</p>
              <h2 className="mb-2 text-2xl font-bold text-[#090E1A] sm:text-3xl">
              Ready to Start Earning?
              </h2>
              <p className="mb-6 max-w-lg text-xs leading-6 text-[#334155] sm:text-sm">
              Join VED AFFILIATE PVT. LIMITED. Promote active financial campaigns and withdraw commissions directly to your bank account or UPI.
              </p>

              <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
              <Button
                variant="primary"
                size="md"
                onClick={() => onNavigate('register')}
                className="w-full sm:w-auto"
              >
                <span>Join as Partner</span>
                <ArrowRight className="w-4 h-4 ml-1" />
              </Button>

              <Button
                variant="secondary"
                size="md"
                onClick={() => onNavigate('support')}
                className="w-full sm:w-auto"
              >
                <MessageSquare className="w-4 h-4 mr-1.5" />
                <span>Contact Support</span>
              </Button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

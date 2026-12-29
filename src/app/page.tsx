import LandingNavbar from "../components/landing/LandingNavbar";
import HeroSection from "../components/landing/HeroSection";
import ProofBar from "../components/landing/ProofBar";
import ProductWorkbench from "../components/landing/ProductWorkbench";
import SemanticLayerSection from "../components/landing/SemanticLayerSection";
import PrivacyBento from "../components/landing/PrivacyBento";
import OnboardingTimeline from "../components/landing/OnboardingTimeline";
import PerformanceAndChangesSection from "../components/landing/PerformanceAndChangesSection";
import McpAndCachingSection from "../components/landing/McpAndCachingSection";
import AudienceIndex from "../components/landing/AudienceIndex";
import FaqSection from "../components/landing/FaqSection";
import CTASection from "../components/landing/CTASection";
import LandingFooter from "../components/landing/LandingFooter";

const Index = () => {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <LandingNavbar />
      <HeroSection />
      <ProofBar />
      <ProductWorkbench />
      <SemanticLayerSection />
      <PrivacyBento />
      <OnboardingTimeline />
      <PerformanceAndChangesSection />
      <McpAndCachingSection />
      <AudienceIndex />
      <FaqSection />
      <CTASection />
      <LandingFooter />
    </div>
  );
};

export default Index;

import { ArrowUpRight, Sparkles } from 'lucide-react';
import { SUPPORTED_CITIES, type SupportedCity } from '../../types/api';
import { useAppStore } from '../../store/appStore';

function scrollToId(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function FinalCtaFooter() {
  const token = useAppStore((s) => s.token);
  const setSelectedCity = useAppStore((s) => s.setSelectedCity);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);
  const year = new Date().getFullYear();

  const handleStartExploring = () => {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    scrollToId('restaurants');
  };

  const handleOrderWithGenie = () => {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    scrollToId('ai-assistant');
  };

  const handleCitySelect = (city: SupportedCity) => {
    setSelectedCity(city);
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    scrollToId('restaurants');
  };

  return (
    <footer className="relative overflow-x-clip bg-[#041B14] text-[#F5F1E8]">
      {/* Monumental Double-Bezel Closing CTA (Public Landing Only) */}
      {!token && (
        <section aria-labelledby="final-cta-heading" className="px-5 pt-24 pb-16 sm:px-8 sm:pt-32">
          <div className="mx-auto max-w-6xl">
            <div className="tg-bezel-dark">
              <div className="tg-bezel-core-dark relative overflow-hidden px-6 py-16 text-center sm:px-14 sm:py-24">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-24 left-1/2 h-80 w-[40rem] -translate-x-1/2 rounded-full bg-[#0F4432]/55 blur-3xl"
                />

                <div className="relative mx-auto max-w-3xl">
                  <span className="tg-eyebrow-dark">
                    <Sparkles className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                    Ready When You Are
                  </span>

                  <h2
                    id="final-cta-heading"
                    className="font-display mt-6 text-[clamp(2.25rem,5vw,4.25rem)] leading-[1.01] font-medium tracking-[-0.032em] text-[#F5F1E8]"
                  >
                    Your next favourite meal is one{' '}
                    <em className="font-normal text-[#E2A93B] italic">conversation</em>{' '}
                    away.
                  </h2>

                  <p className="mx-auto mt-6 max-w-xl text-sm leading-[1.72] text-[#F5F1E8]/70 sm:text-base">
                    Browse curated kitchens on Twiggy or describe your exact dietary
                    preferences, budget, and craving to Twiggy Genie.
                  </p>

                  <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
                    <button
                      type="button"
                      onClick={handleStartExploring}
                      className="tg-btn-brass"
                    >
                      <span>Start Exploring</span>
                      <span className="tg-btn-icon" aria-hidden="true">
                        <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleOrderWithGenie}
                      className="tg-btn-glass-dark"
                    >
                      Order with Twiggy Genie
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Clean Editorial Index Footer */}
      <div
        className={`mx-auto max-w-7xl px-5 pb-14 sm:px-8 ${
          token ? 'pt-14 sm:pt-16' : 'pt-10'
        }`}
      >
        <div
          className={`grid grid-cols-1 gap-10 pt-10 sm:grid-cols-2 lg:grid-cols-12 ${
            token ? '' : 'border-t border-[#F5F1E8]/10 pt-12'
          }`}
        >
          <div className="lg:col-span-5">
            <a
              href={token ? '#ai-assistant' : '#home'}
              className="inline-flex items-center gap-2.5 text-[#F5F1E8]"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#E2A93B] text-[#041B14]">
                <Sparkles className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
              </span>
              <span className="font-display text-2xl font-medium tracking-[-0.025em]">
                Twiggy
              </span>
            </a>
            <p className="mt-4 max-w-sm text-sm leading-[1.7] text-[#F5F1E8]/62">
              Intelligent food ordering built with deterministic dietary, allergen,
              and confirmation safeguards, paired with Twiggy Genie.
            </p>
          </div>

          <div className="lg:col-span-2">
            <h3 className="font-nav text-[10px] font-bold tracking-[0.2em] text-[#E2A93B] uppercase">
              {token ? 'Workspace' : 'Explore'}
            </h3>
            <ul className="font-nav mt-4 space-y-2.5 text-sm text-[#F5F1E8]/72">
              {token ? (
                <>
                  <li>
                    <a href="#ai-assistant" className="transition-colors hover:text-[#F5F1E8]">
                      Twiggy Genie
                    </a>
                  </li>
                  <li>
                    <a href="#restaurants" className="transition-colors hover:text-[#F5F1E8]">
                      Restaurants
                    </a>
                  </li>
                  <li>
                    <a href="#featured" className="transition-colors hover:text-[#F5F1E8]">
                      Featured Dishes
                    </a>
                  </li>
                  <li>
                    <a href="#connect-mcp" className="transition-colors hover:text-[#F5F1E8]">
                      Connect MCP
                    </a>
                  </li>
                </>
              ) : (
                <>
                  <li>
                    <a href="#home" className="transition-colors hover:text-[#F5F1E8]">
                      Home
                    </a>
                  </li>
                  <li>
                    <a href="#explore" className="transition-colors hover:text-[#F5F1E8]">
                      Categories
                    </a>
                  </li>
                  <li>
                    <a href="#experience" className="transition-colors hover:text-[#F5F1E8]">
                      Culinary Craft
                    </a>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={handleOrderWithGenie}
                      className="cursor-pointer text-left transition-colors hover:text-[#F5F1E8]"
                    >
                      Twiggy Genie
                    </button>
                  </li>
                </>
              )}
            </ul>
          </div>

          <div className="lg:col-span-3">
            <h3 className="font-nav text-[10px] font-bold tracking-[0.2em] text-[#E2A93B] uppercase">
              Cities
            </h3>
            <ul className="font-nav mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm text-[#F5F1E8]/72">
              {SUPPORTED_CITIES.map((city) => (
                <li key={city}>
                  <button
                    type="button"
                    onClick={() => handleCitySelect(city)}
                    className="cursor-pointer text-left transition-colors hover:text-[#F5F1E8]"
                  >
                    {city}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-2">
            <h3 className="font-nav text-[10px] font-bold tracking-[0.2em] text-[#E2A93B] uppercase">
              Account
            </h3>
            <ul className="font-nav mt-4 space-y-2.5 text-sm text-[#F5F1E8]/72">
              <li>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="cursor-pointer text-left transition-colors hover:text-[#F5F1E8]"
                >
                  Dietary Profile
                </button>
              </li>
              {!token && (
                <>
                  <li>
                    <a href="#how-it-works" className="transition-colors hover:text-[#F5F1E8]">
                      Safety Rules
                    </a>
                  </li>
                  <li>
                    <a href="#preview-highlights" className="transition-colors hover:text-[#F5F1E8]">
                      Privacy Notice
                    </a>
                  </li>
                </>
              )}
            </ul>
          </div>
        </div>

        <div className="font-nav mt-12 flex flex-col items-start justify-between gap-4 border-t border-[#F5F1E8]/10 pt-8 text-xs text-[#F5F1E8]/50 sm:flex-row sm:items-center">
          <p>&copy; {year} Twiggy. All rights reserved.</p>
          <p>Safety-enforced food commerce</p>
        </div>
      </div>
    </footer>
  );
}

export default FinalCtaFooter;

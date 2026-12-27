import { Suspense, lazy } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowDown, ArrowUpRight, LockKeyhole, ShieldCheck, Sparkles } from 'lucide-react';
import { SHOWCASE_CATEGORIES, type ShowcaseCategory } from '../../lib/foodVisuals';
import { useAppStore } from '../../store/appStore';

const HeroPlateScene = lazy(() => import('../three/HeroPlateScene'));

const SPRING_EASE = [0.32, 0.72, 0, 1] as const;

function scrollToSection(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function HeroPlateFallback() {
  return (
    <div
      className="flex h-full w-full items-center justify-center p-10"
      aria-label="Culinary centerpiece preview"
    >
      <div className="relative flex h-64 w-64 items-center justify-center rounded-full border border-[#E2A93B]/30 bg-radial from-[#0F4432]/75 to-[#041B14]">
        <div className="h-44 w-44 rounded-full border border-[#F5F1E8]/18 bg-[#F5F1E8]/6" />
        <span className="font-nav absolute -bottom-3 rounded-full border border-[#E2A93B]/35 bg-[#041B14] px-3.5 py-1 text-[10px] font-semibold tracking-[0.18em] text-[#E2A93B] uppercase">
          Loading 3D Platter
        </span>
      </div>
    </div>
  );
}

export function HeroSection() {
  const prefersReducedMotion = useReducedMotion();
  const token = useAppStore((s) => s.token);
  const selectedCity = useAppStore((s) => s.selectedCity);
  const setSelectedCuisine = useAppStore((s) => s.setSelectedCuisine);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);

  const reveal = (delay: number) =>
    prefersReducedMotion
      ? {}
      : {
          initial: { opacity: 0, y: 26, filter: 'blur(6px)' },
          animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
          transition: { duration: 0.85, delay, ease: SPRING_EASE },
        };

  const handleExplore = () => {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    scrollToSection('restaurants');
  };

  const handleGenie = () => {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    scrollToSection('ai-assistant');
  };

  const handleCategory = (category: ShowcaseCategory) => {
    setSelectedCuisine(category.cuisineFilter);
    setSearchQuery(category.queryFilter ?? '');
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    scrollToSection('restaurants');
  };

  return (
    <section
      id="home"
      aria-labelledby="hero-heading"
      className="relative overflow-x-clip bg-[#041B14] text-[#F5F1E8] lg:min-h-[125vh]"
    >
      {/* Ambient botanical light pools */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -left-32 h-[34rem] w-[34rem] rounded-full bg-[#0F4432]/55 blur-3xl" />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(58% 65% at 78% 28%, rgba(226, 169, 59, 0.11), transparent 62%), radial-gradient(50% 60% at 75% 58%, rgba(15, 68, 50, 0.5), transparent 72%)',
          }}
        />
      </div>

      {/* Sticky desktop runway frame so 3D plate visibly rotates/explodes on scroll */}
      <div className="relative flex min-h-[100dvh] flex-col justify-between lg:sticky lg:top-0">
        <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col justify-between px-5 pt-24 pb-8 sm:px-8 sm:pt-28 lg:pt-28 lg:pb-8">
          {/* Editorial Split */}
          <div className="grid flex-1 grid-cols-1 items-center gap-14 lg:grid-cols-12 lg:gap-10">
            {/* Left Copy Column */}
            <div className="lg:col-span-6">
              <motion.div {...reveal(0)}>
                <span className="tg-eyebrow-dark">
                  <Sparkles className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                  Twiggy · {selectedCity}
                </span>
              </motion.div>

              <motion.h1
                {...reveal(0.08)}
                id="hero-heading"
                className="font-display mt-7 text-[clamp(3.15rem,6.5vw,5.8rem)] leading-[0.94] font-medium tracking-[-0.035em] text-[#F5F1E8]"
              >
                Cravings meet{' '}
                <em className="font-normal text-[#E2A93B] italic">intelligence.</em>
              </motion.h1>

              <motion.p
                {...reveal(0.16)}
                className="mt-7 max-w-[46ch] text-[15px] leading-[1.72] text-[#F5F1E8]/72 sm:text-base"
              >
                Discover curated regional kitchens across India through natural
                language. Twiggy Genie turns your preferences into safe, verified
                orders—enforcing diet, allergen, and budget rules on the server.
              </motion.p>

              {/* Nested Island CTA Pair */}
              <motion.div
                {...reveal(0.24)}
                className="mt-10 flex flex-wrap items-center gap-3.5"
              >
                <button
                  type="button"
                  onClick={handleExplore}
                  className="tg-btn-brass"
                >
                  <span>Explore Restaurants</span>
                  <span className="tg-btn-icon" aria-hidden="true">
                    <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleGenie}
                  className="tg-btn-glass-dark"
                >
                  <span
                    className="h-2 w-2 rounded-full bg-[#E2A93B] shadow-[0_0_0_4px_rgba(226,169,59,0.16)]"
                    aria-hidden="true"
                  />
                  <span>Ask Twiggy Genie</span>
                </button>
              </motion.div>

              {/* Grounded trust notes (zero fabricated metrics) */}
              <motion.div
                {...reveal(0.32)}
                className="font-nav mt-11 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-[#F5F1E8]/10 pt-6 text-xs text-[#F5F1E8]/62"
              >
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#7C9A63]" strokeWidth={1.35} aria-hidden="true" />
                  Rule-enforced diet &amp; allergens
                </span>
                <span className="inline-flex items-center gap-2">
                  <LockKeyhole className="h-4 w-4 text-[#E2A93B]" strokeWidth={1.35} aria-hidden="true" />
                  Single-use order confirmation
                </span>
              </motion.div>
            </div>

            {/* Right Double-Bezel 3D Culinary Vitrine */}
            <motion.div
              {...reveal(0.14)}
              className="lg:col-span-6"
            >
              <div className="tg-bezel-dark relative">
                <div className="tg-bezel-core-dark relative h-[320px] overflow-hidden sm:h-[400px] lg:h-[460px]">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        'radial-gradient(circle at 50% 44%, rgba(226, 169, 59, 0.14), transparent 58%)',
                    }}
                  />
                  <span className="font-nav absolute top-4 left-4 z-10 inline-flex items-center gap-2 rounded-full border border-[#F5F1E8]/12 bg-[#041B14]/82 px-3 py-1.5 text-[10px] font-semibold tracking-[0.16em] text-[#F5F1E8]/80 uppercase">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#7C9A63]" aria-hidden="true" />
                    Interactive 3D · Scroll to inspect
                  </span>

                  <Suspense fallback={<HeroPlateFallback />}>
                    <HeroPlateScene className="h-full w-full" />
                  </Suspense>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Bottom Editorial Mood Strip */}
          <motion.div
            {...reveal(0.38)}
            className="mt-10 flex flex-col items-start justify-between gap-4 border-t border-[#F5F1E8]/10 pt-5 sm:flex-row sm:items-center"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-nav mr-2 text-[10px] font-bold tracking-[0.2em] text-[#F5F1E8]/45 uppercase">
                Quick mood
              </span>
              {SHOWCASE_CATEGORIES.map((category) => (
                <button
                  key={category.key}
                  type="button"
                  onClick={() => handleCategory(category)}
                  className="font-nav inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#F5F1E8]/12 bg-[#F5F1E8]/4 px-3 py-1.5 text-[11px] font-medium text-[#F5F1E8]/78 transition-all duration-300 hover:border-[#E2A93B]/45 hover:bg-[#E2A93B]/10 hover:text-[#E2A93B]"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: category.accentColor }}
                    aria-hidden="true"
                  />
                  {category.displayTitle}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => scrollToSection('explore')}
              className="font-nav inline-flex shrink-0 cursor-pointer items-center gap-2 text-[11px] font-semibold tracking-[0.16em] text-[#F5F1E8]/55 uppercase transition-colors duration-300 hover:text-[#E2A93B]"
            >
              Scroll
              <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.4} aria-hidden="true" />
            </button>
          </motion.div>
        </div>
      </div>
    </section>
  );
}

export default HeroSection;

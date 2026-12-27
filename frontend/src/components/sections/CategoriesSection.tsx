import { motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { SHOWCASE_CATEGORIES, type ShowcaseCategory } from '../../lib/foodVisuals';
import { useAppStore } from '../../store/appStore';
import { isShowcaseCategoryActive } from './catalogHelpers';

const SPRING_EASE = [0.32, 0.72, 0, 1] as const;

// Asymmetrical 12-column editorial bento rhythm on desktop, collapses cleanly below md:
const BENTO_SPAN_CLASSES = [
  'md:col-span-2 lg:col-span-7',
  'md:col-span-1 lg:col-span-5',
  'md:col-span-1 lg:col-span-5',
  'md:col-span-2 lg:col-span-7',
  'md:col-span-1 lg:col-span-6',
  'md:col-span-1 lg:col-span-6',
] as const;

const BENTO_IMAGE_HEIGHTS = [
  'h-56 sm:h-64',
  'h-56 sm:h-64',
  'h-52 sm:h-60',
  'h-52 sm:h-60',
  'h-48 sm:h-52',
  'h-48 sm:h-52',
] as const;

export function CategoriesSection() {
  const prefersReducedMotion = useReducedMotion();
  const token = useAppStore((s) => s.token);
  const selectedCuisine = useAppStore((s) => s.selectedCuisine);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const setSelectedCuisine = useAppStore((s) => s.setSelectedCuisine);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);

  const handleSelectCategory = (category: ShowcaseCategory) => {
    setSelectedCuisine(category.cuisineFilter);
    setSearchQuery(category.queryFilter ?? '');

    if (!token) {
      setAuthModalOpen(true);
      return;
    }

    document.getElementById('restaurants')?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  };

  return (
    <section
      id="explore"
      aria-labelledby="categories-heading"
      className="bg-[#F5F1E8] py-24 text-[#16231C] sm:py-32"
    >
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div className="max-w-xl">
            <span className="tg-eyebrow-light">Curated Cuisines</span>
            <h2
              id="categories-heading"
              className="font-display mt-5 text-[clamp(2.25rem,4.2vw,3.6rem)] leading-[1.03] font-medium tracking-[-0.03em] text-[#16231C]"
            >
              Find your next{' '}
              <em className="font-normal text-[#0F4432] italic">favourite.</em>
            </h2>
          </div>

          <p className="max-w-sm text-sm leading-[1.7] text-[#626B63]">
            Select any kitchen style to filter live restaurants and compliant menu
            items across your city.
          </p>
        </div>

        {/* Asymmetrical Double-Bezel Bento Grid */}
        <div className="mt-14 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12 lg:gap-6">
          {SHOWCASE_CATEGORIES.map((category, index) => {
            const active = isShowcaseCategoryActive(
              category,
              selectedCuisine,
              searchQuery,
            );
            const spanClass = BENTO_SPAN_CLASSES[index % BENTO_SPAN_CLASSES.length];
            const imageHeight =
              BENTO_IMAGE_HEIGHTS[index % BENTO_IMAGE_HEIGHTS.length];

            return (
              <motion.div
                key={category.key}
                initial={
                  prefersReducedMotion
                    ? false
                    : { opacity: 0, y: 24, filter: 'blur(4px)' }
                }
                whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                viewport={{ once: true, amount: 0.16 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : {
                        duration: 0.72,
                        ease: SPRING_EASE,
                        delay: (index % 2) * 0.08,
                      }
                }
                className={spanClass}
              >
                <div
                  className={`tg-bezel-light h-full transition-shadow duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                    active ? 'ring-2 ring-[#E2A93B]' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectCategory(category)}
                    aria-pressed={active}
                    className="tg-bezel-core-light group flex h-full w-full cursor-pointer flex-col overflow-hidden text-left transition-transform duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.99]"
                  >
                    <div
                      className={`relative w-full overflow-hidden bg-[#072B20] ${imageHeight}`}
                    >
                      <img
                        src={category.dataUri}
                        alt={`${category.displayTitle} culinary illustration`}
                        className="h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:scale-[1.06]"
                        loading="lazy"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-[#041B14]/70 via-[#041B14]/15 to-transparent"
                      />
                      <span className="font-nav absolute top-4 left-4 rounded-full bg-[#041B14]/78 px-3 py-1 text-[10px] font-semibold tracking-[0.16em] text-[#F5F1E8]/85 uppercase">
                        0{index + 1}
                      </span>
                      <span className="absolute right-4 bottom-4 inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#FCFBF7] text-[#072B20] shadow-sm transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:scale-105 group-hover:bg-[#E2A93B] group-hover:text-[#041B14]">
                        <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                      </span>
                    </div>

                    <div className="flex flex-1 items-end justify-between gap-4 px-6 py-5">
                      <div>
                        <h3 className="font-display text-2xl font-medium tracking-[-0.025em] text-[#16231C]">
                          {category.displayTitle}
                        </h3>
                        <p className="mt-1 text-sm text-[#626B63]">
                          {category.tagline}
                        </p>
                      </div>
                      <span
                        className={`font-nav shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors duration-300 ${
                          active
                            ? 'bg-[#072B20] text-[#E2A93B]'
                            : 'bg-[#072B20]/6 text-[#072B20] group-hover:bg-[#072B20] group-hover:text-[#F5F1E8]'
                        }`}
                      >
                        {active ? 'Selected' : 'Browse'}
                      </span>
                    </div>
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export default CategoriesSection;

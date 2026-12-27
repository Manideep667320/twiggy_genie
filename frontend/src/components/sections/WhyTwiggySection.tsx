import { motion, useReducedMotion } from 'framer-motion';
import { Compass, MapPinCheck, ReceiptText, ShieldCheck } from 'lucide-react';

interface FeatureItem {
  index: string;
  title: string;
  description: string;
  icon: typeof Compass;
  tag: string;
  spanClass: string;
}

const SPRING_EASE = [0.32, 0.72, 0, 1] as const;

const FEATURES: readonly FeatureItem[] = [
  {
    index: '01',
    title: 'Intelligent Discovery',
    description:
      'Describe cravings, spice limits, or delivery windows in plain language—every search resolves against live restaurant and menu records.',
    icon: Compass,
    tag: 'Catalog Search',
    spanClass: 'md:col-span-1 lg:col-span-7',
  },
  {
    index: '02',
    title: 'Rule-Enforced Preferences',
    description:
      'Veg, Jain, egg, or non-veg rules, allergen exclusions, and budgets are checked deterministically on the backend before any cart change.',
    icon: ShieldCheck,
    tag: 'Fail-Closed',
    spanClass: 'md:col-span-1 lg:col-span-5',
  },
  {
    index: '03',
    title: 'Transparent Ordering',
    description:
      'Itemized totals, fees, taxes, allergen notes, and single-use confirmation previews bound to your exact cart version.',
    icon: ReceiptText,
    tag: 'Explicit Preview',
    spanClass: 'md:col-span-1 lg:col-span-5',
  },
  {
    index: '04',
    title: 'Order Lifecycle Tracking',
    description:
      'Follow status transitions from placement through preparation and delivery, with cancellation available while eligible.',
    icon: MapPinCheck,
    tag: 'Live Status',
    spanClass: 'md:col-span-1 lg:col-span-7',
  },
] as const;

export function WhyTwiggySection() {
  const prefersReducedMotion = useReducedMotion();

  return (
    <section
      id="how-it-works"
      aria-labelledby="why-twiggy-heading"
      className="relative overflow-x-clip bg-[#041B14] py-24 text-[#F5F1E8] sm:py-32"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-0 h-[28rem] w-[28rem] rounded-full bg-[#0F4432]/45 blur-3xl"
      />

      <div className="relative mx-auto max-w-7xl px-5 sm:px-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <span className="tg-eyebrow-dark">System Architecture</span>
            <h2
              id="why-twiggy-heading"
              className="font-display mt-5 text-[clamp(2.25rem,4.4vw,3.75rem)] leading-[1.03] font-medium tracking-[-0.03em] text-[#F5F1E8]"
            >
              Food ordering,{' '}
              <em className="font-normal text-[#E2A93B] italic">thoughtfully</em>{' '}
              reimagined.
            </h2>
          </div>

          <p className="max-w-sm text-sm leading-[1.7] text-[#F5F1E8]/68">
            Natural-language ease on the surface; deterministic commerce, pricing,
            and safety checks underneath.
          </p>
        </div>

        {/* Asymmetrical 12-Col Double-Bezel Mosaic */}
        <div className="mt-14 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12 lg:gap-6">
          {FEATURES.map((feature, index) => {
            const Icon = feature.icon;
            return (
              <motion.div
                key={feature.title}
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
                    : { duration: 0.72, ease: SPRING_EASE, delay: (index % 2) * 0.08 }
                }
                className={feature.spanClass}
              >
                <div className="tg-bezel-dark h-full">
                  <article className="tg-bezel-core-dark flex h-full min-h-[16.5rem] flex-col justify-between p-7 sm:p-8">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3.5">
                        <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F5F1E8]/6 text-[#E2A93B] ring-1 ring-[#F5F1E8]/12">
                          <Icon className="h-5 w-5" strokeWidth={1.3} aria-hidden="true" />
                        </span>
                        <span className="font-nav text-[11px] font-bold tracking-[0.2em] text-[#F5F1E8]/42">
                          {feature.index}
                        </span>
                      </div>

                      <span className="font-nav rounded-full border border-[#7C9A63]/30 bg-[#7C9A63]/10 px-3 py-1 text-[10px] font-semibold tracking-[0.14em] text-[#9EBE82] uppercase">
                        {feature.tag}
                      </span>
                    </div>

                    <div className="mt-10">
                      <h3 className="font-display text-2xl font-medium tracking-[-0.025em] text-[#F5F1E8] sm:text-[1.7rem]">
                        {feature.title}
                      </h3>
                      <p className="mt-3 max-w-[56ch] text-sm leading-[1.7] text-[#F5F1E8]/70">
                        {feature.description}
                      </p>
                    </div>
                  </article>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export default WhyTwiggySection;

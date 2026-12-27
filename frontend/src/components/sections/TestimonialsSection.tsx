import { motion, useReducedMotion } from 'framer-motion';
import { Info, ShieldCheck, Sparkles, Wallet } from 'lucide-react';

interface PreviewHighlight {
  id: string;
  label: string;
  quote: string;
  benefitTitle: string;
  benefitDetail: string;
  icon: typeof ShieldCheck;
}

const SPRING_EASE = [0.32, 0.72, 0, 1] as const;

const PREVIEW_HIGHLIGHTS: readonly PreviewHighlight[] = [
  {
    id: 'dietary-clarity',
    label: 'Sample Product Preview Note',
    quote:
      'Seeing Jain-friendly and allergen status right on the dish card saves guessing before adding anything to my cart.',
    benefitTitle: 'Explicit Dietary & Allergen Labelling',
    benefitDetail:
      'Every menu item surfaces veg type, Jain compatibility, spice level, and declared allergens—or fails closed when allergen metadata is missing.',
    icon: ShieldCheck,
  },
  {
    id: 'ai-transparency',
    label: 'Sample Product Preview Note',
    quote:
      'Asking for spicy vegetarian dishes under ₹300 and inspecting the exact search filters makes the assistant feel dependable.',
    benefitTitle: 'Inspectable Tool Execution',
    benefitDetail:
      'Twiggy Genie displays live MCP tool calls and structured results right beside conversational guidance.',
    icon: Sparkles,
  },
  {
    id: 'checkout-control',
    label: 'Sample Product Preview Note',
    quote:
      'Nothing gets placed until I review the itemized breakdown, ETA, and confirmation preview.',
    benefitTitle: 'Confirmation-First Checkout',
    benefitDetail:
      'Orders require a single-use preview bound to the current cart version, with extra sign-off above ₹2,000.',
    icon: Wallet,
  },
] as const;

export function TestimonialsSection() {
  const prefersReducedMotion = useReducedMotion();
  const [lead, ...companions] = PREVIEW_HIGHLIGHTS;
  const LeadIcon = lead.icon;

  return (
    <section
      id="preview-highlights"
      aria-labelledby="testimonials-heading"
      className="bg-[#F5F1E8] py-24 text-[#16231C] sm:py-32"
    >
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <span className="tg-eyebrow-light">
              <Info className="h-3 w-3 text-[#E2A93B]" strokeWidth={1.6} aria-hidden="true" />
              Sample Product Preview Notes
            </span>
            <h2
              id="testimonials-heading"
              className="font-display mt-5 text-[clamp(2.25rem,4.2vw,3.5rem)] leading-[1.03] font-medium tracking-[-0.03em] text-[#16231C]"
            >
              Good food speaks{' '}
              <em className="font-normal text-[#0F4432] italic">for itself.</em>
            </h2>
          </div>

          <p className="max-w-sm text-xs leading-[1.7] text-[#626B63]">
            Illustrative product walkthrough notes highlighting Twiggy ordering
            guarantees—not third-party customer reviews or fabricated ratings.
          </p>
        </div>

        {/* Asymmetric Editorial Split Quote Gallery */}
        <div className="mt-14 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 24, filter: 'blur(4px)' }}
            whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            viewport={{ once: true, amount: 0.16 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.72, ease: SPRING_EASE }}
            className="lg:col-span-6"
          >
            <div className="tg-bezel-light h-full">
              <article className="flex h-full flex-col justify-between rounded-[calc(2rem-0.375rem)] bg-[#072B20] p-8 text-[#F5F1E8] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] sm:p-10">
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-nav text-[10px] font-bold tracking-[0.18em] text-[#E2A93B] uppercase">
                      {lead.label}
                    </span>
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#F5F1E8]/8 text-[#E2A93B] ring-1 ring-[#F5F1E8]/12">
                      <LeadIcon className="h-4.5 w-4.5" strokeWidth={1.35} aria-hidden="true" />
                    </span>
                  </div>

                  <blockquote className="font-display mt-10 text-2xl leading-[1.28] font-normal text-[#F5F1E8] italic sm:text-[2rem]">
                    &ldquo;{lead.quote}&rdquo;
                  </blockquote>
                </div>

                <div className="mt-12 border-t border-[#F5F1E8]/14 pt-5">
                  <p className="font-nav text-sm font-bold text-[#F5F1E8]">
                    {lead.benefitTitle}
                  </p>
                  <p className="mt-1.5 text-xs leading-[1.7] text-[#F5F1E8]/68">
                    {lead.benefitDetail}
                  </p>
                </div>
              </article>
            </div>
          </motion.div>

          <div className="grid grid-cols-1 gap-6 lg:col-span-6">
            {companions.map((item, idx) => {
              const Icon = item.icon;
              return (
                <motion.div
                  key={item.id}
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
                      : { duration: 0.72, ease: SPRING_EASE, delay: 0.08 + idx * 0.08 }
                  }
                >
                  <div className="tg-bezel-light h-full">
                    <article className="tg-bezel-core-light flex h-full flex-col justify-between p-7 sm:p-8">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-nav text-[10px] font-bold tracking-[0.18em] text-[#626B63] uppercase">
                            {item.label}
                          </span>
                          <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#072B20]/6 text-[#072B20]">
                            <Icon className="h-4 w-4" strokeWidth={1.35} aria-hidden="true" />
                          </span>
                        </div>

                        <blockquote className="font-display mt-6 text-xl leading-[1.35] font-normal text-[#16231C]">
                          &ldquo;{item.quote}&rdquo;
                        </blockquote>
                      </div>

                      <div className="mt-7 border-t border-[#072B20]/8 pt-4">
                        <p className="font-nav text-sm font-bold text-[#072B20]">
                          {item.benefitTitle}
                        </p>
                        <p className="mt-1 text-xs leading-[1.68] text-[#626B63]">
                          {item.benefitDetail}
                        </p>
                      </div>
                    </article>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

export default TestimonialsSection;

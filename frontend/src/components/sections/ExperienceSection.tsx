import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useAppStore } from '../../store/appStore';

const Experience3DScene = lazy(() => import('../three/Experience3DScene'));

interface ShowcaseDish {
  index: number;
  tabLabel: string;
  eyebrow: string;
  title: string;
  description: string;
  highlights: readonly string[];
  geniePrompt: string;
}

const SHOWCASE_DISHES: readonly ShowcaseDish[] = [
  {
    index: 0,
    tabLabel: 'THE STONE BOWL',
    eyebrow: 'Saffron & Charred Spices',
    title: 'Layered Rice & Roasted Tikka.',
    description:
      'Basmati saffron grain, spiced grilled medallions, and warm chili glaze assembled layer by layer with deterministic allergen and dietary guardrails.',
    highlights: [
      'Veg, Jain, and spice-level filtering evaluated before cart mutation',
      'Full itemized breakdown and ETA preview before placement',
    ],
    geniePrompt: 'Find me a spiced paneer or tikka rice bowl under ₹350.',
  },
  {
    index: 1,
    tabLabel: 'THE STEAMER',
    eyebrow: 'Delicate Craft & Broth',
    title: 'Hand-Pleated Bamboo Steamer.',
    description:
      'Twelve steamed dumplings arranged over parchment with chili-soy dip and crisp scallions—inspectable down to prep minutes and declared allergens.',
    highlights: [
      'Real-time MCP tool calls show every filter applied by Twiggy Genie',
      'Fail-closed protection flags unverified allergen metadata automatically',
    ],
    geniePrompt: 'Show me Chinese dishes with fast delivery under 35 minutes.',
  },
  {
    index: 2,
    tabLabel: 'THE CRUNCH BUCKET',
    eyebrow: 'Golden Crisp & Glaze',
    title: 'Skillet Crunch & Sesame Finish.',
    description:
      'Crispy glazed bites tossed with toasted sesame and scallion rings, backed by transparent pricing and single-use backend checkout confirmation.',
    highlights: [
      'Cart version tracking invalidates stale previews automatically',
      'Extra confirmation check enforced on orders exceeding ₹2,000',
    ],
    geniePrompt: 'Find me crispy starters or street food under ₹300.',
  },
] as const;

const DISH_SWEET_SPOTS = [0.14, 0.5, 0.86] as const;

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function computeDishProgress(progress: number, idx: number): number {
  if (progress >= 1) return 1;
  if (idx === 0) return clamp01(progress / 0.34);
  if (idx === 1) return clamp01((progress - 0.34) / 0.33);
  return clamp01((progress - 0.67) / 0.33);
}

function Experience3DFallback() {
  return (
    <div
      className="flex h-full w-full items-center justify-center bg-[#041B14] p-8 text-[#F5F1E8]"
      aria-label="Interactive culinary craft preview"
    >
      <div className="text-center">
        <div className="mx-auto h-28 w-28 rounded-full border border-[#E2A93B]/40 bg-[#0F4432]/65" />
        <p className="font-nav mt-4 text-[10px] font-semibold tracking-[0.18em] text-[#E2A93B] uppercase">
          Preparing 3D Dish Showcase
        </p>
      </div>
    </div>
  );
}

export function ExperienceSection() {
  const prefersReducedMotion = useReducedMotion();
  const token = useAppStore((s) => s.token);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);
  const setGeniePromptDraft = useAppStore((s) => s.setGeniePromptDraft);

  const [activeIdx, setActiveIdx] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [dishScrollProgress, setDishScrollProgress] = useState(0);
  const [isDesktopSticky, setIsDesktopSticky] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : false,
  );
  const [isShowcaseVisible, setIsShowcaseVisible] = useState(false);
  const [revealedMap, setRevealedMap] = useState<Record<number, boolean>>(() =>
    prefersReducedMotion ? { 0: true, 1: true, 2: true } : ({} as Record<number, boolean>),
  );
  const [underlineStyle, setUnderlineStyle] = useState<{
    left: number;
    width: number;
    visible: boolean;
  }>({ left: 0, width: 0, visible: false });

  const sectionRef = useRef<HTMLElement | null>(null);
  const showcaseRef = useRef<HTMLDivElement | null>(null);
  const tabListRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const programmaticLockRef = useRef<{ idx: number; until: number } | null>(null);

  const measureUnderline = useCallback(() => {
    const container = tabListRef.current;
    const activeTab = tabRefs.current[activeIdx];
    if (!container || !activeTab) {
      setUnderlineStyle((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const left = activeTab.offsetLeft;
    const width = activeTab.offsetWidth;
    setUnderlineStyle((prev) => {
      if (prev.left === left && prev.width === width && prev.visible) {
        return prev;
      }
      return { left, width, visible: width > 0 };
    });
  }, [activeIdx]);

  useEffect(() => {
    measureUnderline();
    window.addEventListener('resize', measureUnderline);

    let cancelled = false;
    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) {
          measureUnderline();
        }
      });
    }

    return () => {
      cancelled = true;
      window.removeEventListener('resize', measureUnderline);
    };
  }, [measureUnderline]);

  useEffect(() => {
    const updateBreakpoint = () => {
      setIsDesktopSticky(window.innerWidth >= 1024);
    };
    updateBreakpoint();
    window.addEventListener('resize', updateBreakpoint);
    return () => window.removeEventListener('resize', updateBreakpoint);
  }, []);

  // Keep desktop sticky 3D scroll runway active even under prefers-reduced-motion
  useEffect(() => {
    if (!isDesktopSticky) {
      setScrollProgress(0);
      setDishScrollProgress(0);
      return;
    }

    let rafId = 0;

    const updateFromScroll = () => {
      rafId = 0;
      const sectionEl = sectionRef.current;
      if (!sectionEl) return;

      const rect = sectionEl.getBoundingClientRect();
      const scrollableDistance = Math.max(1, rect.height - window.innerHeight);
      const progress = clamp01(-rect.top / scrollableDistance);
      const mappedIdx = progress < 0.34 ? 0 : progress < 0.67 ? 1 : 2;

      setScrollProgress(progress);

      const lock = programmaticLockRef.current;
      if (lock && performance.now() < lock.until) {
        setDishScrollProgress(computeDishProgress(progress, lock.idx));
        if (mappedIdx === lock.idx) {
          programmaticLockRef.current = null;
        }
        return;
      }

      programmaticLockRef.current = null;
      setDishScrollProgress(computeDishProgress(progress, mappedIdx));
      setActiveIdx((prev) => (prev === mappedIdx ? prev : mappedIdx));
    };

    const onScroll = () => {
      if (rafId === 0) {
        rafId = window.requestAnimationFrame(updateFromScroll);
      }
    };

    updateFromScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [isDesktopSticky]);

  useEffect(() => {
    const el = showcaseRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsShowcaseVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setIsShowcaseVisible(entry.isIntersecting);
        }
      },
      { threshold: 0.15 },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Functional guard prevents Maximum update depth exceeded under prefers-reduced-motion
  useEffect(() => {
    if (prefersReducedMotion) {
      setRevealedMap((prev) =>
        prev[0] && prev[1] && prev[2] ? prev : { 0: true, 1: true, 2: true },
      );
      return;
    }
    if (!isShowcaseVisible || revealedMap[activeIdx]) {
      return;
    }
    const timer = window.setTimeout(() => {
      setRevealedMap((prev) => (prev[activeIdx] ? prev : { ...prev, [activeIdx]: true }));
    }, 2600);
    return () => window.clearTimeout(timer);
  }, [activeIdx, isShowcaseVisible, prefersReducedMotion, revealedMap]);

  const handleBuildStage = useCallback(
    (dishIndex: number, stage: 'building' | 'burst' | 'done') => {
      if (stage === 'burst' || stage === 'done') {
        setRevealedMap((prev) =>
          prev[dishIndex] ? prev : { ...prev, [dishIndex]: true },
        );
      }
    },
    [],
  );

  const selectDish = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(SHOWCASE_DISHES.length - 1, targetIdx));
      setActiveIdx(clamped);

      if (window.innerWidth >= 1024 && sectionRef.current) {
        const rect = sectionRef.current.getBoundingClientRect();
        const sectionTop = window.scrollY + rect.top;
        const scrollableDistance = Math.max(0, rect.height - window.innerHeight);
        if (scrollableDistance > 0) {
          const sweetSpot = DISH_SWEET_SPOTS[clamped];
          const targetScrollY = sectionTop + scrollableDistance * sweetSpot;
          programmaticLockRef.current = {
            idx: clamped,
            until: performance.now() + 750,
          };
          window.scrollTo({
            top: targetScrollY,
            behavior: prefersReducedMotion ? 'auto' : 'smooth',
          });
        }
      }
    },
    [prefersReducedMotion],
  );

  const handleStepNext = () => {
    selectDish((activeIdx + 1) % SHOWCASE_DISHES.length);
  };

  const handleShowcaseKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectDish(Math.min(SHOWCASE_DISHES.length - 1, activeIdx + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectDish(Math.max(0, activeIdx - 1));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      selectDish((activeIdx + 1) % SHOWCASE_DISHES.length);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      selectDish(
        (activeIdx - 1 + SHOWCASE_DISHES.length) % SHOWCASE_DISHES.length,
      );
    }
  };

  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (touch) touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = e.changedTouches[0];
    if (!start || !touch) return;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    if (Math.max(absX, absY) < 40) return;

    if (absY >= absX) {
      selectDish(
        dy < 0
          ? Math.min(SHOWCASE_DISHES.length - 1, activeIdx + 1)
          : Math.max(0, activeIdx - 1),
      );
    } else {
      selectDish(
        dx < 0
          ? (activeIdx + 1) % SHOWCASE_DISHES.length
          : (activeIdx - 1 + SHOWCASE_DISHES.length) % SHOWCASE_DISHES.length,
      );
    }
  };

  const handleDishCta = (prompt: string) => {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    setGeniePromptDraft(prompt);
    document.getElementById('ai-assistant')?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  };

  const isLastDish = activeIdx === SHOWCASE_DISHES.length - 1;
  const barPercent = isDesktopSticky
    ? Math.max(8, Math.round(scrollProgress * 100))
    : Math.round(((activeIdx + 1) / SHOWCASE_DISHES.length) * 100);

  return (
    <section
      ref={sectionRef}
      id="experience"
      aria-labelledby="experience-heading"
      className="overflow-x-clip bg-[#F5F1E8] py-24 text-[#16231C] sm:py-32 lg:min-h-[280vh] lg:py-20"
    >
      <div className="mx-auto max-w-7xl px-5 sm:px-8 lg:sticky lg:top-24">
        <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="tg-eyebrow-light">Interactive 3D Culinary Craft</span>
            <h2
              id="experience-heading"
              className="font-display mt-4 text-[clamp(2.1rem,4vw,3.35rem)] leading-[1.04] font-medium tracking-[-0.03em] text-[#16231C]"
            >
              More than just another{' '}
              <em className="font-normal text-[#0F4432] italic">order.</em>
            </h2>
          </div>
          <p className="max-w-md text-sm leading-[1.68] text-[#626B63]">
            Scroll or switch tabs to watch three signature preparations assemble
            live in 3D, paired with transparent ordering rules.
          </p>
        </div>

        {/* Double-Bezel gallery showcase shell */}
        <div className="tg-bezel-light">
          <div
            ref={showcaseRef}
            tabIndex={0}
            onKeyDown={handleShowcaseKeyDown}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            aria-label="Interactive 3-dish showcase. Scroll, use arrow keys, or click tabs to switch dishes."
            className="grid grid-cols-1 overflow-hidden rounded-[calc(2rem-0.375rem)] bg-[#041B14] text-[#F5F1E8] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E2A93B] lg:grid-cols-12"
          >
            {/* Left 3D scene */}
            <div className="relative h-[340px] w-full bg-[#041B14] sm:h-[420px] lg:col-span-6 lg:h-[500px]">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(circle at 50% 48%, rgba(15, 68, 50, 0.55), transparent 68%)',
                }}
              />
              <Suspense fallback={<Experience3DFallback />}>
                <Experience3DScene
                  activeDishIndex={activeIdx}
                  scrollProgress={scrollProgress}
                  dishScrollProgress={dishScrollProgress}
                  onBuildStage={handleBuildStage}
                  className="h-full w-full"
                />
              </Suspense>
            </div>

            {/* Right stepped dish showcase */}
            <div className="flex flex-col justify-between bg-gradient-to-br from-[#072B20] to-[#041B14] p-6 sm:p-10 lg:col-span-6">
              {/* 3 Dish Tabs with hairlines & sliding brass underline */}
              <div
                ref={tabListRef}
                role="tablist"
                aria-label="Signature 3D dishes"
                className="font-nav relative flex items-center border-b border-[#F5F1E8]/14 pb-3"
              >
                {SHOWCASE_DISHES.map((dish, idx) => {
                  const isSelected = activeIdx === idx;
                  return (
                    <div key={dish.tabLabel} className="flex items-center">
                      {idx > 0 && (
                        <span
                          aria-hidden="true"
                          className="mx-2.5 h-3.5 w-[1px] bg-[#F5F1E8]/28 sm:mx-3.5"
                        />
                      )}
                      <button
                        ref={(el) => {
                          tabRefs.current[idx] = el;
                        }}
                        role="tab"
                        type="button"
                        id={`experience-tab-${idx}`}
                        aria-selected={isSelected}
                        aria-controls={`experience-panel-${idx}`}
                        onClick={() => selectDish(idx)}
                        className={`cursor-pointer py-1 text-[10px] font-bold tracking-[0.15em] uppercase transition-colors sm:text-[11px] ${
                          isSelected
                            ? 'text-[#E2A93B]'
                            : 'text-[#F5F1E8]/55 hover:text-[#F5F1E8]'
                        }`}
                      >
                        {dish.tabLabel}
                      </button>
                    </div>
                  );
                })}

                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-0 left-0 h-[1.5px] rounded-full bg-[#E2A93B]"
                  style={{
                    width: `${underlineStyle.width}px`,
                    transform: `translateX(${underlineStyle.left}px)`,
                    opacity: underlineStyle.visible ? 1 : 0,
                    transition: prefersReducedMotion
                      ? 'none'
                      : 'transform 0.55s cubic-bezier(0.32, 0.72, 0, 1), width 0.55s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.2s ease',
                  }}
                />
              </div>

              {/* Fixed-height stepped vertical slide stage */}
              <div className="relative mt-6 h-[310px] overflow-hidden sm:h-[325px]">
                <div
                  className="h-full"
                  style={{
                    transform: `translateY(-${activeIdx * 100}%)`,
                    transition: prefersReducedMotion
                      ? 'none'
                      : 'transform 0.8s cubic-bezier(0.65, 0, 0.35, 1)',
                  }}
                >
                  {SHOWCASE_DISHES.map((dish, idx) => {
                    const isRevealed = Boolean(
                      prefersReducedMotion || revealedMap[idx],
                    );
                    const revealTransition = (delayMs: number) =>
                      prefersReducedMotion
                        ? 'none'
                        : `opacity 0.4s ease-out ${delayMs}ms, transform 0.4s ease-out ${delayMs}ms`;

                    return (
                      <div
                        key={dish.tabLabel}
                        id={`experience-panel-${idx}`}
                        role="tabpanel"
                        aria-labelledby={`experience-tab-${idx}`}
                        aria-hidden={activeIdx !== idx}
                        className="flex h-full flex-col justify-between py-1"
                      >
                        <div>
                          <p
                            className="font-nav text-[10px] font-bold tracking-[0.2em] text-[#9EBE82] uppercase"
                            style={{
                              opacity: isRevealed ? 1 : 0,
                              transform: isRevealed ? 'translateY(0)' : 'translateY(8px)',
                              transition: revealTransition(0),
                            }}
                          >
                            {dish.eyebrow}
                          </p>

                          <h3
                            className="font-display mt-3 text-2xl leading-[1.12] font-medium tracking-[-0.025em] text-[#F5F1E8] sm:text-3xl"
                            style={{
                              opacity: isRevealed ? 1 : 0,
                              transform: isRevealed ? 'translateY(0)' : 'translateY(10px)',
                              transition: revealTransition(50),
                            }}
                          >
                            {dish.title}
                          </h3>

                          <p
                            className="mt-3 text-sm leading-[1.7] text-[#F5F1E8]/72"
                            style={{
                              opacity: isRevealed ? 1 : 0,
                              transform: isRevealed ? 'translateY(0)' : 'translateY(10px)',
                              transition: revealTransition(90),
                            }}
                          >
                            {dish.description}
                          </p>

                          <ul
                            className="mt-4 space-y-2.5"
                            style={{
                              opacity: isRevealed ? 1 : 0,
                              transform: isRevealed ? 'translateY(0)' : 'translateY(10px)',
                              transition: revealTransition(120),
                            }}
                          >
                            {dish.highlights.map((item) => (
                              <li
                                key={item}
                                className="flex items-start gap-2.5 text-xs text-[#F5F1E8]/80 sm:text-[13px]"
                              >
                                <CheckCircle2
                                  className="mt-0.5 h-4 w-4 shrink-0 text-[#E2A93B]"
                                  strokeWidth={1.35}
                                  aria-hidden="true"
                                />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div
                          className="pt-3"
                          style={{
                            opacity: isRevealed ? 1 : 0,
                            transform: isRevealed ? 'translateY(0)' : 'translateY(8px)',
                            transition: revealTransition(140),
                          }}
                        >
                          <button
                            type="button"
                            tabIndex={activeIdx === idx ? 0 : -1}
                            onClick={() => handleDishCta(dish.geniePrompt)}
                            className="tg-btn-brass"
                          >
                            <span>
                              {token ? 'Try in Twiggy Genie' : 'Experience Twiggy'}
                            </span>
                            <span className="tg-btn-icon" aria-hidden="true">
                              <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} />
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Bottom stepping & scroll progress bar */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#F5F1E8]/12 pt-4">
                <div className="flex flex-1 items-center gap-3.5">
                  <span className="font-price shrink-0 text-xs font-semibold text-[#F5F1E8]">
                    0{activeIdx + 1} / 0{SHOWCASE_DISHES.length}
                  </span>
                  <div className="hidden flex-col gap-1.5 sm:flex sm:max-w-[210px] sm:flex-1">
                    <span className="font-nav text-[10px] font-medium tracking-[0.06em] text-[#F5F1E8]/55">
                      {isDesktopSticky
                        ? 'Scroll to explore all 3 dishes'
                        : 'Select a tab to preview'}
                    </span>
                    <div
                      aria-hidden="true"
                      className="h-[2px] w-full overflow-hidden rounded-full bg-[#F5F1E8]/12"
                    >
                      <div
                        className="h-full rounded-full bg-[#E2A93B] transition-[transform] duration-150 ease-out"
                        style={{
                          transform: `scaleX(${barPercent / 100})`,
                          transformOrigin: 'left center',
                        }}
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleStepNext}
                  aria-label={isLastDish ? 'Back to top' : 'Next dish'}
                  className="font-nav inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#F5F1E8]/22 bg-[#F5F1E8]/5 px-4 py-1.5 text-[11px] font-semibold text-[#F5F1E8] transition-all duration-300 hover:border-[#E2A93B]/60 hover:text-[#E2A93B] active:scale-[0.98]"
                >
                  <span>{isLastDish ? 'First Dish' : 'Next Dish'}</span>
                  {isLastDish ? (
                    <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default ExperienceSection;

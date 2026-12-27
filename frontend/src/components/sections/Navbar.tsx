import { useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  PackageCheck,
  ShoppingBag,
  Sparkles,
  UserCheck,
  UserRound,
} from 'lucide-react';
import { useAppStore } from '../../store/appStore';

export interface NavbarProps {
  onOpenOrderTracker?: () => void;
}

const UNAUTH_NAV_LINKS = [
  { label: 'Home', href: '#home' },
  { label: 'Explore', href: '#explore' },
  { label: 'Craft', href: '#experience' },
  { label: 'Notes', href: '#preview-highlights' },
] as const;

const AUTH_NAV_LINKS = [
  { label: 'Twiggy Genie', href: '#ai-assistant' },
  { label: 'Restaurants', href: '#restaurants' },
  { label: 'Dishes', href: '#featured' },
  { label: 'Connect MCP', href: '#connect-mcp' },
] as const;

export function Navbar({ onOpenOrderTracker }: NavbarProps = {}) {
  const prefersReducedMotion = useReducedMotion();
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const token = useAppStore((s) => s.token);
  const user = useAppStore((s) => s.user);
  const cart = useAppStore((s) => s.cart);
  const activeOrderId = useAppStore((s) => s.activeOrderId);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);
  const setCartDrawerOpen = useAppStore((s) => s.setCartDrawerOpen);
  const setOrderTrackerOpen = useAppStore((s) => s.setOrderTrackerOpen);

  const navLinks = token ? AUTH_NAV_LINKS : UNAUTH_NAV_LINKS;
  const [activeHref, setActiveHref] = useState<string>(navLinks[0].href);
  const [underlineStyle, setUnderlineStyle] = useState<{
    left: number;
    width: number;
    visible: boolean;
  }>({ left: 0, width: 0, visible: false });

  const navRef = useRef<HTMLElement | null>(null);
  const linkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});

  const itemCount =
    cart?.items.reduce((total, item) => total + item.quantity, 0) ?? 0;

  useEffect(() => {
    setActiveHref(token ? AUTH_NAV_LINKS[0].href : UNAUTH_NAV_LINKS[0].href);
  }, [token]);

  const measureUnderline = useCallback(() => {
    const navEl = navRef.current;
    const activeEl = linkRefs.current[activeHref];
    if (!navEl || !activeEl) {
      setUnderlineStyle((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const left = activeEl.offsetLeft;
    const width = activeEl.offsetWidth;
    setUnderlineStyle((prev) => {
      if (prev.left === left && prev.width === width && prev.visible) {
        return prev;
      }
      return { left, width, visible: width > 0 };
    });
  }, [activeHref]);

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
  }, [measureUnderline, navLinks]);

  useEffect(() => {
    const links = token ? AUTH_NAV_LINKS : UNAUTH_NAV_LINKS;
    const elements: Array<{ href: string; el: HTMLElement }> = [];
    for (const link of links) {
      const el = document.getElementById(link.href.slice(1));
      if (el) {
        elements.push({ href: link.href, el });
      }
    }
    if (elements.length === 0) return;

    const visibleRatios = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          visibleRatios.set(`#${entry.target.id}`, entry.isIntersecting ? entry.intersectionRatio : 0);
        }
        if (window.scrollY < 48) {
          setActiveHref(links[0].href);
          return;
        }
        let bestHref: string | null = null;
        let bestRatio = 0;
        for (const { href } of elements) {
          const ratio = visibleRatios.get(href) ?? 0;
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestHref = href;
          }
        }
        if (bestHref) {
          setActiveHref(bestHref);
        }
      },
      {
        rootMargin: '-22% 0px -58% 0px',
        threshold: [0, 0.15, 0.35, 0.6],
      },
    );

    for (const { el } of elements) observer.observe(el);
    return () => observer.disconnect();
  }, [token]);

  useEffect(() => {
    const onScroll = () => {
      setIsScrolled(window.scrollY > 36);
      if (window.scrollY < 48) {
        setActiveHref(token ? AUTH_NAV_LINKS[0].href : UNAUTH_NAV_LINKS[0].href);
      }
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [token]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const handleOpenTracker = () => {
    setOrderTrackerOpen(true);
    onOpenOrderTracker?.();
    setMobileOpen(false);
  };

  const handleOpenAuth = () => {
    setAuthModalOpen(true);
    setMobileOpen(false);
  };

  const profileLabel = user
    ? `${user.city} · ${user.diet.toUpperCase()}`
    : token
      ? 'Profile'
      : 'Sign In';

  return (
    <>
      <header className="pointer-events-none fixed top-0 right-0 left-0 z-40 px-4 pt-4 sm:px-6 sm:pt-5">
        <div
          className={`pointer-events-auto mx-auto flex max-w-6xl items-center justify-between gap-4 rounded-full border px-3 py-2 pl-3.5 transition-all duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] sm:px-4 sm:py-2.5 sm:pl-5 ${
            isScrolled || token
              ? 'border-[#F5F1E8]/15 bg-[#041B14]/88 text-[#F5F1E8] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_20px_50px_-20px_rgba(4,27,20,0.62)] backdrop-blur-2xl'
              : 'border-[#F5F1E8]/14 bg-[#072B20]/55 text-[#F5F1E8] shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_14px_34px_-18px_rgba(0,0,0,0.35)] backdrop-blur-xl'
          }`}
        >
          {/* Brand Wordmark */}
          <a
            href={token ? '#ai-assistant' : '#home'}
            className="flex shrink-0 items-center gap-2.5 rounded-full py-0.5 pr-2 transition-opacity duration-300 hover:opacity-90"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#E2A93B] text-[#041B14] shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]">
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
            </span>
            <span className="font-display text-lg font-medium tracking-[-0.025em] text-[#F5F1E8]">
              Twiggy
            </span>
          </a>

          {/* Centered Desktop Nav Links with Sliding Brass Indicator */}
          <nav
            ref={navRef}
            aria-label="Primary navigation"
            className="font-nav relative hidden items-center gap-7 py-1 text-[13px] font-medium tracking-[0.02em] lg:flex"
          >
            {navLinks.map((link) => {
              const isActive = activeHref === link.href;
              return (
                <a
                  key={link.href}
                  ref={(el) => {
                    linkRefs.current[link.href] = el;
                  }}
                  href={link.href}
                  onClick={() => setActiveHref(link.href)}
                  aria-current={isActive ? 'location' : undefined}
                  className={`py-1 transition-colors duration-300 ${
                    isActive
                      ? 'text-[#E2A93B]'
                      : 'text-[#F5F1E8]/78 hover:text-[#F5F1E8]'
                  }`}
                >
                  {link.label}
                </a>
              );
            })}

            <span
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-0.5 left-0 h-[1.5px] rounded-full bg-[#E2A93B]"
              style={{
                width: `${underlineStyle.width}px`,
                transform: `translateX(${underlineStyle.left}px)`,
                opacity: underlineStyle.visible ? 1 : 0,
                transition: prefersReducedMotion
                  ? 'none'
                  : 'transform 0.55s cubic-bezier(0.32, 0.72, 0, 1), width 0.55s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.25s ease',
              }}
            />
          </nav>

          {/* Desktop Right Controls */}
          <div className="font-nav hidden shrink-0 items-center gap-2 lg:flex">
            {token && activeOrderId && (
              <button
                type="button"
                onClick={handleOpenTracker}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#E2A93B]/35 bg-[#E2A93B]/10 px-3.5 py-2 text-xs font-semibold text-[#E2A93B] transition-all duration-300 hover:bg-[#E2A93B]/20 active:scale-[0.98]"
              >
                <PackageCheck className="h-3.5 w-3.5" strokeWidth={1.4} aria-hidden="true" />
                Track
              </button>
            )}

            <button
              type="button"
              onClick={handleOpenAuth}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#F5F1E8]/14 bg-[#F5F1E8]/6 px-3.5 py-2 text-xs font-semibold text-[#F5F1E8]/90 transition-all duration-300 hover:border-[#E2A93B]/45 hover:bg-[#F5F1E8]/12 active:scale-[0.98]"
            >
              {token ? (
                <UserCheck className="h-3.5 w-3.5 text-[#7C9A63]" strokeWidth={1.4} aria-hidden="true" />
              ) : (
                <UserRound className="h-3.5 w-3.5 text-[#E2A93B]" strokeWidth={1.4} aria-hidden="true" />
              )}
              <span>{profileLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              aria-label={`Open cart (${itemCount} items)`}
              className="group relative inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#E2A93B] py-1.5 pr-1.5 pl-4 text-xs font-bold text-[#041B14] shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-[#EAB956] active:scale-[0.98]"
            >
              <span>Bag</span>
              <span
                aria-live="polite"
                className="font-price inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[#041B14] px-1.5 text-[11px] font-bold text-[#F5F1E8] transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:scale-105"
              >
                {itemCount}
              </span>
            </button>
          </div>

          {/* Mobile Controls + Morphing 2-line Hamburger */}
          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              aria-label={`Open cart (${itemCount} items)`}
              className="relative inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#E2A93B] text-[#041B14] active:scale-[0.96]"
            >
              <ShoppingBag className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              {itemCount > 0 && (
                <span className="font-price absolute -top-1 -right-1 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-[#041B14] px-1 text-[10px] font-bold text-[#F5F1E8] ring-1 ring-[#E2A93B]/60">
                  {itemCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav-overlay"
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="relative inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#F5F1E8]/18 bg-[#F5F1E8]/8 text-[#F5F1E8] active:scale-[0.96]"
            >
              <span
                aria-hidden="true"
                className={`absolute h-[1.5px] w-4 rounded-full bg-current transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                  mobileOpen ? 'translate-y-0 rotate-45' : '-translate-y-1.5'
                }`}
              />
              <span
                aria-hidden="true"
                className={`absolute h-[1.5px] w-4 rounded-full bg-current transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                  mobileOpen ? 'translate-y-0 -rotate-45' : 'translate-y-1.5'
                }`}
              />
            </button>
          </div>
        </div>
      </header>

      {/* Full-Screen Glassmorphic Mobile Drawer with Staggered Mask Reveals */}
      <div
        id="mobile-nav-overlay"
        inert={!mobileOpen}
        className={`fixed inset-0 z-30 flex flex-col justify-between bg-[#041B14]/94 px-6 pt-28 pb-10 text-[#F5F1E8] backdrop-blur-3xl transition-all duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] lg:hidden ${
          mobileOpen
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0'
        }`}
      >
        <nav aria-label="Mobile navigation" className="flex flex-col gap-3">
          {navLinks.map((link, idx) => {
            const isActive = activeHref === link.href;
            return (
              <div key={link.href} className="overflow-hidden py-1">
                <a
                  href={link.href}
                  tabIndex={mobileOpen ? 0 : -1}
                  onClick={() => {
                    setActiveHref(link.href);
                    setMobileOpen(false);
                  }}
                  style={{
                    transitionDelay: prefersReducedMotion
                      ? '0ms'
                      : `${mobileOpen ? 70 + idx * 55 : 0}ms`,
                  }}
                  className={`font-display block text-4xl font-medium tracking-tight transition-all duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                    mobileOpen
                      ? 'translate-y-0 opacity-100'
                      : 'translate-y-10 opacity-0'
                  } ${isActive ? 'text-[#E2A93B] italic' : 'text-[#F5F1E8]'}`}
                >
                  {link.label}
                </a>
              </div>
            );
          })}
        </nav>

        <div className="font-nav space-y-3 border-t border-[#F5F1E8]/12 pt-6">
          {token && activeOrderId && (
            <button
              type="button"
              tabIndex={mobileOpen ? 0 : -1}
              onClick={handleOpenTracker}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-[#E2A93B]/35 bg-[#E2A93B]/10 py-3.5 text-sm font-semibold text-[#E2A93B]"
            >
              <PackageCheck className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
              Track Active Order
            </button>
          )}
          <button
            type="button"
            tabIndex={mobileOpen ? 0 : -1}
            onClick={handleOpenAuth}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#E2A93B] py-3.5 text-sm font-bold text-[#041B14]"
          >
            {token ? (
              <UserCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <UserRound className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            )}
            {profileLabel}
          </button>
        </div>
      </div>
    </>
  );
}

export default Navbar;

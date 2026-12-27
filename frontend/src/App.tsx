import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, LogIn, X } from 'lucide-react';
import { ApiClientError, getCart, getMe, listOrders } from './api/client';
import { AiOrderingSection } from './components/commerce/AiOrderingSection';
import { AuthModal } from './components/commerce/AuthModal';
import { CartDrawer } from './components/commerce/CartDrawer';
import { CheckoutConfirmModal } from './components/commerce/CheckoutConfirmModal';
import { ConnectMcpSection } from './components/commerce/ConnectMcpSection';
import { MenuModal } from './components/commerce/MenuModal';
import { OAuthConsentPage } from './components/commerce/OAuthConsentPage';
import { OrderTrackerModal } from './components/commerce/OrderTrackerModal';
import { CategoriesSection } from './components/sections/CategoriesSection';
import { ExperienceSection } from './components/sections/ExperienceSection';
import { FeaturedDishesSection } from './components/sections/FeaturedDishesSection';
import { FinalCtaFooter } from './components/sections/FinalCtaFooter';
import { HeroSection } from './components/sections/HeroSection';
import { Navbar } from './components/sections/Navbar';
import { RestaurantsSection } from './components/sections/RestaurantsSection';
import { TestimonialsSection } from './components/sections/TestimonialsSection';
import { WhyTwiggySection } from './components/sections/WhyTwiggySection';
import { useAppStore } from './store/appStore';
import type { OrderStatus } from './types/api';

const ACTIVE_ORDER_STATUSES = new Set<OrderStatus>([
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
]);

export function App() {
  if (window.location.pathname === '/oauth/consent') {
    return <OAuthConsentPage />;
  }

  return <TwiggyAppShell />;
}

function TwiggyAppShell() {
  const queryClient = useQueryClient();

  const token = useAppStore((s) => s.token);
  const isUnauthorized = useAppStore((s) => s.isUnauthorized);
  const lastError = useAppStore((s) => s.lastError);
  const activeOrderId = useAppStore((s) => s.activeOrderId);
  const setActiveOrderId = useAppStore((s) => s.setActiveOrderId);
  const setActiveMenuRestaurantId = useAppStore(
    (s) => s.setActiveMenuRestaurantId,
  );
  const setCheckoutModalOpen = useAppStore((s) => s.setCheckoutModalOpen);
  const setOrderTrackerOpen = useAppStore((s) => s.setOrderTrackerOpen);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);
  const setLastError = useAppStore((s) => s.setLastError);

  const meQuery = useQuery({
    queryKey: ['me', token],
    queryFn: ({ signal }) => getMe(signal),
    enabled: Boolean(token),
    retry: false,
  });

  const cartQuery = useQuery({
    queryKey: ['cart', token],
    queryFn: ({ signal }) => getCart(signal),
    enabled: Boolean(token),
    retry: false,
  });

  const ordersQuery = useQuery({
    queryKey: ['orders', token],
    queryFn: ({ signal }) => listOrders(signal),
    enabled: Boolean(token),
    retry: false,
  });

  const hydrationErrorRef = useRef(false);
  const hydrationError =
    meQuery.error ?? cartQuery.error ?? ordersQuery.error ?? null;

  useEffect(() => {
    if (!token) {
      if (hydrationErrorRef.current) {
        hydrationErrorRef.current = false;
        setLastError(null);
      }
      return;
    }

    if (hydrationError) {
      if (
        hydrationError instanceof ApiClientError &&
        (hydrationError.status === 401 ||
          hydrationError.errorCode === 'UNAUTHORIZED')
      ) {
        return;
      }
      hydrationErrorRef.current = true;
      setLastError({
        error_code:
          hydrationError instanceof ApiClientError
            ? hydrationError.errorCode
            : 'HYDRATION_ERROR',
        message:
          hydrationError instanceof Error
            ? hydrationError.message
            : 'Failed to load your account data.',
      });
      return;
    }

    if (
      hydrationErrorRef.current &&
      meQuery.isSuccess &&
      cartQuery.isSuccess &&
      ordersQuery.isSuccess
    ) {
      hydrationErrorRef.current = false;
      setLastError(null);
    }
  }, [
    token,
    hydrationError,
    meQuery.isSuccess,
    cartQuery.isSuccess,
    ordersQuery.isSuccess,
    setLastError,
  ]);

  useEffect(() => {
    if (!token) {
      return;
    }
    const orders = ordersQuery.data;
    if (!orders) {
      return;
    }
    if (orders.length === 0) {
      if (activeOrderId !== null) {
        setActiveOrderId(null);
      }
      return;
    }

    const currentValid = activeOrderId
      ? orders.find((o) => o.order_id === activeOrderId)
      : undefined;

    if (currentValid) {
      return;
    }

    const activeOrder = orders.find((o) => ACTIVE_ORDER_STATUSES.has(o.status));
    setActiveOrderId((activeOrder ?? orders[0]).order_id);
  }, [token, ordersQuery.data, activeOrderId, setActiveOrderId]);

  const prevTokenRef = useRef<string | null>(token);

  useEffect(() => {
    if (!prevTokenRef.current && token) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    prevTokenRef.current = token;
  }, [token]);

  useEffect(() => {
    if (!token) {
      queryClient.removeQueries({ queryKey: ['me'] });
      queryClient.removeQueries({ queryKey: ['cart'] });
      queryClient.removeQueries({ queryKey: ['orders'] });
    }
  }, [token, queryClient]);

  const showBanner = Boolean(lastError || isUnauthorized);

  return (
    <div className="min-h-screen bg-[#F5F1E8] text-[#16231C]">
      <div className="tg-grain-overlay" aria-hidden="true" />
      <a
        href="#main-content"
        className="font-nav sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[70] focus:rounded-full focus:bg-[#E2A93B] focus:px-4 focus:py-2 focus:text-xs focus:font-bold focus:text-[#041B14]"
      >
        Skip to main content
      </a>

      <Navbar onOpenOrderTracker={() => setOrderTrackerOpen(true)} />

      {showBanner && (
        <div
          role="alert"
          aria-live="polite"
          className="fixed right-4 bottom-5 left-4 z-50 mx-auto max-w-md rounded-2xl border border-[#E2A93B]/35 bg-[#041B14]/94 px-4 py-3 text-[#F5F1E8] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_20px_50px_-15px_rgba(0,0,0,0.6)] backdrop-blur-xl sm:left-auto sm:mx-0"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F6B51B]" />
              <div className="text-xs sm:text-sm">
                <p className="font-nav font-semibold text-[#F6B51B]">
                  {isUnauthorized && !lastError
                    ? 'Session expired or unauthorized'
                    : lastError?.error_code}
                </p>
                <p className="mt-0.5 text-[#F7F5ED]/85">
                  {lastError?.message ??
                    'Your session is no longer active. Sign in or create a quick demo profile to continue.'}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {isUnauthorized && (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="font-nav inline-flex items-center gap-1 rounded-full bg-[#F6B51B] px-3 py-1 text-xs font-bold text-[#04291F] transition hover:brightness-105"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign In
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => {
                  setLastError(null);
                  if (isUnauthorized) {
                    useAppStore.setState({ isUnauthorized: false });
                  }
                }}
                className="rounded-full p-1 text-[#F7F5ED]/70 transition hover:bg-white/10 hover:text-[#F7F5ED]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      <main id="main-content">
        {token ? (
          <>
            <AiOrderingSection
              onOpenCheckout={() => setCheckoutModalOpen(true)}
              onOpenMenu={(restaurantId) =>
                setActiveMenuRestaurantId(restaurantId)
              }
            />
            <RestaurantsSection
              onOpenMenu={(restaurantId) =>
                setActiveMenuRestaurantId(restaurantId)
              }
            />
            <FeaturedDishesSection
              onOpenMenu={(restaurantId) =>
                setActiveMenuRestaurantId(restaurantId)
              }
            />
            <ConnectMcpSection />
          </>
        ) : (
          <>
            <HeroSection />
            <CategoriesSection />
            <WhyTwiggySection />
            <ExperienceSection />
            <TestimonialsSection />
          </>
        )}
        <FinalCtaFooter />
      </main>

      <MenuModal />
      <CartDrawer
        onOpenCheckout={() => setCheckoutModalOpen(true)}
        onOpenAuth={() => setAuthModalOpen(true)}
      />
      <CheckoutConfirmModal
        onOrderPlaced={(orderId) => {
          setActiveOrderId(orderId);
          setCheckoutModalOpen(false);
          setOrderTrackerOpen(true);
        }}
      />
      <OrderTrackerModal />
      <AuthModal />
    </div>
  );
}

export default App;

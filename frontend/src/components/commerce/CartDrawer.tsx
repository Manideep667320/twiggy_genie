import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearCart,
  formatINR,
  getCart,
  mutateCart,
  parseDecimal,
  previewOrder,
} from '../../api/client';
import { getDishVisual } from '../../lib/foodVisuals';
import { useAppStore } from '../../store/appStore';
import type { CartItemView } from '../../types/api';
import {
  AllergenTags,
  extractApiError,
  SpiceBadge,
  useEscapeKey,
  VegBadge,
} from './commerceHelpers';

export interface CartDrawerProps {
  isOpen?: boolean;
  onClose?: () => void;
  onOpenCheckout?: () => void;
  onOpenAuth?: () => void;
}

export function CartDrawer({
  isOpen,
  onClose,
  onOpenCheckout,
  onOpenAuth,
}: CartDrawerProps) {
  const queryClient = useQueryClient();
  const storeOpen = useAppStore((s) => s.cartDrawerOpen);
  const setStoreOpen = useAppStore((s) => s.setCartDrawerOpen);
  const token = useAppStore((s) => s.token);
  const storeCart = useAppStore((s) => s.cart);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);
  const setCheckoutModalOpen = useAppStore((s) => s.setCheckoutModalOpen);

  const open = isOpen ?? storeOpen;

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else {
      setStoreOpen(false);
    }
  };

  useEscapeKey(open, handleClose);

  const [mutatingDishId, setMutatingDishId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cartQuery = useQuery({
    queryKey: ['cart', token],
    queryFn: ({ signal }) => getCart(signal),
    enabled: Boolean(token && open),
  });

  if (!open) {
    return null;
  }

  const cart = cartQuery.data ?? storeCart;
  const items = cart?.items ?? [];

  const handleQuantityChange = async (item: CartItemView, nextQty: number) => {
    setErrorMsg(null);
    setMutatingDishId(item.dish_id);
    try {
      if (nextQty <= 0) {
        await mutateCart({
          dish_id: item.dish_id,
          quantity: 0,
          mode: 'remove',
        });
      } else {
        await mutateCart({
          dish_id: item.dish_id,
          quantity: nextQty,
          mode: 'set',
        });
      }
      await queryClient.invalidateQueries({ queryKey: ['cart'] });
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setMutatingDishId(null);
    }
  };

  const handleClearCart = async () => {
    setErrorMsg(null);
    setClearing(true);
    try {
      await clearCart();
      await queryClient.invalidateQueries({ queryKey: ['cart'] });
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setClearing(false);
    }
  };

  const handlePreviewCheckout = async () => {
    setErrorMsg(null);
    setPreviewing(true);
    try {
      await previewOrder();
      handleClose();
      if (onOpenCheckout) {
        onOpenCheckout();
      } else {
        setCheckoutModalOpen(true);
      }
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setPreviewing(false);
    }
  };

  const effectiveBudgetNum =
    cart?.effective_budget != null ? parseDecimal(cart.effective_budget) : null;
  const totalNum = cart ? parseDecimal(cart.total_amount) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#04291F]/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
    >
      <aside className="flex h-full w-full max-w-md flex-col bg-[#F7F5ED] text-[#17251D] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#073B2B]/10 bg-[#073B2B] px-6 py-4 text-[#F7F5ED]">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#F6B51B] text-[#04291F]">
              <ShoppingBag className="h-5 w-5" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="cart-drawer-title" className="font-display text-xl font-semibold">
                  Your Cart
                </h2>
                {cart && (
                  <span className="font-nav rounded-full bg-[#14583D] px-2.5 py-0.5 text-[11px] font-semibold text-[#F7F5ED]">
                    v{cart.cart_version}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#F7F5ED]/75">
                {cart?.restaurant_name
                  ? cart.restaurant_name
                  : 'Authoritative PostgreSQL cart'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close cart drawer"
            className="rounded-full p-2 text-[#F7F5ED]/80 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {!token ? (
            <div className="rounded-2xl border border-[#073B2B]/12 bg-white p-8 text-center">
              <ShoppingBag className="mx-auto h-10 w-10 text-[#14583D]" />
              <h3 className="font-display mt-3 text-xl font-semibold">
                Sign in to access your cart
              </h3>
              <p className="mt-2 text-sm text-[#777D74]">
                Cart items and pricing are tied strictly to your authenticated session.
              </p>
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  if (onOpenAuth) {
                    onOpenAuth();
                  } else {
                    setAuthModalOpen(true);
                  }
                }}
                className="font-nav mt-5 rounded-full bg-[#073B2B] px-6 py-2.5 text-sm font-semibold text-[#F7F5ED]"
              >
                Sign In / Quick Demo
              </button>
            </div>
          ) : cartQuery.isLoading && !cart ? (
            <div className="space-y-3">
              {[1, 2].map((n) => (
                <div key={n} className="h-24 animate-pulse rounded-2xl bg-[#073B2B]/10" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl border border-[#073B2B]/12 bg-white p-8 text-center">
              <ShoppingBag className="mx-auto h-10 w-10 text-[#777D74]" />
              <h3 className="font-display mt-3 text-xl font-semibold">Your cart is empty</h3>
              <p className="mt-2 text-sm text-[#777D74]">
                Explore Twiggy restaurants or ask Twiggy Genie to add compliant dishes to your cart.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-900"
                >
                  {errorMsg}
                </div>
              )}

              {/* Restaurant Status */}
              <div className="flex items-center justify-between rounded-2xl border border-[#073B2B]/12 bg-white px-4 py-3">
                <div>
                  <p className="font-nav text-sm font-semibold text-[#17251D]">
                    {cart?.restaurant_name || 'Selected Kitchen'}
                  </p>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-[#777D74]">
                    {cart?.estimated_eta_minutes != null && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        {cart.estimated_eta_minutes} min ETA
                      </span>
                    )}
                    <span
                      className={`font-semibold ${
                        cart?.is_restaurant_open === false
                          ? 'text-red-700'
                          : 'text-[#14583D]'
                      }`}
                    >
                      {cart?.is_restaurant_open === false ? 'Closed' : 'Open'}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => void handleClearCart()}
                  className="font-nav inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {clearing ? 'Clearing...' : 'Clear Cart'}
                </button>
              </div>

              {cart?.is_restaurant_open === false && (
                <div className="flex items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    This restaurant is currently closed. Checkout is blocked until it reopens.
                  </span>
                </div>
              )}

              {/* Line Items */}
              <div className="space-y-3">
                {items.map((item) => {
                  const busy = mutatingDishId === item.dish_id;
                  const visual = getDishVisual(item.dish_name);

                  return (
                    <div
                      key={item.dish_id}
                      className="rounded-2xl border border-[#073B2B]/12 bg-white p-4 shadow-sm"
                    >
                      <div className="flex gap-3">
                        <img
                          src={visual.dataUri}
                          alt={item.dish_name}
                          className="h-14 w-14 shrink-0 rounded-xl object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-semibold text-[#17251D]">
                              {item.dish_name}
                            </h3>
                            <span className="font-price shrink-0 text-sm font-bold text-[#073B2B]">
                              {formatINR(item.line_total)}
                            </span>
                          </div>
                          <p className="font-price text-xs text-[#777D74]">
                            {formatINR(item.unit_price)} each
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <VegBadge
                              vegType={item.veg_type}
                              jainFriendly={item.jain_friendly}
                              compact
                            />
                            <SpiceBadge level={item.spice_level} />
                          </div>
                        </div>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <AllergenTags allergens={item.allergens} />
                      </div>

                      <div className="mt-3 flex items-center justify-between border-t border-[#073B2B]/8 pt-3">
                        <div className="inline-flex items-center gap-1 rounded-full border border-[#073B2B]/20 bg-[#F7F5ED] p-0.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleQuantityChange(item, item.quantity - 1)
                            }
                            aria-label={`Decrease ${item.dish_name} quantity`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#073B2B] transition hover:bg-white disabled:opacity-50"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="font-price min-w-[24px] text-center text-xs font-bold text-[#17251D]">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={busy || item.quantity >= 20}
                            onClick={() =>
                              void handleQuantityChange(item, item.quantity + 1)
                            }
                            aria-label={`Increase ${item.dish_name} quantity`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#073B2B] transition hover:bg-white disabled:opacity-50"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleQuantityChange(item, 0)}
                          className="font-nav text-xs font-semibold text-red-700 hover:underline disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer Totals & Checkout */}
        {token && cart && items.length > 0 && (
          <div className="border-t border-[#073B2B]/12 bg-white px-6 py-5 shadow-inner">
            {/* Budget Indicator */}
            {effectiveBudgetNum !== null && effectiveBudgetNum > 0 && (
              <div
                className={`mb-3 flex items-center justify-between rounded-xl px-3.5 py-2 text-xs font-semibold ${
                  cart.within_budget
                    ? 'bg-[#83A95B]/20 text-[#073B2B]'
                    : 'bg-red-50 text-red-800'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {cart.within_budget ? (
                    <ShieldCheck className="h-4 w-4 text-[#14583D]" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-red-600" />
                  )}
                  {cart.within_budget
                    ? 'Within your budget'
                    : 'Exceeds active budget cap'}
                </span>
                <span className="font-price">
                  {formatINR(totalNum)} / {formatINR(effectiveBudgetNum)}
                </span>
              </div>
            )}

            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between text-[#777D74]">
                <dt>Subtotal</dt>
                <dd className="font-price font-medium text-[#17251D]">
                  {formatINR(cart.subtotal)}
                </dd>
              </div>
              <div className="flex justify-between text-[#777D74]">
                <dt>Delivery Fee</dt>
                <dd className="font-price font-medium text-[#17251D]">
                  {formatINR(cart.delivery_fee)}
                </dd>
              </div>
              <div className="flex justify-between text-[#777D74]">
                <dt>Taxes &amp; Charges</dt>
                <dd className="font-price font-medium text-[#17251D]">
                  {formatINR(cart.tax_amount)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-[#073B2B]/10 pt-2 text-base font-bold text-[#073B2B]">
                <dt>Total Payable</dt>
                <dd className="font-price">{formatINR(cart.total_amount)}</dd>
              </div>
            </dl>

            <button
              type="button"
              disabled={previewing || cart.is_restaurant_open === false}
              onClick={() => void handlePreviewCheckout()}
              className="font-nav mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-[#F6B51B] px-6 py-3.5 text-sm font-bold text-[#04291F] shadow-md transition hover:bg-[#eab015] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>{previewing ? 'Validating Cart...' : 'Preview & Checkout'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}

export default CartDrawer;

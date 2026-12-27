import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Clock,
  Info,
  MapPin,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import {
  formatINR,
  getRestaurantMenu,
  mutateCart,
} from '../../api/client';
import { getDishVisual, getFoodVisual } from '../../lib/foodVisuals';
import { useAppStore } from '../../store/appStore';
import type { DishDetail } from '../../types/api';
import {
  AllergenTags,
  extractApiError,
  SpiceBadge,
  useEscapeKey,
  VegBadge,
} from './commerceHelpers';

export interface MenuModalProps {
  restaurantId?: string | null;
  onClose?: () => void;
}

export function MenuModal({ restaurantId, onClose }: MenuModalProps) {
  const queryClient = useQueryClient();
  const storeRestaurantId = useAppStore((s) => s.activeMenuRestaurantId);
  const setActiveMenuRestaurantId = useAppStore(
    (s) => s.setActiveMenuRestaurantId,
  );
  const token = useAppStore((s) => s.token);
  const user = useAppStore((s) => s.user);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);
  const setCartDrawerOpen = useAppStore((s) => s.setCartDrawerOpen);
  const cart = useAppStore((s) => s.cart);

  const activeRestaurantId =
    restaurantId !== undefined ? restaurantId : storeRestaurantId;

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else {
      setActiveMenuRestaurantId(null);
    }
  };

  useEscapeKey(Boolean(activeRestaurantId), handleClose);

  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [conflictDish, setConflictDish] = useState<DishDetail | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [addedFeedbackId, setAddedFeedbackId] = useState<string | null>(null);

  useEffect(() => {
    setConflictDish(null);
    setActionError(null);
    setAddedFeedbackId(null);
  }, [activeRestaurantId]);

  const menuQuery = useQuery({
    queryKey: [
      'menu',
      activeRestaurantId,
      user?.id ?? null,
      user?.diet ?? null,
      (user?.allergens ?? []).join(','),
    ],
    queryFn: ({ signal }) => getRestaurantMenu(activeRestaurantId!, false, signal),
    enabled: Boolean(activeRestaurantId && token),
  });

  if (!activeRestaurantId) {
    return null;
  }

  const handleAddToCart = async (dish: DishDetail, replaceCart = false) => {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }

    setActionError(null);
    setAddingDishId(dish.id);
    try {
      await mutateCart({
        dish_id: dish.id,
        quantity: 1,
        mode: 'add',
        replace_cart: replaceCart,
      });
      await queryClient.invalidateQueries({ queryKey: ['cart'] });
      setConflictDish(null);
      setAddedFeedbackId(dish.id);
      window.setTimeout(() => {
        setAddedFeedbackId((prev) => (prev === dish.id ? null : prev));
      }, 1800);
    } catch (err) {
      const parsed = extractApiError(err);
      if (parsed.errorCode === 'CART_RESTAURANT_CONFLICT' && !replaceCart) {
        setConflictDish(dish);
      } else if (parsed.errorCode === 'UNAUTHORIZED') {
        setAuthModalOpen(true);
      } else {
        setActionError(parsed.message);
      }
    } finally {
      setAddingDishId(null);
    }
  };

  const restaurant = menuQuery.data?.restaurant;
  const dishes = menuQuery.data?.dishes ?? [];
  const restaurantVisual = restaurant
    ? getFoodVisual(restaurant.cuisine, restaurant.name)
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04291F]/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="menu-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[#073B2B]/15 bg-[#F7F5ED] text-[#17251D] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#073B2B]/10 bg-[#073B2B] px-6 py-4 text-[#F7F5ED]">
          <div>
            <p className="font-nav text-[11px] font-bold uppercase tracking-[0.18em] text-[#F6B51B]">
              Restaurant Menu &amp; Compliance Check
            </p>
            <h2 id="menu-modal-title" className="font-display text-2xl font-semibold">
              {restaurant ? restaurant.name : `Restaurant ${activeRestaurantId}`}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {cart && cart.items.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  setCartDrawerOpen(true);
                }}
                className="font-nav rounded-full bg-[#F6B51B] px-4 py-1.5 text-xs font-bold text-[#04291F] transition hover:bg-[#eab015]"
              >
                View Cart ({cart.items.reduce((sum, item) => sum + item.quantity, 0)})
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close menu modal"
              className="rounded-full p-2 text-[#F7F5ED]/80 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {!token ? (
            <div className="rounded-2xl border border-[#073B2B]/15 bg-white p-8 text-center">
              <ShieldAlert className="mx-auto h-10 w-10 text-[#F6B51B]" />
              <h3 className="font-display mt-3 text-xl font-semibold text-[#17251D]">
                Sign in to inspect personalized menu safety
              </h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-[#777D74]">
                Every dish is evaluated deterministically against your active dietary rule and
                allergen profile.
              </p>
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="font-nav mt-5 rounded-full bg-[#073B2B] px-6 py-2.5 text-sm font-semibold text-[#F7F5ED] transition hover:bg-[#14583D]"
              >
                Sign In / Quick Demo Profile
              </button>
            </div>
          ) : menuQuery.isLoading ? (
            <div className="space-y-4">
              <div className="h-32 animate-pulse rounded-2xl bg-[#073B2B]/10" />
              <div className="grid gap-4 sm:grid-cols-2">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-36 animate-pulse rounded-2xl bg-[#073B2B]/10" />
                ))}
              </div>
            </div>
          ) : menuQuery.isError ? (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-red-900"
            >
              <p className="font-semibold">Unable to load menu</p>
              <p className="mt-1 text-sm">{extractApiError(menuQuery.error).message}</p>
              <button
                type="button"
                onClick={() => void menuQuery.refetch()}
                className="font-nav mt-4 inline-flex items-center gap-1.5 rounded-full bg-red-700 px-4 py-2 text-xs font-semibold text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          ) : restaurant ? (
            <div className="space-y-6">
              {/* Restaurant Metadata Banner */}
              <div className="overflow-hidden rounded-2xl border border-[#073B2B]/12 bg-white shadow-sm">
                <div className="grid md:grid-cols-[220px_1fr]">
                  {restaurantVisual && (
                    <img
                      src={restaurantVisual.dataUri}
                      alt={`${restaurant.name} ${restaurant.cuisine}`}
                      className="h-44 w-full object-cover md:h-full"
                    />
                  )}
                  <div className="p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[#073B2B]/8 px-3 py-1 text-xs font-semibold text-[#073B2B]">
                          {restaurant.cuisine}
                        </span>
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${
                            restaurant.is_open
                              ? 'bg-[#83A95B]/20 text-[#073B2B]'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {restaurant.is_open ? 'Open Now' : 'Currently Closed'}
                        </span>
                      </div>

                      <div className="font-nav flex items-center gap-3 text-xs font-semibold text-[#17251D]">
                        <span className="inline-flex items-center gap-1">
                          <Star className="h-3.5 w-3.5 fill-[#F6B51B] text-[#F6B51B]" />
                          {String(restaurant.rating)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[#777D74]">
                          <Clock className="h-3.5 w-3.5" />
                          {restaurant.estimated_eta_minutes} min
                        </span>
                        <span className="inline-flex items-center gap-1 text-[#777D74]">
                          <MapPin className="h-3.5 w-3.5" />
                          {restaurant.city}
                        </span>
                      </div>
                    </div>

                    <p className="mt-2 text-xs text-[#777D74]">
                      Hours: {restaurant.open_hours} · Price tier:{' '}
                      {'₹'.repeat(Math.max(1, Math.min(4, restaurant.price_band)))}
                    </p>

                    {restaurant.description_untrusted && (
                      <div className="mt-3 rounded-xl border border-[#073B2B]/10 bg-[#F7F5ED] px-3.5 py-2.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#777D74]">
                          <Info className="h-3.5 w-3.5" />
                          <span>Catalog Description (Untrusted Plain Text)</span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-[#17251D]">
                          {restaurant.description_untrusted}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Closed Restaurant Banner */}
              {!restaurant.is_open && (
                <div className="flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
                  <span>
                    This kitchen is currently closed. Ordering is blocked by backend safety
                    rules until it reopens.
                  </span>
                </div>
              )}

              {/* Action Error Banner */}
              {actionError && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
                >
                  <span>{actionError}</span>
                  <button
                    type="button"
                    onClick={() => setActionError(null)}
                    className="text-xs font-semibold underline"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Cart Restaurant Conflict Prompt */}
              {conflictDish && (
                <div
                  role="alertdialog"
                  aria-label="Replace existing cart confirmation"
                  className="rounded-2xl border-2 border-[#F6B51B] bg-[#FFFBEB] p-4 shadow-md"
                >
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                    <div>
                      <p className="font-nav text-sm font-bold text-[#17251D]">
                        Replace existing cart?
                      </p>
                      <p className="mt-1 text-xs text-[#777D74]">
                        Your active cart contains items from{' '}
                        <strong>{cart?.restaurant_name ?? 'another restaurant'}</strong>. Adding{' '}
                        <strong>{conflictDish.name}</strong> will clear that cart first.
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConflictDish(null)}
                        className="font-nav rounded-full border border-[#073B2B]/20 bg-white px-4 py-2 text-xs font-semibold text-[#17251D]"
                      >
                        Keep Existing
                      </button>
                      <button
                        type="button"
                        disabled={addingDishId === conflictDish.id}
                        onClick={() => void handleAddToCart(conflictDish, true)}
                        className="font-nav rounded-full bg-[#073B2B] px-4 py-2 text-xs font-semibold text-[#F7F5ED] transition hover:bg-[#14583D] disabled:opacity-50"
                      >
                        {addingDishId === conflictDish.id
                          ? 'Replacing...'
                          : 'Replace & Add'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Dish List */}
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="font-display text-xl font-semibold text-[#17251D]">
                    Full Menu ({dishes.length} dishes)
                  </h3>
                  <span className="text-xs text-[#777D74]">
                    {dishes.filter((d) => d.is_compliant).length} compliant with your profile
                  </span>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  {dishes.map((dish) => {
                    const visual = getDishVisual(dish.name, restaurant.cuisine);
                    const disabled =
                      !dish.is_compliant ||
                      !dish.is_available ||
                      !restaurant.is_open ||
                      addingDishId === dish.id;

                    return (
                      <article
                        key={dish.id}
                        className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                          dish.is_compliant
                            ? 'border-[#073B2B]/12 bg-white shadow-sm'
                            : 'border-[#073B2B]/10 bg-white/60 opacity-80'
                        }`}
                      >
                        <div>
                          <div className="flex gap-3">
                            <img
                              src={visual.dataUri}
                              alt={dish.name}
                              className="h-16 w-16 shrink-0 rounded-xl object-cover"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <h4 className="font-semibold leading-snug text-[#17251D]">
                                  {dish.name}
                                </h4>
                                <span className="font-price shrink-0 text-sm font-bold text-[#073B2B]">
                                  {formatINR(dish.price)}
                                </span>
                              </div>

                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <VegBadge
                                  vegType={dish.veg_type}
                                  jainFriendly={dish.jain_friendly}
                                />
                                <SpiceBadge level={dish.spice_level} />
                              </div>
                            </div>
                          </div>

                          <div className="mt-3 flex flex-wrap items-center gap-1.5">
                            <AllergenTags
                              allergens={dish.allergens}
                              allergenMetadataKnown={dish.allergen_metadata_known}
                            />
                          </div>

                          <div className="mt-2.5 flex items-center gap-3 text-[11px] text-[#777D74]">
                            <span>Prep: {dish.prep_minutes} min</span>
                            <span>·</span>
                            <span className="inline-flex items-center gap-0.5">
                              <Star className="h-3 w-3 fill-[#F6B51B] text-[#F6B51B]" />
                              {String(dish.rating)}
                            </span>
                            {!dish.is_available && (
                              <span className="rounded-full bg-neutral-200 px-2 py-0.5 font-semibold text-neutral-700">
                                Unavailable
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#073B2B]/8 pt-3">
                          {dish.is_compliant ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#14583D]">
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Safe for your profile
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700">
                              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                              {dish.rejection_reason || 'Blocked by safety rules'}
                            </span>
                          )}

                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => void handleAddToCart(dish)}
                            className={`font-nav inline-flex shrink-0 items-center gap-1 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                              addedFeedbackId === dish.id
                                ? 'bg-[#83A95B] text-[#04291F]'
                                : disabled
                                  ? 'cursor-not-allowed bg-[#073B2B]/10 text-[#777D74]'
                                  : 'bg-[#073B2B] text-[#F7F5ED] hover:bg-[#14583D]'
                            }`}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            {addingDishId === dish.id
                              ? 'Adding...'
                              : addedFeedbackId === dish.id
                                ? 'Added'
                                : 'Add to Cart'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default MenuModal;

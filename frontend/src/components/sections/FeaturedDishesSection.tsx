import { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  Flame,
  Loader2,
  Plus,
  ShieldAlert,
  ShoppingBag,
} from 'lucide-react';
import {
  ApiClientError,
  formatINR,
  mutateCart,
  searchRestaurants,
} from '../../api/client';
import { getDishVisual } from '../../lib/foodVisuals';
import { useAppStore } from '../../store/appStore';
import type { DishSummary, RestaurantSummary } from '../../types/api';
import TiltCard from '../three/TiltCard';
import { buildRestaurantsQueryKey, useDebouncedValue } from './catalogHelpers';

export interface FeaturedDishesSectionProps {
  onOpenMenu?: (restaurantId: string) => void;
}

interface FeaturedDishEntry {
  dish: DishSummary;
  restaurant: RestaurantSummary;
}

const VEG_BADGE: Record<
  DishSummary['veg_type'],
  { label: string; dotClass: string; badgeClass: string }
> = {
  veg: {
    label: 'Veg',
    dotClass: 'bg-[#14583D]',
    badgeClass: 'border-[#14583D]/30 bg-[#83A95B]/15 text-[#073B2B]',
  },
  egg: {
    label: 'Egg',
    dotClass: 'bg-[#D97B29]',
    badgeClass: 'border-[#D97B29]/30 bg-[#F6B51B]/15 text-[#7A410E]',
  },
  nonveg: {
    label: 'Non-Veg',
    dotClass: 'bg-[#B83B28]',
    badgeClass: 'border-[#B83B28]/30 bg-red-50 text-[#8F2414]',
  },
};

function formatSpiceLabel(spiceLevel: number): string {
  if (spiceLevel <= 0) return 'Mild / 0';
  if (spiceLevel === 1) return 'Gentle · 1/5';
  if (spiceLevel === 2) return 'Medium · 2/5';
  if (spiceLevel === 3) return 'Spiced · 3/5';
  return `Hot · ${spiceLevel}/5`;
}

const MOTION_EASE = [0.65, 0, 0.35, 1] as const;

export function FeaturedDishesSection({
  onOpenMenu,
}: FeaturedDishesSectionProps = {}) {
  const prefersReducedMotion = useReducedMotion();
  const queryClient = useQueryClient();

  const token = useAppStore((s) => s.token);
  const user = useAppStore((s) => s.user);
  const selectedCity = useAppStore((s) => s.selectedCity);
  const selectedCuisine = useAppStore((s) => s.selectedCuisine);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);
  const setCartDrawerOpen = useAppStore((s) => s.setCartDrawerOpen);
  const setActiveMenuRestaurantId = useAppStore((s) => s.setActiveMenuRestaurantId);

  const [conflictDishId, setConflictDishId] = useState<string | null>(null);
  const [addedDishId, setAddedDishId] = useState<string | null>(null);
  const [cardError, setCardError] = useState<{ dishId: string; message: string } | null>(
    null,
  );

  const debouncedQuery = useDebouncedValue(searchQuery.trim(), 220);

  // Align query key with RestaurantsSection default view so TanStack Query shares cache
  const catalogQuery = useQuery({
    queryKey: buildRestaurantsQueryKey({
      city: selectedCity,
      cuisine: selectedCuisine,
      query: debouncedQuery,
      maxEta: undefined,
      openOnly: true,
      diet: user?.diet ?? null,
      allergensKey: (user?.allergens ?? []).join(','),
    }),
    queryFn: ({ signal }) =>
      searchRestaurants(
        {
          city: selectedCity,
          cuisine: selectedCuisine || undefined,
          query: debouncedQuery || undefined,
          include_closed: false,
          limit: 24,
        },
        signal,
      ),
    enabled: Boolean(token),
  });

  const featuredDishes = useMemo<FeaturedDishEntry[]>(() => {
    const restaurants = catalogQuery.data?.restaurants ?? [];
    const seen = new Set<string>();
    const entries: FeaturedDishEntry[] = [];

    for (const restaurant of restaurants) {
      for (const dish of restaurant.matching_dishes) {
        if (!dish.is_available || seen.has(dish.id)) {
          continue;
        }
        seen.add(dish.id);
        entries.push({ dish, restaurant });
        if (entries.length >= 8) {
          return entries;
        }
      }
    }
    return entries;
  }, [catalogQuery.data]);

  const addMutation = useMutation({
    mutationFn: ({
      dishId,
      replaceCart,
    }: {
      dishId: string;
      replaceCart?: boolean;
    }) =>
      mutateCart({
        dish_id: dishId,
        quantity: 1,
        mode: 'add',
        replace_cart: replaceCart,
      }),
    onSuccess: (_cart, variables) => {
      setConflictDishId(null);
      setCardError(null);
      setAddedDishId(variables.dishId);
      void queryClient.invalidateQueries({ queryKey: ['cart'] });
      window.setTimeout(() => {
        setAddedDishId((prev) => (prev === variables.dishId ? null : prev));
      }, 2200);
    },
    onError: (err, variables) => {
      if (
        err instanceof ApiClientError &&
        err.errorCode === 'CART_RESTAURANT_CONFLICT'
      ) {
        setConflictDishId(variables.dishId);
        setCardError(null);
        return;
      }
      setConflictDishId(null);
      setCardError({
        dishId: variables.dishId,
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Unable to add dish to cart.',
      });
    },
  });

  const handleAddToCart = (dishId: string, replaceCart = false) => {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    setCardError(null);
    addMutation.mutate({ dishId, replaceCart });
  };

  return (
    <section
      id="featured"
      aria-labelledby="featured-dishes-heading"
      className="border-t border-[#072B20]/8 bg-[#F5F1E8] py-24 text-[#16231C] sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <span className="tg-eyebrow-light">Curated Picks</span>
            <h2
              id="featured-dishes-heading"
              className="font-display mt-4 text-[clamp(2.2rem,4vw,3.35rem)] leading-[1.04] font-medium tracking-[-0.03em] text-[#16231C]"
            >
              Good food,{' '}
              <em className="font-normal text-[#0F4432] italic">great moments.</em>
            </h2>
          </div>

          {token && featuredDishes.length > 0 && (
            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              className="font-nav inline-flex cursor-pointer items-center gap-2 self-start rounded-full border border-[#073B2B]/20 bg-white px-4 py-2 text-xs font-semibold text-[#073B2B] transition hover:border-[#073B2B] sm:self-auto"
            >
              <ShoppingBag className="h-3.5 w-3.5 text-[#14583D]" aria-hidden="true" />
              Open Cart Drawer
            </button>
          )}
        </div>

        {!token && (
          <div className="mt-10 rounded-2xl border border-[#073B2B]/12 bg-white p-8 text-center">
            <p className="text-sm text-[#777D74]">
              Sign in or start a quick demo profile in the Restaurants section above to
              inspect live dishes, allergen metadata, and one-click cart additions.
            </p>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="font-nav mt-4 inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#073B2B] px-5 py-2.5 text-xs font-semibold text-[#F7F5ED] transition hover:bg-[#14583D]"
            >
              Sign In / Quick Demo
            </button>
          </div>
        )}

        {token && catalogQuery.isLoading && (
          <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-[#073B2B]/10 bg-white p-4"
              >
                <div className="h-36 w-full rounded-xl bg-[#073B2B]/10 motion-safe:animate-pulse" />
                <div className="mt-4 h-4 w-3/4 rounded bg-[#073B2B]/10 motion-safe:animate-pulse" />
                <div className="mt-2 h-3 w-1/2 rounded bg-[#073B2B]/10 motion-safe:animate-pulse" />
                <div className="mt-5 h-9 w-full rounded-xl bg-[#073B2B]/10 motion-safe:animate-pulse" />
              </div>
            ))}
          </div>
        )}

        {token &&
          !catalogQuery.isLoading &&
          !catalogQuery.isError &&
          featuredDishes.length === 0 && (
            <div className="mt-10 rounded-2xl border border-[#073B2B]/12 bg-white p-8 text-center text-sm text-[#777D74]">
              No compliant available dishes matched the active filters. Try clearing a
              search keyword or switching cuisines above.
            </div>
          )}

        {token &&
          !catalogQuery.isLoading &&
          !catalogQuery.isError &&
          featuredDishes.length > 0 && (
            <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {featuredDishes.map(({ dish, restaurant }, index) => {
                const visual = getDishVisual(dish.name, restaurant.cuisine);
                const vegStyle = VEG_BADGE[dish.veg_type];
                const isPendingThis =
                  addMutation.isPending &&
                  addMutation.variables?.dishId === dish.id;
                const isAdded = addedDishId === dish.id;
                const hasConflict = conflictDishId === dish.id;
                const thisError =
                  cardError?.dishId === dish.id ? cardError.message : null;
                const staggerDelay = (index % 4) * 0.05;

                return (
                  <motion.div
                    key={dish.id}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.15 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.4, ease: MOTION_EASE, delay: staggerDelay }
                    }
                    className="h-full"
                  >
                    <TiltCard className="h-full">
                    <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#073B2B]/10 bg-white shadow-sm">
                      <div className="relative h-36 w-full overflow-hidden">
                        <img
                          src={visual.dataUri}
                          alt={dish.name}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                        <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                          <span
                            className={`font-nav inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold backdrop-blur-sm ${vegStyle.badgeClass}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${vegStyle.dotClass}`}
                              aria-hidden="true"
                            />
                            {vegStyle.label}
                          </span>

                          {dish.jain_friendly && (
                            <span className="font-nav rounded-full border border-[#F6B51B]/50 bg-[#F6B51B] px-2 py-0.5 text-[10px] font-bold text-[#04291F]">
                              Jain
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-1 flex-col justify-between p-4">
                        <div>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveMenuRestaurantId(restaurant.id);
                              onOpenMenu?.(restaurant.id);
                            }}
                            className="font-nav cursor-pointer text-left text-[11px] font-semibold text-[#14583D] hover:underline"
                          >
                            {restaurant.name}
                          </button>

                          <h3 className="font-display mt-1 line-clamp-2 text-lg leading-snug font-semibold text-[#17251D]">
                            {dish.name}
                          </h3>

                          <div className="font-nav mt-2.5 flex items-center gap-2 text-[11px] text-[#777D74]">
                            <span className="inline-flex items-center gap-1">
                              <Flame
                                className="h-3.5 w-3.5 text-[#D97B29]"
                                aria-hidden="true"
                              />
                              {formatSpiceLabel(dish.spice_level)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{dish.prep_minutes}m prep</span>
                          </div>

                          {/* Declared allergens */}
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {dish.allergens === null ? (
                              <span className="font-nav inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                <ShieldAlert
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                Allergens unknown
                              </span>
                            ) : dish.allergens.length === 0 ? (
                              <span className="font-nav rounded-full bg-[#F7F5ED] px-2 py-0.5 text-[10px] font-medium text-[#777D74]">
                                No listed allergens
                              </span>
                            ) : (
                              dish.allergens.map((allergen) => (
                                <span
                                  key={allergen}
                                  className="font-nav rounded-full border border-[#073B2B]/15 bg-[#F7F5ED] px-2 py-0.5 text-[10px] font-semibold text-[#17251D]"
                                >
                                  Contains {allergen}
                                </span>
                              ))
                            )}
                          </div>
                        </div>

                        <div className="mt-4 border-t border-[#073B2B]/10 pt-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-price text-lg font-bold text-[#073B2B]">
                              {formatINR(dish.price)}
                            </span>

                            <button
                              type="button"
                              disabled={isPendingThis}
                              onClick={() => handleAddToCart(dish.id, false)}
                              className={`font-nav inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                                isAdded
                                  ? 'bg-[#83A95B] text-[#04291F]'
                                  : 'bg-[#073B2B] text-[#F7F5ED] hover:bg-[#14583D]'
                              }`}
                            >
                              {isPendingThis ? (
                                <Loader2
                                  className="h-3.5 w-3.5 motion-safe:animate-spin"
                                  aria-hidden="true"
                                />
                              ) : isAdded ? (
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              {isAdded ? 'Added' : 'Add to Cart'}
                            </button>
                          </div>

                          {hasConflict && (
                            <div
                              role="alert"
                              className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-950"
                            >
                              <p className="font-semibold">
                                Your cart has items from another restaurant. Replace
                                cart?
                              </p>
                              <div className="mt-2 flex gap-2">
                                <button
                                  type="button"
                                  disabled={isPendingThis}
                                  onClick={() => handleAddToCart(dish.id, true)}
                                  className="font-nav cursor-pointer rounded-lg bg-[#073B2B] px-2.5 py-1 text-[11px] font-semibold text-[#F7F5ED] hover:bg-[#14583D]"
                                >
                                  Replace Cart
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConflictDishId(null)}
                                  className="font-nav cursor-pointer rounded-lg border border-amber-400 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                                >
                                  Keep Existing
                                </button>
                              </div>
                            </div>
                          )}

                          {thisError && (
                            <p
                              role="alert"
                              className="mt-2 flex items-start gap-1.5 text-[11px] text-red-700"
                            >
                              <AlertTriangle
                                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{thisError}</span>
                            </p>
                          )}
                        </div>
                      </div>
                    </article>
                    </TiltCard>
                  </motion.div>
                );
              })}
            </div>
          )}
      </div>
    </section>
  );
}

export default FeaturedDishesSection;

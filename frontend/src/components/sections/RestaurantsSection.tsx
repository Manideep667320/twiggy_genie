import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Clock,
  Filter,
  Loader2,
  MapPin,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Utensils,
  X,
} from 'lucide-react';
import {
  ApiClientError,
  createEvalToken,
  getCart,
  getMe,
  searchRestaurants,
} from '../../api/client';
import { CUISINE_VISUALS, getFoodVisual } from '../../lib/foodVisuals';
import { useAppStore } from '../../store/appStore';
import { SUPPORTED_CITIES, type SupportedCity } from '../../types/api';
import { buildRestaurantsQueryKey, useDebouncedValue } from './catalogHelpers';

export interface RestaurantsSectionProps {
  onOpenMenu?: (restaurantId: string) => void;
}

const ETA_OPTIONS: ReadonlyArray<{ label: string; value: number | undefined }> = [
  { label: 'Any ETA', value: undefined },
  { label: 'Under 25 min', value: 25 },
  { label: 'Under 35 min', value: 35 },
  { label: 'Under 45 min', value: 45 },
];

export function RestaurantsSection({ onOpenMenu }: RestaurantsSectionProps = {}) {
  const queryClient = useQueryClient();

  const token = useAppStore((s) => s.token);
  const user = useAppStore((s) => s.user);
  const selectedCity = useAppStore((s) => s.selectedCity);
  const selectedCuisine = useAppStore((s) => s.selectedCuisine);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const setSelectedCity = useAppStore((s) => s.setSelectedCity);
  const setSelectedCuisine = useAppStore((s) => s.setSelectedCuisine);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);
  const setActiveMenuRestaurantId = useAppStore((s) => s.setActiveMenuRestaurantId);

  const [maxEta, setMaxEta] = useState<number | undefined>(undefined);
  const [openOnly, setOpenOnly] = useState(true);
  const debouncedQuery = useDebouncedValue(searchQuery.trim(), 220);

  const demoMutation = useMutation({
    mutationFn: async () => {
      await createEvalToken({
        diet: 'veg',
        allergens: [],
        city: selectedCity,
        budget: 1200,
      });
      await getMe();
      await getCart().catch(() => null);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['restaurants'] });
      void queryClient.invalidateQueries({ queryKey: ['cart'] });
    },
  });

  const restaurantsQuery = useQuery({
    queryKey: buildRestaurantsQueryKey({
      city: selectedCity,
      cuisine: selectedCuisine,
      query: debouncedQuery,
      maxEta,
      openOnly,
      diet: user?.diet ?? null,
      allergensKey: (user?.allergens ?? []).join(','),
    }),
    queryFn: ({ signal }) =>
      searchRestaurants(
        {
          city: selectedCity,
          cuisine: selectedCuisine || undefined,
          query: debouncedQuery || undefined,
          max_eta: maxEta,
          include_closed: !openOnly,
          limit: 24,
        },
        signal,
      ),
    enabled: Boolean(token),
  });

  const handleViewMenu = (restaurantId: string) => {
    setActiveMenuRestaurantId(restaurantId);
    onOpenMenu?.(restaurantId);
  };

  const handleResetFilters = () => {
    setSelectedCuisine(null);
    setSearchQuery('');
    setMaxEta(undefined);
    setOpenOnly(true);
  };

  const hasActiveFilters =
    Boolean(selectedCuisine) ||
    Boolean(searchQuery.trim()) ||
    maxEta !== undefined ||
    !openOnly;

  const restaurants = restaurantsQuery.data?.restaurants ?? [];

  return (
    <section
      id="restaurants"
      aria-labelledby="restaurants-heading"
      className="bg-[#F5F1E8] py-24 text-[#16231C] sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        {/* Header */}
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <span className="tg-eyebrow-light">Live Catalog</span>
            <h2
              id="restaurants-heading"
              className="font-display mt-4 text-[clamp(2.2rem,4vw,3.35rem)] leading-[1.04] font-medium tracking-[-0.03em] text-[#16231C]"
            >
              Restaurants worth{' '}
              <em className="font-normal text-[#0F4432] italic">discovering.</em>
            </h2>
          </div>

          <div className="font-nav flex flex-wrap items-center gap-2 text-xs text-[#777D74]">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#073B2B]/15 bg-white px-3 py-1.5 font-semibold text-[#073B2B]">
              <MapPin className="h-3.5 w-3.5 text-[#14583D]" aria-hidden="true" />
              {selectedCity}
            </span>
            {user && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#83A95B]/40 bg-[#83A95B]/15 px-3 py-1.5 font-semibold text-[#073B2B]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#14583D]" aria-hidden="true" />
                {user.diet.toUpperCase()}
                {user.allergens.length > 0
                  ? ` · Excludes ${user.allergens.join(', ')}`
                  : ''}
              </span>
            )}
          </div>
        </div>

        {/* Filter Bar (Double-Bezel light shell) */}
        <div className="tg-bezel-light mt-10">
          <div className="tg-bezel-core-light p-4 sm:p-5">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            {/* Search input */}
            <div className="relative md:col-span-4">
              <label htmlFor="restaurant-search-input" className="sr-only">
                Search restaurants or dishes
              </label>
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#777D74]"
                aria-hidden="true"
              />
              <input
                id="restaurant-search-input"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search restaurants or dishes (e.g. paneer, burger)..."
                className="w-full rounded-xl border border-[#073B2B]/15 bg-[#F7F5ED]/60 py-2.5 pr-9 pl-10 text-sm text-[#17251D] placeholder:text-[#777D74] focus:border-[#073B2B] focus:bg-white focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search query"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[#777D74] hover:bg-[#073B2B]/10 hover:text-[#17251D]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* City selector */}
            <div className="md:col-span-2">
              <label htmlFor="city-filter-select" className="sr-only">
                City
              </label>
              <select
                id="city-filter-select"
                value={selectedCity}
                onChange={(e) => setSelectedCity(e.target.value as SupportedCity)}
                className="font-nav w-full cursor-pointer rounded-xl border border-[#073B2B]/15 bg-[#F7F5ED]/60 px-3 py-2.5 text-sm font-medium text-[#17251D] focus:border-[#073B2B] focus:bg-white focus:outline-none"
              >
                {SUPPORTED_CITIES.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
            </div>

            {/* Cuisine selector */}
            <div className="md:col-span-3">
              <label htmlFor="cuisine-filter-select" className="sr-only">
                Cuisine
              </label>
              <select
                id="cuisine-filter-select"
                value={selectedCuisine ?? ''}
                onChange={(e) =>
                  setSelectedCuisine(e.target.value ? e.target.value : null)
                }
                className="font-nav w-full cursor-pointer rounded-xl border border-[#073B2B]/15 bg-[#F7F5ED]/60 px-3 py-2.5 text-sm font-medium text-[#17251D] focus:border-[#073B2B] focus:bg-white focus:outline-none"
              >
                <option value="">All Cuisines</option>
                {CUISINE_VISUALS.map((cuisine) => (
                  <option key={cuisine.key} value={cuisine.key}>
                    {cuisine.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Max ETA selector */}
            <div className="md:col-span-3">
              <label htmlFor="eta-filter-select" className="sr-only">
                Maximum delivery time
              </label>
              <select
                id="eta-filter-select"
                value={maxEta ?? ''}
                onChange={(e) =>
                  setMaxEta(e.target.value ? Number(e.target.value) : undefined)
                }
                className="font-nav w-full cursor-pointer rounded-xl border border-[#073B2B]/15 bg-[#F7F5ED]/60 px-3 py-2.5 text-sm font-medium text-[#17251D] focus:border-[#073B2B] focus:bg-white focus:outline-none"
              >
                {ETA_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.value ?? ''}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-[#073B2B]/10 pt-3.5">
            <label className="font-nav inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#17251D]">
              <input
                type="checkbox"
                checked={openOnly}
                onChange={(e) => setOpenOnly(e.target.checked)}
                className="h-4 w-4 rounded border-[#073B2B]/30 accent-[#073B2B]"
              />
              Open restaurants only
            </label>

            <div className="flex items-center gap-3">
              {token && restaurantsQuery.data && (
                <span className="font-nav text-xs text-[#777D74]">
                  Showing{' '}
                  <strong className="text-[#17251D]">{restaurants.length}</strong>{' '}
                  {restaurants.length === 1 ? 'restaurant' : 'restaurants'}
                </span>
              )}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="font-nav inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#F5F1E8] px-3 py-1 text-xs font-semibold text-[#072B20] transition hover:bg-[#072B20] hover:text-[#F5F1E8]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reset Filters
                </button>
              )}
            </div>
          </div>
          </div>
        </div>

        {/* Unauthenticated Prompt (Zero fake restaurants) */}
        {!token && (
          <div className="mt-10 rounded-3xl border border-[#073B2B]/15 bg-white p-8 text-center shadow-sm sm:p-12">
            <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#073B2B] text-[#F6B51B]">
              <Filter className="h-5 w-5" aria-hidden="true" />
            </span>
            <h3 className="font-display mt-4 text-2xl font-semibold text-[#17251D]">
              Connect Your Dining Profile to Browse Live Kitchens
            </h3>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-[#777D74]">
              Every restaurant and dish returned by Twiggy is filtered in real
              time against your authenticated dietary, allergen, and city preferences.
            </p>

            {demoMutation.isError && (
              <p
                role="alert"
                className="mx-auto mt-4 max-w-md rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700"
              >
                {demoMutation.error instanceof ApiClientError
                  ? demoMutation.error.message
                  : 'Unable to start demo session. Check backend availability.'}
              </p>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                disabled={demoMutation.isPending}
                onClick={() => demoMutation.mutate()}
                className="font-nav inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#073B2B] px-6 py-3 text-sm font-semibold text-[#F7F5ED] shadow-sm transition hover:bg-[#14583D] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {demoMutation.isPending ? (
                  <Loader2
                    className="h-4 w-4 motion-safe:animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Sparkles className="h-4 w-4 text-[#F6B51B]" aria-hidden="true" />
                )}
                Start Quick Demo Session ({selectedCity} · Veg)
              </button>

              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="font-nav inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#073B2B]/25 bg-[#F7F5ED] px-6 py-3 text-sm font-semibold text-[#073B2B] transition hover:border-[#073B2B] hover:bg-white"
              >
                Sign In / Customize Profile
              </button>
            </div>
          </div>
        )}

        {/* Loading Skeletons */}
        {token && restaurantsQuery.isLoading && (
          <div
            className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
            aria-label="Loading restaurants"
          >
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="overflow-hidden rounded-2xl border border-[#073B2B]/10 bg-white p-4 shadow-sm"
              >
                <div className="h-44 w-full rounded-xl bg-[#073B2B]/10 motion-safe:animate-pulse" />
                <div className="mt-4 h-5 w-2/3 rounded bg-[#073B2B]/10 motion-safe:animate-pulse" />
                <div className="mt-2 h-4 w-1/2 rounded bg-[#073B2B]/10 motion-safe:animate-pulse" />
                <div className="mt-6 h-10 w-full rounded-xl bg-[#073B2B]/10 motion-safe:animate-pulse" />
              </div>
            ))}
          </div>
        )}

        {/* Error State */}
        {token && restaurantsQuery.isError && (
          <div
            role="alert"
            className="mt-10 flex flex-col items-center rounded-2xl border border-red-200 bg-red-50/70 p-8 text-center"
          >
            <AlertCircle className="h-7 w-7 text-red-700" aria-hidden="true" />
            <h3 className="font-display mt-3 text-xl font-semibold text-red-900">
              Could Not Load Restaurants
            </h3>
            <p className="mt-1 max-w-md text-sm text-red-800">
              {restaurantsQuery.error instanceof ApiClientError
                ? restaurantsQuery.error.message
                : 'A network or server error occurred while fetching restaurants.'}
            </p>
            <button
              type="button"
              onClick={() => void restaurantsQuery.refetch()}
              className="font-nav mt-5 inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#073B2B] px-5 py-2.5 text-xs font-semibold text-[#F7F5ED] transition hover:bg-[#14583D]"
            >
              Retry
            </button>
          </div>
        )}

        {/* Empty State */}
        {token &&
          !restaurantsQuery.isLoading &&
          !restaurantsQuery.isError &&
          restaurants.length === 0 && (
            <div className="mt-10 rounded-2xl border border-[#073B2B]/12 bg-white p-10 text-center">
              <Utensils
                className="mx-auto h-8 w-8 text-[#777D74]"
                aria-hidden="true"
              />
              <h3 className="font-display mt-3 text-2xl font-semibold text-[#17251D]">
                No Matching Restaurants Found
              </h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-[#777D74]">
                No kitchens in {selectedCity} matched your current cuisine, ETA, open
                status, and dietary safety filters.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="font-nav mt-5 inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#073B2B] px-5 py-2.5 text-xs font-semibold text-[#F7F5ED] transition hover:bg-[#14583D]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset Filters
              </button>
            </div>
          )}

        {/* Restaurant Cards Grid */}
        {token &&
          !restaurantsQuery.isLoading &&
          !restaurantsQuery.isError &&
          restaurants.length > 0 && (
            <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {restaurants.map((restaurant) => {
                const visual = getFoodVisual(restaurant.cuisine, restaurant.id);
                const priceSymbols = '₹'.repeat(
                  Math.max(1, Math.min(4, restaurant.price_band || 1)),
                );

                return (
                  <article
                    key={restaurant.id}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-[#073B2B]/10 bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-[#14583D]/35 hover:shadow-lg"
                  >
                    <div className="relative h-44 w-full overflow-hidden">
                      <img
                        src={visual.dataUri}
                        alt={`${restaurant.name} — ${restaurant.cuisine}`}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        loading="lazy"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-[#04291F]/70 via-transparent to-transparent"
                      />
                      <span
                        className={`font-nav absolute top-3.5 left-3.5 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold shadow-sm ${
                          restaurant.is_open
                            ? 'bg-[#073B2B]/90 text-[#83A95B]'
                            : 'bg-[#17251D]/85 text-[#F7F5ED]/75'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            restaurant.is_open ? 'bg-[#83A95B]' : 'bg-[#777D74]'
                          }`}
                          aria-hidden="true"
                        />
                        {restaurant.is_open ? 'Open Now' : 'Closed'}
                      </span>

                      <span className="font-price absolute right-3.5 bottom-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-[#17251D] shadow-sm">
                        <Star
                          className="h-3.5 w-3.5 fill-[#F6B51B] text-[#F6B51B]"
                          aria-hidden="true"
                        />
                        {Number(restaurant.rating).toFixed(1)}
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-5">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-display text-xl leading-snug font-semibold text-[#17251D]">
                            {restaurant.name}
                          </h3>
                          <span
                            className="font-price shrink-0 text-xs font-bold text-[#14583D]"
                            aria-label={`Price band ${restaurant.price_band} out of 4`}
                          >
                            {priceSymbols}
                          </span>
                        </div>

                        <p className="font-nav mt-1 text-xs font-medium text-[#777D74]">
                          {restaurant.cuisine} · {restaurant.city}
                        </p>

                        <div className="font-nav mt-3 flex flex-wrap items-center gap-2 text-xs text-[#17251D]">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#F7F5ED] px-2.5 py-1 font-semibold">
                            <Clock
                              className="h-3.5 w-3.5 text-[#14583D]"
                              aria-hidden="true"
                            />
                            {restaurant.estimated_eta_minutes} min
                          </span>

                          {restaurant.matching_dishes.length > 0 && (
                            <span className="inline-flex items-center rounded-full bg-[#83A95B]/15 px-2.5 py-1 font-semibold text-[#073B2B]">
                              {restaurant.matching_dishes.length}{' '}
                              {restaurant.matching_dishes.length === 1
                                ? 'compliant dish'
                                : 'compliant dishes'}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-5 pt-4 border-t border-[#073B2B]/10">
                        <button
                          type="button"
                          onClick={() => handleViewMenu(restaurant.id)}
                          className="font-nav w-full cursor-pointer rounded-xl bg-[#073B2B] px-4 py-2.5 text-sm font-semibold text-[#F7F5ED] transition hover:bg-[#14583D]"
                        >
                          View Menu
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
      </div>
    </section>
  );
}

export default RestaurantsSection;

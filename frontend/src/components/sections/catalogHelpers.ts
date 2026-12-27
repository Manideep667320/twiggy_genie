import { useEffect, useState } from 'react';
import type { ShowcaseCategory } from '../../lib/foodVisuals';
import type { SupportedCity } from '../../types/api';

export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(value);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}

export interface RestaurantsQueryKeyParams {
  city: SupportedCity;
  cuisine: string | null;
  query: string;
  maxEta: number | undefined;
  openOnly: boolean;
  diet: string | null;
  allergensKey: string;
}

export function buildRestaurantsQueryKey(params: RestaurantsQueryKeyParams) {
  return [
    'restaurants',
    params.city,
    params.cuisine,
    params.query,
    params.maxEta ?? null,
    params.openOnly,
    params.diet,
    params.allergensKey,
  ] as const;
}

export function isShowcaseCategoryActive(
  category: ShowcaseCategory,
  selectedCuisine: string | null,
  searchQuery: string,
): boolean {
  const expectedQuery = (category.queryFilter ?? '').trim().toLowerCase();
  const currentQuery = searchQuery.trim().toLowerCase();

  if (category.cuisineFilter) {
    return (
      selectedCuisine?.toLowerCase() === category.cuisineFilter.toLowerCase() &&
      currentQuery === expectedQuery
    );
  }
  return selectedCuisine === null && currentQuery === expectedQuery;
}

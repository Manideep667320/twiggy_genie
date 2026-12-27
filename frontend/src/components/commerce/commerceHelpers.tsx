import { useEffect } from 'react';
import { Flame, Leaf, AlertTriangle, ShieldCheck } from 'lucide-react';
import { ApiClientError } from '../../api/client';
import type { VegType } from '../../types/api';

export const COMMON_ALLERGENS = [
  'peanut',
  'dairy',
  'gluten',
  'soy',
  'tree_nut',
  'egg',
  'shellfish',
] as const;

export function extractApiError(err: unknown): {
  errorCode: string;
  message: string;
  details: Record<string, unknown>;
} {
  if (err instanceof ApiClientError) {
    return {
      errorCode: err.errorCode,
      message: err.message,
      details: err.details,
    };
  }
  if (err instanceof Error) {
    return {
      errorCode: 'INTERNAL_ERROR',
      message: err.message,
      details: {},
    };
  }
  return {
    errorCode: 'INTERNAL_ERROR',
    message: 'An unexpected error occurred.',
    details: {},
  };
}

export function useEscapeKey(isOpen: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);
}

export function VegBadge({
  vegType,
  jainFriendly,
  compact = false,
}: {
  vegType: VegType;
  jainFriendly?: boolean;
  compact?: boolean;
}) {
  const config: Record<
    VegType,
    { label: string; border: string; dot: string; text: string }
  > = {
    veg: {
      label: 'Veg',
      border: 'border-[#14583D]',
      dot: 'bg-[#14583D]',
      text: 'text-[#14583D]',
    },
    egg: {
      label: 'Egg',
      border: 'border-[#D97706]',
      dot: 'bg-[#D97706]',
      text: 'text-[#B45309]',
    },
    nonveg: {
      label: 'Non-Veg',
      border: 'border-[#B91C1C]',
      dot: 'bg-[#B91C1C]',
      text: 'text-[#B91C1C]',
    },
  };

  const c = config[vegType] ?? config.veg;

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span
        className={`inline-flex items-center gap-1 rounded-full border bg-white/90 px-2 py-0.5 text-[11px] font-semibold ${c.border} ${c.text}`}
      >
        <span
          className={`inline-flex h-3 w-3 items-center justify-center rounded-[2px] border ${c.border}`}
          aria-hidden="true"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${c.dot}`} />
        </span>
        {!compact && <span>{c.label}</span>}
      </span>
      {jainFriendly && (
        <span className="inline-flex items-center gap-1 rounded-full bg-[#83A95B]/20 px-2 py-0.5 text-[11px] font-semibold text-[#073B2B]">
          <Leaf className="h-3 w-3 text-[#14583D]" />
          <span>Jain</span>
        </span>
      )}
    </span>
  );
}

export function SpiceBadge({ level }: { level: number }) {
  const safeLevel = Math.max(0, Math.min(5, Math.round(level)));
  const label =
    safeLevel === 0
      ? 'No Spice'
      : safeLevel <= 2
        ? `Mild (${safeLevel}/5)`
        : safeLevel === 3
          ? `Medium (${safeLevel}/5)`
          : `Spicy (${safeLevel}/5)`;

  const tone =
    safeLevel === 0
      ? 'bg-[#777D74]/10 text-[#17251D]'
      : safeLevel <= 2
        ? 'bg-[#F6B51B]/15 text-[#7C5800]'
        : 'bg-[#DC2626]/10 text-[#991B1B]';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${tone}`}
      title={`Spice level ${safeLevel} of 5`}
    >
      <Flame className="h-3 w-3" />
      <span>{label}</span>
    </span>
  );
}

export function AllergenTags({
  allergens,
  allergenMetadataKnown = true,
  darkSurface = false,
}: {
  allergens: string[] | null | undefined;
  allergenMetadataKnown?: boolean;
  darkSurface?: boolean;
}) {
  if (allergens === null || allergens === undefined || !allergenMetadataKnown) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#F6B51B]/60 bg-[#F6B51B]/15 px-2 py-0.5 text-[11px] font-semibold text-[#92400E]">
        <AlertTriangle className="h-3 w-3 shrink-0" />
        <span>Allergens unverified</span>
      </span>
    );
  }

  if (allergens.length === 0) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
          darkSurface
            ? 'bg-[#83A95B]/20 text-[#D9F0B8]'
            : 'bg-[#14583D]/10 text-[#14583D]'
        }`}
      >
        <ShieldCheck className="h-3 w-3" />
        <span>No declared allergens</span>
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {allergens.map((item) => (
        <span
          key={item}
          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${
            darkSurface
              ? 'bg-white/10 text-[#F7F5ED]/90'
              : 'bg-[#17251D]/8 text-[#17251D]'
          }`}
        >
          Contains {item.replace(/_/g, ' ')}
        </span>
      ))}
    </span>
  );
}

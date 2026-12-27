import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  formatINR,
  parseDecimal,
  placeOrder,
  previewOrder,
} from '../../api/client';
import { useAppStore } from '../../store/appStore';
import {
  extractApiError,
  useEscapeKey,
  VegBadge,
} from './commerceHelpers';

export interface CheckoutConfirmModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  onOrderPlaced?: (orderId: string) => void;
}

function formatCountdown(seconds: number): string {
  if (seconds <= 0) {
    return '00:00';
  }
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CheckoutConfirmModal({
  isOpen,
  onClose,
  onOrderPlaced,
}: CheckoutConfirmModalProps) {
  const queryClient = useQueryClient();
  const pendingPreview = useAppStore((s) => s.pendingPreview);
  const cart = useAppStore((s) => s.cart);
  const token = useAppStore((s) => s.token);
  const storeOpen = useAppStore((s) => s.checkoutModalOpen);
  const setCheckoutModalOpen = useAppStore((s) => s.setCheckoutModalOpen);
  const setOrderTrackerOpen = useAppStore((s) => s.setOrderTrackerOpen);

  const open = isOpen ?? storeOpen;

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else {
      setCheckoutModalOpen(false);
    }
  };

  useEscapeKey(open, handleClose);

  const [loadingPreview, setLoadingPreview] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [highValueConfirmed, setHighValueConfirmed] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(0);
  const wasOpenRef = useRef(false);

  const runRefreshPreview = async () => {
    setErrorCode(null);
    setErrorMsg(null);
    setHighValueConfirmed(false);
    setLoadingPreview(true);
    try {
      await previewOrder();
    } catch (err) {
      const parsed = extractApiError(err);
      setErrorCode(parsed.errorCode);
      setErrorMsg(parsed.message);
    } finally {
      setLoadingPreview(false);
    }
  };

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;

    if (!open) {
      return;
    }

    if (justOpened) {
      setHighValueConfirmed(false);
      setErrorCode(null);
      setErrorMsg(null);

      if (!pendingPreview && token) {
        void runRefreshPreview();
      }
    }
  }, [open, pendingPreview, token]);

  useEffect(() => {
    if (!open || !pendingPreview) {
      setSecondsRemaining(0);
      return;
    }
    const computeRemaining = () => {
      const expiresMs = Date.parse(pendingPreview.expires_at);
      if (Number.isNaN(expiresMs)) {
        return 0;
      }
      return Math.max(0, Math.floor((expiresMs - Date.now()) / 1000));
    };

    setSecondsRemaining(computeRemaining());
    const timer = window.setInterval(() => {
      setSecondsRemaining(computeRemaining());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, pendingPreview]);

  if (!open) {
    return null;
  }

  const isExpired =
    Boolean(pendingPreview) &&
    secondsRemaining <= 0 &&
    !Number.isNaN(Date.parse(pendingPreview!.expires_at));

  const needsStaleRefresh =
    isExpired ||
    errorCode === 'CART_MODIFIED_AFTER_PREVIEW' ||
    errorCode === 'CONFIRMATION_EXPIRED' ||
    errorCode === 'CONFIRMATION_ALREADY_USED';

  const requiresHighValue = Boolean(
    pendingPreview?.requires_high_value_confirmation ||
      (pendingPreview && parseDecimal(pendingPreview.total_amount) > 2000),
  );

  const canPlace =
    Boolean(pendingPreview) &&
    !placing &&
    !loadingPreview &&
    !isExpired &&
    (!requiresHighValue || highValueConfirmed);

  const handlePlaceOrder = async () => {
    if (!pendingPreview) {
      return;
    }
    setErrorCode(null);
    setErrorMsg(null);
    setPlacing(true);
    try {
      const placed = await placeOrder({
        confirmation_id: pendingPreview.confirmation_id,
        high_value_confirmed: requiresHighValue ? highValueConfirmed : false,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['cart'] }),
        queryClient.invalidateQueries({ queryKey: ['orders'] }),
        queryClient.invalidateQueries({ queryKey: ['order', placed.order_id] }),
      ]);
      setCheckoutModalOpen(false);
      setOrderTrackerOpen(true);
      onOrderPlaced?.(placed.order_id);
      if (onClose) {
        onClose();
      }
    } catch (err) {
      const parsed = extractApiError(err);
      setErrorCode(parsed.errorCode);
      setErrorMsg(parsed.message);
    } finally {
      setPlacing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04291F]/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-confirm-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[#073B2B]/15 bg-[#F7F5ED] text-[#17251D] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#073B2B]/10 bg-[#073B2B] px-6 py-4 text-[#F7F5ED]">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#F6B51B] text-[#04291F]">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h2 id="checkout-confirm-title" className="font-display text-xl font-semibold">
                Confirm Your Order
              </h2>
              <p className="text-xs text-[#F7F5ED]/75">
                Server-validated, single-use, cart-version-bound checkout
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close checkout confirmation modal"
            className="rounded-full p-2 text-[#F7F5ED]/80 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {loadingPreview && !pendingPreview ? (
            <div className="space-y-4">
              <div className="h-24 animate-pulse rounded-2xl bg-[#073B2B]/10" />
              <div className="h-44 animate-pulse rounded-2xl bg-[#073B2B]/10" />
            </div>
          ) : errorMsg && !pendingPreview ? (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-red-900"
            >
              <ShieldAlert className="mx-auto h-9 w-9 text-red-600" />
              <p className="mt-2 font-semibold">{errorCode || 'Preview Failed'}</p>
              <p className="mt-1 text-sm">{errorMsg}</p>
              <button
                type="button"
                onClick={() => void runRefreshPreview()}
                className="font-nav mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#073B2B] px-5 py-2 text-xs font-semibold text-[#F7F5ED]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry Preview
              </button>
            </div>
          ) : pendingPreview ? (
            <div className="space-y-5">
              {/* Authoritative Confirmation Metadata */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#073B2B]/12 bg-white px-4 py-3 text-xs">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#777D74]">Confirmation ID:</span>
                    <code className="rounded bg-[#073B2B]/8 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#073B2B]">
                      {pendingPreview.confirmation_id}
                    </code>
                  </div>
                  <div className="flex items-center gap-3 text-[#777D74]">
                    <span>
                      Cart Version:{' '}
                      <strong className="text-[#17251D]">
                        v{pendingPreview.cart_version}
                      </strong>
                    </span>
                    {cart?.restaurant_name && (
                      <span>
                        Kitchen:{' '}
                        <strong className="text-[#17251D]">{cart.restaurant_name}</strong>
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className={`font-price inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-bold ${
                    isExpired
                      ? 'bg-red-100 text-red-800'
                      : 'bg-[#83A95B]/20 text-[#073B2B]'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  {isExpired
                    ? 'Preview Expired'
                    : `Expires in ${formatCountdown(secondsRemaining)}`}
                </div>
              </div>

              {/* Error / Stale Banner */}
              {(errorMsg || isExpired) && (
                <div
                  role="alert"
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 sm:flex-row sm:items-center"
                >
                  <div>
                    <p className="font-semibold">
                      {errorCode || (isExpired ? 'CONFIRMATION_EXPIRED' : 'Checkout Error')}
                    </p>
                    <p className="mt-0.5 text-xs">
                      {errorMsg ||
                        'Your confirmation window expired. Refresh to generate a fresh backend confirmation.'}
                    </p>
                  </div>
                  {needsStaleRefresh && (
                    <button
                      type="button"
                      disabled={loadingPreview}
                      onClick={() => void runRefreshPreview()}
                      className="font-nav inline-flex shrink-0 items-center gap-1.5 rounded-full bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {loadingPreview ? 'Refreshing...' : 'Refresh Preview'}
                    </button>
                  )}
                </div>
              )}

              {/* High-Value Warning Banner */}
              {requiresHighValue && (
                <div className="rounded-2xl border-2 border-[#F6B51B] bg-[#FFFBEB] p-4">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" />
                    <div className="space-y-2.5">
                      <div>
                        <p className="font-nav text-sm font-bold text-[#7C5800]">
                          High-Value Order Confirmation Required (&gt; ₹2,000.00)
                        </p>
                        <p className="mt-0.5 text-xs text-[#92400E]">
                          Total payable is{' '}
                          <strong className="font-price">
                            {formatINR(pendingPreview.total_amount)}
                          </strong>
                          . Backend safety rules require explicit confirmation before placement.
                        </p>
                      </div>
                      <label className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-white/80 px-3 py-2 text-xs font-semibold text-[#17251D]">
                        <input
                          type="checkbox"
                          checked={highValueConfirmed}
                          onChange={(e) => setHighValueConfirmed(e.target.checked)}
                          className="h-4 w-4 accent-[#073B2B]"
                        />
                        <span>
                          I explicitly confirm this high-value order exceeding ₹2,000
                        </span>
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {/* Delivery Address & ETA */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-[#073B2B]/12 bg-white p-4">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#777D74]">
                    <MapPin className="h-3.5 w-3.5 text-[#14583D]" />
                    Delivery Address
                  </div>
                  <p className="mt-1.5 text-sm font-medium text-[#17251D]">
                    {pendingPreview.delivery_address}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#073B2B]/12 bg-white p-4">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#777D74]">
                    <Clock className="h-3.5 w-3.5 text-[#14583D]" />
                    Estimated Arrival
                  </div>
                  <p className="font-price mt-1.5 text-sm font-semibold text-[#17251D]">
                    {pendingPreview.estimated_eta_minutes} minutes
                  </p>
                </div>
              </div>

              {/* Itemized Lines */}
              <div className="rounded-2xl border border-[#073B2B]/12 bg-white p-4">
                <h3 className="font-nav text-xs font-bold uppercase tracking-wider text-[#777D74]">
                  Itemized Summary ({pendingPreview.items.length})
                </h3>
                <ul className="mt-3 divide-y divide-[#073B2B]/8">
                  {pendingPreview.items.map((item) => (
                    <li
                      key={item.dish_id}
                      className="flex items-center justify-between gap-3 py-2.5 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-price font-semibold text-[#073B2B]">
                            {item.quantity}×
                          </span>
                          <span className="truncate font-medium text-[#17251D]">
                            {item.dish_name}
                          </span>
                          <VegBadge
                            vegType={item.veg_type}
                            jainFriendly={item.jain_friendly}
                            compact
                          />
                        </div>
                      </div>
                      <span className="font-price font-semibold text-[#17251D]">
                        {formatINR(item.line_total)}
                      </span>
                    </li>
                  ))}
                </ul>

                <dl className="mt-3 space-y-1.5 border-t border-[#073B2B]/10 pt-3 text-sm">
                  <div className="flex justify-between text-[#777D74]">
                    <dt>Subtotal</dt>
                    <dd className="font-price text-[#17251D]">
                      {formatINR(pendingPreview.subtotal)}
                    </dd>
                  </div>
                  <div className="flex justify-between text-[#777D74]">
                    <dt>Delivery Fee</dt>
                    <dd className="font-price text-[#17251D]">
                      {formatINR(pendingPreview.delivery_fee)}
                    </dd>
                  </div>
                  <div className="flex justify-between text-[#777D74]">
                    <dt>Taxes</dt>
                    <dd className="font-price text-[#17251D]">
                      {formatINR(pendingPreview.tax_amount)}
                    </dd>
                  </div>
                  <div className="flex justify-between border-t border-[#073B2B]/10 pt-2 text-base font-bold text-[#073B2B]">
                    <dt>Total Payable</dt>
                    <dd className="font-price">
                      {formatINR(pendingPreview.total_amount)}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Allergen Disclaimer */}
              <div className="rounded-2xl border border-[#073B2B]/12 bg-[#073B2B]/5 px-4 py-3 text-xs text-[#17251D]">
                <strong className="font-semibold">Allergen Safety Note:</strong>{' '}
                {pendingPreview.allergen_disclaimer}
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        {pendingPreview && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#073B2B]/10 bg-white px-6 py-4">
            <button
              type="button"
              disabled={loadingPreview || placing}
              onClick={() => void runRefreshPreview()}
              className="font-nav inline-flex items-center gap-1.5 rounded-full border border-[#073B2B]/20 px-4 py-2.5 text-xs font-semibold text-[#17251D] transition hover:bg-[#F7F5ED] disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh Preview
            </button>

            <button
              type="button"
              disabled={!canPlace}
              onClick={() => void handlePlaceOrder()}
              className="font-nav inline-flex items-center gap-2 rounded-full bg-[#073B2B] px-6 py-3 text-sm font-bold text-[#F7F5ED] shadow-md transition hover:bg-[#14583D] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4 text-[#F6B51B]" />
              {placing ? 'Placing Order...' : 'Confirm & Place Order'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default CheckoutConfirmModal;

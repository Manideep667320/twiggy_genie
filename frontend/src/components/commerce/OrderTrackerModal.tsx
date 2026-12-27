import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  CheckCircle2,
  ChefHat,
  Clock,
  MapPin,
  PackageCheck,
  RefreshCw,
  Truck,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  cancelOrder,
  formatINR,
  getOrder,
  listOrders,
} from '../../api/client';
import { useAppStore } from '../../store/appStore';
import type { OrderStatus } from '../../types/api';
import {
  extractApiError,
  useEscapeKey,
} from './commerceHelpers';

export interface OrderTrackerModalProps {
  isOpen?: boolean;
  orderId?: string | null;
  onClose?: () => void;
}

const ORDER_STEPS: Array<{
  status: Exclude<OrderStatus, 'CANCELLED'>;
  label: string;
  Icon: typeof Clock;
}> = [
  { status: 'PLACED', label: 'Placed', Icon: PackageCheck },
  { status: 'ACCEPTED', label: 'Accepted', Icon: CheckCircle2 },
  { status: 'PREPARING', label: 'Preparing', Icon: ChefHat },
  { status: 'OUT_FOR_DELIVERY', label: 'On the Way', Icon: Truck },
  { status: 'DELIVERED', label: 'Delivered', Icon: UtensilsCrossed },
];

const ACTIVE_POLL_STATUSES = new Set<OrderStatus>([
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
]);

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function OrderTrackerModal({
  isOpen,
  orderId,
  onClose,
}: OrderTrackerModalProps) {
  const queryClient = useQueryClient();
  const token = useAppStore((s) => s.token);
  const storeActiveOrderId = useAppStore((s) => s.activeOrderId);
  const setActiveOrderId = useAppStore((s) => s.setActiveOrderId);
  const storeOpen = useAppStore((s) => s.orderTrackerOpen);
  const setOrderTrackerOpen = useAppStore((s) => s.setOrderTrackerOpen);

  const open = isOpen ?? storeOpen;

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else {
      setOrderTrackerOpen(false);
    }
  };

  useEscapeKey(open, handleClose);

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    orderId ?? storeActiveOrderId ?? null,
  );
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setSelectedOrderId(null);
      return;
    }
    const incoming = orderId ?? storeActiveOrderId ?? null;
    setSelectedOrderId(incoming);
  }, [token, orderId, storeActiveOrderId]);

  useEffect(() => {
    if (open) {
      setConfirmingCancel(false);
      setCancelReason('');
      setCancelError(null);
    }
  }, [open, selectedOrderId]);

  const ordersListQuery = useQuery({
    queryKey: ['orders', token],
    queryFn: ({ signal }) => listOrders(signal),
    enabled: Boolean(open && token),
  });

  useEffect(() => {
    if (!selectedOrderId && ordersListQuery.data && ordersListQuery.data.length > 0) {
      setSelectedOrderId(ordersListQuery.data[0].order_id);
    }
  }, [selectedOrderId, ordersListQuery.data]);

  const orderDetailQuery = useQuery({
    queryKey: ['order', selectedOrderId, token],
    queryFn: ({ signal }) => getOrder(selectedOrderId!, signal),
    enabled: Boolean(open && token && selectedOrderId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (!status) {
        return false;
      }
      return ACTIVE_POLL_STATUSES.has(status) ? 4000 : false;
    },
  });

  if (!open) {
    return null;
  }

  const order = orderDetailQuery.data;
  const recentOrders = ordersListQuery.data ?? [];
  const isPolling = order ? ACTIVE_POLL_STATUSES.has(order.status) : false;

  const activeStepIndex = order
    ? ORDER_STEPS.findIndex((step) => step.status === order.status)
    : -1;

  const handleCancelOrder = async () => {
    if (!order || !order.can_cancel) {
      return;
    }
    setCancelError(null);
    setCancelling(true);
    try {
      await cancelOrder(order.order_id, {
        reason: cancelReason.trim() || 'Cancelled by user from order tracker',
      });
      setConfirmingCancel(false);
      setCancelReason('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['order', order.order_id] }),
        queryClient.invalidateQueries({ queryKey: ['orders'] }),
      ]);
    } catch (err) {
      setCancelError(extractApiError(err).message);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#04291F]/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-tracker-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[#073B2B]/15 bg-[#F7F5ED] text-[#17251D] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#073B2B]/10 bg-[#073B2B] px-6 py-4 text-[#F7F5ED]">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#F6B51B] text-[#04291F]">
              <Truck className="h-5 w-5" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="order-tracker-title" className="font-display text-xl font-semibold">
                  Order Tracker
                </h2>
                {isPolling && (
                  <span className="font-nav inline-flex items-center gap-1 rounded-full bg-[#14583D] px-2.5 py-0.5 text-[11px] font-semibold text-[#83A95B]">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#F6B51B]" />
                    Live (4s)
                  </span>
                )}
              </div>
              <p className="text-xs text-[#F7F5ED]/75">
                Real-time backend order state &amp; transition timeline
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close order tracker modal"
            className="rounded-full p-2 text-[#F7F5ED]/80 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* Recent Orders Selector */}
          {recentOrders.length > 0 && (
            <div className="mb-5">
              <p className="font-nav mb-2 text-xs font-bold uppercase tracking-wider text-[#777D74]">
                Recent Orders ({recentOrders.length})
              </p>
              <div className="flex flex-wrap gap-2">
                {recentOrders.slice(0, 6).map((item) => {
                  const isSelected = item.order_id === selectedOrderId;
                  return (
                    <button
                      key={item.order_id}
                      type="button"
                      onClick={() => {
                        setSelectedOrderId(item.order_id);
                        setActiveOrderId(item.order_id);
                      }}
                      className={`font-nav inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                        isSelected
                          ? 'border-[#073B2B] bg-[#073B2B] text-[#F7F5ED]'
                          : 'border-[#073B2B]/15 bg-white text-[#17251D] hover:border-[#14583D]'
                      }`}
                    >
                      <span className="truncate max-w-[140px]">
                        {item.restaurant_name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] ${
                          isSelected
                            ? 'bg-white/15 text-[#F6B51B]'
                            : 'bg-[#073B2B]/8 text-[#073B2B]'
                        }`}
                      >
                        {item.status}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {orderDetailQuery.isLoading && !order ? (
            <div className="space-y-4">
              <div className="h-28 animate-pulse rounded-2xl bg-[#073B2B]/10" />
              <div className="h-44 animate-pulse rounded-2xl bg-[#073B2B]/10" />
            </div>
          ) : orderDetailQuery.isError ? (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-red-900"
            >
              <p className="font-semibold">Unable to load order details</p>
              <p className="mt-1 text-sm">
                {extractApiError(orderDetailQuery.error).message}
              </p>
              <button
                type="button"
                onClick={() => void orderDetailQuery.refetch()}
                className="font-nav mt-4 inline-flex items-center gap-1.5 rounded-full bg-red-700 px-4 py-2 text-xs font-semibold text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          ) : !order ? (
            <div className="rounded-2xl border border-[#073B2B]/12 bg-white p-8 text-center">
              <Truck className="mx-auto h-10 w-10 text-[#777D74]" />
              <h3 className="font-display mt-3 text-xl font-semibold">No orders yet</h3>
              <p className="mt-2 text-sm text-[#777D74]">
                Place an order on Twiggy from your cart or Twiggy Genie to track live kitchen progress.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Order Summary Header */}
              <div className="rounded-2xl border border-[#073B2B]/12 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#14583D]">
                      {order.restaurant_name}
                    </p>
                    <h3 className="font-display mt-0.5 text-2xl font-semibold text-[#17251D]">
                      Order{' '}
                      <code className="font-mono text-base font-semibold text-[#073B2B]">
                        #{order.order_id.slice(0, 8)}
                      </code>
                    </h3>
                    <p className="mt-1 text-xs text-[#777D74]">
                      Placed {formatTimestamp(order.placed_at)} · Full ID:{' '}
                      <span className="font-mono">{order.order_id}</span>
                    </p>
                  </div>

                  <div className="text-right">
                    <span
                      className={`font-nav inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold ${
                        order.status === 'CANCELLED'
                          ? 'bg-red-100 text-red-800'
                          : order.status === 'DELIVERED'
                            ? 'bg-[#83A95B]/25 text-[#073B2B]'
                            : 'bg-[#F6B51B]/25 text-[#7C5800]'
                      }`}
                    >
                      {order.status.replace(/_/g, ' ')}
                    </span>
                    <p className="font-price mt-1.5 text-sm font-bold text-[#073B2B]">
                      {formatINR(order.total_amount)}
                    </p>
                  </div>
                </div>

                {/* 5-step Visual Progress Bar or Cancelled Banner */}
                {order.status === 'CANCELLED' ? (
                  <div className="mt-5 flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
                    <Ban className="h-5 w-5 shrink-0 text-red-600" />
                    <span>
                      This order was cancelled. Live polling has stopped automatically.
                    </span>
                  </div>
                ) : (
                  <div className="mt-6">
                    <div className="grid grid-cols-5 gap-2">
                      {ORDER_STEPS.map((step, index) => {
                        const completed = activeStepIndex >= index;
                        const current = activeStepIndex === index;
                        const StepIcon = step.Icon;
                        return (
                          <div key={step.status} className="flex flex-col items-center text-center">
                            <div className="relative flex w-full items-center justify-center">
                              {index > 0 && (
                                <div
                                  className={`absolute left-0 right-1/2 top-1/2 h-1 -translate-y-1/2 ${
                                    completed ? 'bg-[#14583D]' : 'bg-[#073B2B]/12'
                                  }`}
                                />
                              )}
                              {index < ORDER_STEPS.length - 1 && (
                                <div
                                  className={`absolute left-1/2 right-0 top-1/2 h-1 -translate-y-1/2 ${
                                    activeStepIndex > index
                                      ? 'bg-[#14583D]'
                                      : 'bg-[#073B2B]/12'
                                  }`}
                                />
                              )}
                              <span
                                className={`relative z-10 inline-flex h-9 w-9 items-center justify-center rounded-full border-2 transition ${
                                  current
                                    ? 'border-[#F6B51B] bg-[#073B2B] text-[#F6B51B] shadow-md'
                                    : completed
                                      ? 'border-[#14583D] bg-[#14583D] text-white'
                                      : 'border-[#073B2B]/15 bg-white text-[#777D74]'
                                }`}
                              >
                                <StepIcon className="h-4 w-4" />
                              </span>
                            </div>
                            <span
                              className={`font-nav mt-2 text-[11px] font-semibold leading-tight ${
                                completed ? 'text-[#073B2B]' : 'text-[#777D74]'
                              }`}
                            >
                              {step.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Delivery Snapshot & ETA */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-[#073B2B]/12 bg-white p-4">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#777D74]">
                    <MapPin className="h-3.5 w-3.5 text-[#14583D]" />
                    Delivery Address Snapshot
                  </div>
                  <p className="mt-1.5 text-sm font-medium text-[#17251D]">
                    {order.delivery_address}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#073B2B]/12 bg-white p-4">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#777D74]">
                    <Clock className="h-3.5 w-3.5 text-[#14583D]" />
                    Estimated ETA
                  </div>
                  <p className="font-price mt-1.5 text-sm font-semibold text-[#17251D]">
                    {order.estimated_eta_minutes} minutes
                  </p>
                </div>
              </div>

              {/* Itemized Snapshot */}
              <div className="rounded-2xl border border-[#073B2B]/12 bg-white p-4">
                <h4 className="font-nav text-xs font-bold uppercase tracking-wider text-[#777D74]">
                  Itemized Snapshot ({order.items.length})
                </h4>
                <ul className="mt-3 divide-y divide-[#073B2B]/8">
                  {order.items.map((item) => (
                    <li
                      key={item.dish_id}
                      className="flex items-center justify-between py-2 text-sm"
                    >
                      <div>
                        <span className="font-price font-semibold text-[#073B2B]">
                          {item.quantity}×
                        </span>{' '}
                        <span className="font-medium text-[#17251D]">{item.dish_name}</span>
                        <span className="font-price ml-2 text-xs text-[#777D74]">
                          ({formatINR(item.unit_price)} ea)
                        </span>
                      </div>
                      <span className="font-price font-semibold text-[#17251D]">
                        {formatINR(item.line_total)}
                      </span>
                    </li>
                  ))}
                </ul>
                <dl className="mt-3 space-y-1 border-t border-[#073B2B]/10 pt-3 text-xs">
                  <div className="flex justify-between text-[#777D74]">
                    <dt>Subtotal</dt>
                    <dd className="font-price">{formatINR(order.subtotal)}</dd>
                  </div>
                  <div className="flex justify-between text-[#777D74]">
                    <dt>Delivery Fee</dt>
                    <dd className="font-price">{formatINR(order.delivery_fee)}</dd>
                  </div>
                  <div className="flex justify-between text-[#777D74]">
                    <dt>Taxes</dt>
                    <dd className="font-price">{formatINR(order.tax_amount)}</dd>
                  </div>
                  <div className="flex justify-between pt-1 text-sm font-bold text-[#073B2B]">
                    <dt>Total Paid</dt>
                    <dd className="font-price">{formatINR(order.total_amount)}</dd>
                  </div>
                </dl>
              </div>

              {/* Event History */}
              <div className="rounded-2xl border border-[#073B2B]/12 bg-white p-4">
                <h4 className="font-nav text-xs font-bold uppercase tracking-wider text-[#777D74]">
                  Event History
                </h4>
                <ol className="mt-3 space-y-2.5">
                  {order.events.map((ev, idx) => (
                    <li
                      key={`${ev.new_state}-${ev.created_at}-${idx}`}
                      className="flex items-start justify-between gap-3 rounded-xl bg-[#F7F5ED] px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <p className="font-nav font-semibold text-[#17251D]">
                          {ev.previous_state ? `${ev.previous_state} → ` : ''}
                          {ev.new_state}
                        </p>
                        {ev.reason && (
                          <p className="mt-0.5 text-[#777D74]">{ev.reason}</p>
                        )}
                      </div>
                      <span className="shrink-0 text-[11px] text-[#777D74]">
                        {formatTimestamp(ev.created_at)}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>

              {/* Cancel Order Section */}
              {cancelError && (
                <div
                  role="alert"
                  className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-900"
                >
                  {cancelError}
                </div>
              )}

              {confirmingCancel && order.can_cancel && (
                <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
                  <p className="font-nav text-sm font-bold text-red-900">
                    Cancel this order?
                  </p>
                  <p className="mt-1 text-xs text-red-800">
                    Cancellation is allowed only while the order is PLACED or ACCEPTED.
                  </p>
                  <input
                    type="text"
                    maxLength={255}
                    placeholder="Optional reason (e.g. Changed my mind)"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    className="mt-3 w-full rounded-xl border border-red-200 bg-white px-3 py-2 text-xs text-[#17251D]"
                  />
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmingCancel(false)}
                      className="font-nav rounded-full border border-[#073B2B]/20 bg-white px-4 py-1.5 text-xs font-semibold text-[#17251D]"
                    >
                      Keep Order
                    </button>
                    <button
                      type="button"
                      disabled={cancelling}
                      onClick={() => void handleCancelOrder()}
                      className="font-nav rounded-full bg-red-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                    >
                      {cancelling ? 'Cancelling...' : 'Confirm Cancel'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {order && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#073B2B]/10 bg-white px-6 py-4">
            <button
              type="button"
              onClick={() => void orderDetailQuery.refetch()}
              className="font-nav inline-flex items-center gap-1.5 rounded-full border border-[#073B2B]/20 px-4 py-2 text-xs font-semibold text-[#17251D] hover:bg-[#F7F5ED]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh Status
            </button>

            <button
              type="button"
              disabled={!order.can_cancel || cancelling}
              onClick={() => setConfirmingCancel(true)}
              className="font-nav inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-5 py-2 text-xs font-bold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-45"
              title={
                order.can_cancel
                  ? 'Cancel this order'
                  : `Cannot cancel in ${order.status} state`
              }
            >
              <Ban className="h-3.5 w-3.5" />
              Cancel Order
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default OrderTrackerModal;

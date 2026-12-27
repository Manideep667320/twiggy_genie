import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Store,
  User,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  formatINR,
  getConversation,
  mutateCart,
  streamGenieChat,
} from '../../api/client';
import { getDishVisual, getFoodVisual } from '../../lib/foodVisuals';
import { useAppStore } from '../../store/appStore';
import type {
  DishDetail,
  DishSummary,
  MenuResponse,
  PreviewOrderResponse,
  RestaurantSearchResponse,
  RestaurantSummary,
} from '../../types/api';
import {
  AllergenTags,
  extractApiError,
  SpiceBadge,
  VegBadge,
} from './commerceHelpers';
import { FormattedGenieText } from './FormattedGenieText';

const EXPLICIT_TEXT_QUERY_RE =
  /\b(explain|compare|comparison|difference|why|allergen|policy|summarize|summary|list all|give me a list|bullets?|details|breakdown|break down|table|text only|in text|without cards|no cards)\b/i;

export interface AiOrderingSectionProps {
  className?: string;
  onOpenCheckout?: () => void;
  onOpenMenu?: (restaurantId: string) => void;
}

const SUGGESTED_PROMPTS = [
  'Find me spicy vegetarian food under ₹300.',
  'I want something without peanuts.',
  'Show me food that arrives within 30 minutes.',
  'Find me a popular biryani under ₹350.',
] as const;

interface ToolTraceItem {
  call_id: string;
  tool: string;
  arguments: Record<string, unknown>;
  status: 'running' | 'ok' | 'error';
  data?: Record<string, unknown>;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  toolTraces: ToolTraceItem[];
  confirmationPreview?: PreviewOrderResponse | null;
  error?: { error_code: string; message: string } | null;
  isStreaming?: boolean;
}

function isSearchRestaurantsData(
  data: Record<string, unknown> | undefined,
): data is Record<string, unknown> & RestaurantSearchResponse {
  return Boolean(data && Array.isArray(data.restaurants));
}

function isMenuData(
  data: Record<string, unknown> | undefined,
): data is Record<string, unknown> & MenuResponse {
  return Boolean(
    data &&
      typeof data.restaurant === 'object' &&
      data.restaurant !== null &&
      Array.isArray(data.dishes),
  );
}

function mapStoredConversationToMessages(
  rawMessages: Array<Record<string, unknown>>,
): ChatMessage[] {
  const mapped: ChatMessage[] = [];
  let pendingToolMap = new Map<string, ToolTraceItem>();

  for (let i = 0; i < rawMessages.length; i += 1) {
    const entry = rawMessages[i];
    const role = entry.role;
    const parts = Array.isArray(entry.parts)
      ? (entry.parts as Array<Record<string, unknown>>)
      : [];

    if (role === 'user') {
      const textPart = parts.find((p) => p.type === 'text' && typeof p.text === 'string');
      if (textPart) {
        mapped.push({
          id: `hist-user-${i}`,
          role: 'user',
          text: String(textPart.text),
          toolTraces: [],
        });
      } else {
        // Tool response parts bound to the previous assistant turn
        const lastAssistant = mapped[mapped.length - 1];
        if (lastAssistant && lastAssistant.role === 'assistant') {
          for (const part of parts) {
            if (part.type === 'function_response') {
              const callId = String(part.call_id ?? '');
              const resp = (part.response ?? {}) as Record<string, unknown>;
              const existing = pendingToolMap.get(callId);
              if (existing) {
                existing.status = resp.ok ? 'ok' : 'error';
                existing.data = (resp.result ?? {}) as Record<string, unknown>;
              }
            }
          }
        }
      }
    } else if (role === 'model') {
      const textChunks: string[] = [];
      const traces: ToolTraceItem[] = [];
      pendingToolMap = new Map<string, ToolTraceItem>();

      for (const part of parts) {
        if (part.type === 'text' && typeof part.text === 'string') {
          textChunks.push(part.text);
        } else if (part.type === 'function_call') {
          const callId = String(part.call_id ?? `call-${i}-${traces.length}`);
          const trace: ToolTraceItem = {
            call_id: callId,
            tool: String(part.name ?? 'tool'),
            arguments: (part.arguments ?? {}) as Record<string, unknown>,
            status: 'running',
          };
          traces.push(trace);
          pendingToolMap.set(callId, trace);
        }
      }

      const prev = mapped[mapped.length - 1];
      if (prev && prev.role === 'assistant') {
        prev.toolTraces = [...prev.toolTraces, ...traces];
        if (textChunks.length > 0) {
          prev.text = prev.text
            ? `${prev.text}\n${textChunks.join('')}`
            : textChunks.join('');
        }
      } else {
        mapped.push({
          id: `hist-assistant-${i}`,
          role: 'assistant',
          text: textChunks.join(''),
          toolTraces: traces,
        });
      }
    }
  }

  return mapped;
}

export function AiOrderingSection({
  className = '',
  onOpenCheckout,
  onOpenMenu,
}: AiOrderingSectionProps) {
  const queryClient = useQueryClient();
  const token = useAppStore((s) => s.token);
  const user = useAppStore((s) => s.user);
  const selectedCity = useAppStore((s) => s.selectedCity);
  const activeConversationId = useAppStore((s) => s.activeConversationId);
  const setActiveConversationId = useAppStore((s) => s.setActiveConversationId);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);
  const setActiveOrderId = useAppStore((s) => s.setActiveOrderId);
  const setActiveMenuRestaurantId = useAppStore(
    (s) => s.setActiveMenuRestaurantId,
  );
  const setCheckoutModalOpen = useAppStore((s) => s.setCheckoutModalOpen);
  const setOrderTrackerOpen = useAppStore((s) => s.setOrderTrackerOpen);
  const geniePromptDraft = useAppStore((s) => s.geniePromptDraft);
  const setGeniePromptDraft = useAppStore((s) => s.setGeniePromptDraft);
  const cart = useAppStore((s) => s.cart);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [cartFeedback, setCartFeedback] = useState<{
    dishId: string;
    message?: string;
    isConflict?: boolean;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const hydratedConversationRef = useRef<string | null>(null);

  useEffect(() => {
    if (geniePromptDraft.trim()) {
      setInput(geniePromptDraft);
      setGeniePromptDraft('');
    }
  }, [geniePromptDraft, setGeniePromptDraft]);

  useEffect(() => {
    if (!token) {
      hydratedConversationRef.current = null;
      return;
    }
    if (
      !activeConversationId ||
      messages.length > 0 ||
      hydratedConversationRef.current === activeConversationId
    ) {
      return;
    }
    hydratedConversationRef.current = activeConversationId;
    let cancelled = false;
    getConversation(activeConversationId)
      .then((conv) => {
        if (!cancelled && conv.messages.length > 0) {
          setMessages(mapStoredConversationToMessages(conv.messages));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setActiveConversationId(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, activeConversationId, messages.length, setActiveConversationId]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, isStreaming]);

  const openMenuModal = (restaurantId: string) => {
    if (onOpenMenu) {
      onOpenMenu(restaurantId);
    } else {
      setActiveMenuRestaurantId(restaurantId);
    }
  };

  const openCheckoutModal = () => {
    if (onOpenCheckout) {
      onOpenCheckout();
    } else {
      setCheckoutModalOpen(true);
    }
  };

  const handleInlineAddDish = async (dishId: string, replaceCart = false) => {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    setCartFeedback(null);
    setAddingDishId(dishId);
    try {
      await mutateCart({
        dish_id: dishId,
        quantity: 1,
        mode: 'add',
        replace_cart: replaceCart,
      });
      await queryClient.invalidateQueries({ queryKey: ['cart'] });
      setCartFeedback({ dishId, message: 'Added to cart' });
      window.setTimeout(() => {
        setCartFeedback((prev) => (prev?.dishId === dishId ? null : prev));
      }, 2000);
    } catch (err) {
      const parsed = extractApiError(err);
      if (parsed.errorCode === 'CART_RESTAURANT_CONFLICT' && !replaceCart) {
        setCartFeedback({
          dishId,
          message: 'Cart has items from another kitchen.',
          isConflict: true,
        });
      } else {
        setCartFeedback({ dishId, message: parsed.message });
      }
    } finally {
      setAddingDishId(null);
    }
  };

  const sendMessage = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || isStreaming) {
      return;
    }

    if (!token) {
      setInput(trimmed);
      setAuthModalOpen(true);
      return;
    }

    setInput('');
    const userMsgId = `user-${Date.now()}`;
    const assistantMsgId = `assistant-${Date.now() + 1}`;

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: 'user', text: trimmed, toolTraces: [] },
      {
        id: assistantMsgId,
        role: 'assistant',
        text: '',
        toolTraces: [],
        isStreaming: true,
      },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);

    const updateAssistant = (updater: (msg: ChatMessage) => ChatMessage) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantMsgId ? updater(m) : m)),
      );
    };

    try {
      await streamGenieChat(
        {
          conversation_id: activeConversationId,
          message: trimmed,
        },
        {
          onToken: ({ delta }) => {
            updateAssistant((m) => ({ ...m, text: m.text + delta }));
          },
          onToolCall: (call) => {
            updateAssistant((m) => ({
              ...m,
              toolTraces: [
                ...m.toolTraces,
                {
                  call_id: call.call_id,
                  tool: call.tool,
                  arguments: call.arguments,
                  status: 'running',
                },
              ],
            }));
          },
          onToolResult: (result) => {
            updateAssistant((m) => ({
              ...m,
              toolTraces: m.toolTraces.map((trace) =>
                trace.call_id === result.call_id
                  ? {
                      ...trace,
                      status: result.ok ? 'ok' : 'error',
                      data: result.data,
                    }
                  : trace,
              ),
            }));

            if (result.ok && result.tool === 'add_to_cart') {
              useAppStore.getState().setPendingPreview(null);
            }

            if (
              result.ok &&
              result.tool === 'place_order' &&
              typeof result.data.order_id === 'string'
            ) {
              setActiveOrderId(result.data.order_id);
              void queryClient.invalidateQueries({ queryKey: ['cart'] });
              void queryClient.invalidateQueries({ queryKey: ['orders'] });
              setOrderTrackerOpen(true);
            }
          },
          onCartSync: (syncedCart) => {
            const currentPreview = useAppStore.getState().pendingPreview;
            if (
              currentPreview &&
              syncedCart.cart_version !== currentPreview.cart_version
            ) {
              useAppStore.getState().setPendingPreview(null);
            }
            queryClient.setQueryData(['cart', token], syncedCart);
            void queryClient.invalidateQueries({ queryKey: ['cart'] });
          },
          onConfirmationRequired: (preview) => {
            updateAssistant((m) => ({ ...m, confirmationPreview: preview }));
            openCheckoutModal();
          },
          onError: (err) => {
            updateAssistant((m) => ({
              ...m,
              error: {
                error_code: err.error_code,
                message: err.message,
              },
              isStreaming: false,
            }));
          },
          onDone: () => {
            updateAssistant((m) => ({ ...m, isStreaming: false }));
          },
        },
        { signal: controller.signal },
      );
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        updateAssistant((m) => ({ ...m, isStreaming: false }));
      } else {
        const parsed = extractApiError(err);
        updateAssistant((m) => ({
          ...m,
          error: m.error ?? {
            error_code: parsed.errorCode,
            message: parsed.message,
          },
          isStreaming: false,
        }));
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleNewChat = () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    setMessages([]);
    setActiveConversationId(null);
    hydratedConversationRef.current = null;
  };

  const toggleToolExpand = (key: string) => {
    setExpandedTools((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderInlineCatalogCards = (traces: ToolTraceItem[]) => {
    const cards: Array<
      | { kind: 'search'; key: string; restaurants: RestaurantSummary[] }
      | { kind: 'menu'; key: string; menu: MenuResponse }
    > = [];

    for (const trace of traces) {
      if (trace.status !== 'ok' || !trace.data) {
        continue;
      }
      if (trace.tool === 'search_restaurants' && isSearchRestaurantsData(trace.data)) {
        if (trace.data.restaurants.length > 0) {
          cards.push({
            kind: 'search',
            key: `search-${trace.call_id}`,
            restaurants: trace.data.restaurants.slice(0, 4),
          });
        }
      } else if (trace.tool === 'get_menu' && isMenuData(trace.data)) {
        cards.push({
          kind: 'menu',
          key: `menu-${trace.call_id}`,
          menu: trace.data,
        });
      }
    }

    if (cards.length === 0) {
      return null;
    }

    return (
      <div className="mt-3 space-y-3">
        {cards.map((block) => {
          if (block.kind === 'search') {
            return (
              <div key={block.key} className="space-y-2.5">
                {block.restaurants.map((rest) => {
                  const visual = getFoodVisual(rest.cuisine, rest.name);
                  return (
                    <div
                      key={rest.id}
                      className="overflow-hidden rounded-2xl border border-[#073B2B]/15 bg-[#F7F5ED] text-[#17251D] shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-3 border-b border-[#073B2B]/10 bg-white px-3.5 py-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <img
                            src={visual.dataUri}
                            alt={rest.name}
                            className="h-10 w-10 shrink-0 rounded-xl object-cover"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <h4 className="truncate text-sm font-bold text-[#17251D]">
                                {rest.name}
                              </h4>
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  rest.is_open
                                    ? 'bg-[#83A95B]/25 text-[#073B2B]'
                                    : 'bg-red-100 text-red-700'
                                }`}
                              >
                                {rest.is_open ? 'Open' : 'Closed'}
                              </span>
                            </div>
                            <div className="font-nav flex items-center gap-2.5 text-[11px] text-[#777D74]">
                              <span>{rest.cuisine}</span>
                              <span className="inline-flex items-center gap-0.5 text-[#17251D]">
                                <Star className="h-3 w-3 fill-[#F6B51B] text-[#F6B51B]" />
                                {String(rest.rating)}
                              </span>
                              <span className="inline-flex items-center gap-0.5">
                                <Clock className="h-3 w-3" />
                                {rest.estimated_eta_minutes}m
                              </span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => openMenuModal(rest.id)}
                          className="font-nav shrink-0 rounded-full border border-[#073B2B]/20 bg-[#F7F5ED] px-3 py-1 text-[11px] font-semibold text-[#073B2B] transition hover:bg-[#073B2B] hover:text-[#F7F5ED]"
                        >
                          View Menu
                        </button>
                      </div>

                      {rest.matching_dishes.length > 0 && (
                        <div className="divide-y divide-[#073B2B]/8 px-3.5 py-1">
                          {rest.matching_dishes.slice(0, 3).map((dish) =>
                            renderDishRow(dish, rest.cuisine, rest.is_open),
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          }

          const { restaurant, dishes } = block.menu;
          const compliantDishes = dishes
            .filter((d) => d.is_compliant !== false && d.is_available)
            .slice(0, 4);

          return (
            <div
              key={block.key}
              className="overflow-hidden rounded-2xl border border-[#073B2B]/15 bg-[#F7F5ED] text-[#17251D] shadow-sm"
            >
              <div className="flex items-center justify-between border-b border-[#073B2B]/10 bg-white px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <Store className="h-4 w-4 text-[#14583D]" />
                  <div>
                    <h4 className="text-sm font-bold text-[#17251D]">
                      {restaurant.name}
                    </h4>
                    <p className="text-[11px] text-[#777D74]">
                      {restaurant.cuisine} · {restaurant.estimated_eta_minutes} min ETA
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openMenuModal(restaurant.id)}
                  className="font-nav rounded-full border border-[#073B2B]/20 px-3 py-1 text-[11px] font-semibold text-[#073B2B] hover:bg-[#073B2B] hover:text-white"
                >
                  Full Menu
                </button>
              </div>
              <div className="divide-y divide-[#073B2B]/8 px-3.5 py-1">
                {compliantDishes.map((dish) =>
                  renderDishRow(dish, restaurant.cuisine, restaurant.is_open),
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const renderDishRow = (
    dish: DishSummary | DishDetail,
    cuisine: string,
    restaurantOpen: boolean,
  ) => {
    const visual = getDishVisual(dish.name, cuisine);
    const feedback = cartFeedback?.dishId === dish.id ? cartFeedback : null;
    const isBusy = addingDishId === dish.id;
    const disabled = !dish.is_available || !restaurantOpen || isBusy;

    return (
      <div key={dish.id} className="py-2.5">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src={visual.dataUri}
              alt={dish.name}
              className="h-10 w-10 shrink-0 rounded-lg object-cover"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-xs font-semibold text-[#17251D]">
                  {dish.name}
                </span>
                <span className="font-price text-xs font-bold text-[#073B2B]">
                  {formatINR(dish.price)}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1">
                <VegBadge
                  vegType={dish.veg_type}
                  jainFriendly={dish.jain_friendly}
                  compact
                />
                <SpiceBadge level={dish.spice_level} />
                <AllergenTags allergens={dish.allergens} />
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={() => void handleInlineAddDish(dish.id)}
            className="font-nav inline-flex shrink-0 items-center gap-1 rounded-full bg-[#073B2B] px-3 py-1.5 text-[11px] font-semibold text-[#F7F5ED] transition hover:bg-[#14583D] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus className="h-3 w-3" />
            {isBusy ? 'Adding...' : 'Add to Cart'}
          </button>
        </div>

        {feedback && (
          <div className="mt-1.5 flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-[11px]">
            <span
              className={
                feedback.isConflict
                  ? 'font-medium text-amber-800'
                  : 'font-medium text-[#14583D]'
              }
            >
              {feedback.message}
            </span>
            {feedback.isConflict && (
              <button
                type="button"
                onClick={() => void handleInlineAddDish(dish.id, true)}
                className="font-nav rounded-full bg-[#F6B51B] px-2.5 py-0.5 font-bold text-[#04291F]"
              >
                Replace Cart &amp; Add
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      id="ai-assistant"
      className={`relative overflow-x-clip bg-[#041B14] pt-32 pb-24 text-[#F5F1E8] sm:pt-36 sm:pb-28 ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/4 h-[30rem] w-[30rem] rounded-full bg-[#0F4432]/40 blur-3xl"
      />
      <div className="relative mx-auto grid max-w-7xl gap-12 px-5 sm:px-8 lg:grid-cols-[1fr_1.22fr] lg:items-start">
        {/* Left Editorial + Active Safety Profile */}
        <div className="space-y-8">
          <div>
            <span className="tg-eyebrow-dark">Twiggy Genie · AI &amp; MCP Assistant</span>
            <h2 className="font-display mt-5 text-[clamp(2.4rem,4.6vw,4rem)] leading-[1.02] font-medium tracking-[-0.03em] text-[#F5F1E8]">
              Tell Twiggy what you&apos;re{' '}
              <em className="font-normal text-[#E2A93B] italic">craving.</em>
            </h2>
            <p className="mt-4 max-w-md text-sm leading-[1.7] text-[#F5F1E8]/70 sm:text-base">
              Natural-language ordering backed by real MCP tool calls and
              server-side dietary, allergen, and budget rules.
            </p>
          </div>

          {/* Active Safety Constraints Summary (Double-Bezel dark shell) */}
          <div className="tg-bezel-dark">
            <div className="tg-bezel-core-dark p-6">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="h-4.5 w-4.5 text-[#7C9A63]" strokeWidth={1.4} />
                  <span className="font-nav text-[11px] font-bold tracking-[0.16em] text-[#F5F1E8] uppercase">
                    Active Safety Guardrails
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="font-nav cursor-pointer rounded-full border border-[#F5F1E8]/18 bg-[#F5F1E8]/6 px-3.5 py-1 text-[11px] font-semibold text-[#E2A93B] transition hover:border-[#E2A93B]/50 hover:bg-[#F5F1E8]/12"
                >
                  {token ? 'Edit Profile' : 'Sign In / Demo'}
                </button>
              </div>

              <dl className="mt-5 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-2xl border border-[#F5F1E8]/8 bg-[#041B14]/65 px-4 py-3">
                  <dt className="text-[#F5F1E8]/55">City</dt>
                  <dd className="mt-1 font-semibold text-[#F5F1E8]">
                    {user?.city ?? selectedCity}
                  </dd>
                </div>
                <div className="rounded-2xl border border-[#F5F1E8]/8 bg-[#041B14]/65 px-4 py-3">
                  <dt className="text-[#F5F1E8]/55">Diet Rule</dt>
                  <dd className="mt-1 font-semibold text-[#9EBE82] uppercase">
                    {user ? user.diet : 'Sign in required'}
                  </dd>
                </div>
                <div className="rounded-2xl border border-[#F5F1E8]/8 bg-[#041B14]/65 px-4 py-3">
                  <dt className="text-[#F5F1E8]/55">Excluded Allergens</dt>
                  <dd className="mt-1 font-semibold text-[#F5F1E8] capitalize">
                    {user
                      ? user.allergens.length > 0
                        ? user.allergens.map((a) => a.replace(/_/g, ' ')).join(', ')
                        : 'None declared'
                      : 'Not set'}
                  </dd>
                </div>
                <div className="rounded-2xl border border-[#F5F1E8]/8 bg-[#041B14]/65 px-4 py-3">
                  <dt className="text-[#F5F1E8]/55">Default Budget</dt>
                  <dd className="font-price mt-1 font-semibold text-[#E2A93B]">
                    {user?.default_budget ? formatINR(user.default_budget) : 'No cap'}
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          {/* 4 Suggested Prompt Pills */}
          <div>
            <p className="font-nav mb-3 text-[10px] font-bold tracking-[0.2em] text-[#F5F1E8]/55 uppercase">
              Try asking Twiggy Genie
            </p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={isStreaming}
                  onClick={() => void sendMessage(prompt)}
                  className="cursor-pointer rounded-full border border-[#F5F1E8]/15 bg-[#072B20]/90 px-4 py-2 text-left text-xs font-medium text-[#F5F1E8]/88 transition-all duration-300 hover:border-[#E2A93B]/60 hover:bg-[#0F4432] hover:text-[#F5F1E8] disabled:opacity-50"
                >
                  &ldquo;{prompt}&rdquo;
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Interactive Genie SSE Panel */}
        <div className="flex h-[620px] flex-col overflow-hidden rounded-3xl border border-white/12 bg-[#04291F] shadow-2xl">
          {/* Panel Header */}
          <div className="flex items-center justify-between border-b border-white/10 bg-[#04291F] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#F6B51B] text-[#04291F]">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <h3 className="font-nav text-sm font-bold text-[#F7F5ED]">
                  Twiggy Genie · AI &amp; MCP Assistant
                </h3>
                <p className="text-[11px] text-[#F7F5ED]/65">
                  {activeConversationId
                    ? `Session ${activeConversationId.slice(0, 8)}`
                    : 'Live MCP Tool Calling · SSE Stream'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {cart && cart.items.length > 0 && (
                <span className="font-price rounded-full bg-[#14583D] px-3 py-1 text-xs font-semibold text-[#F6B51B]">
                  Cart: {formatINR(cart.total_amount)}
                </span>
              )}
              <button
                type="button"
                onClick={handleNewChat}
                className="font-nav inline-flex items-center gap-1 rounded-full border border-white/15 px-3 py-1 text-xs font-medium text-[#F7F5ED]/85 transition hover:bg-white/10"
              >
                <RotateCcw className="h-3 w-3" />
                New Chat
              </button>
            </div>
          </div>

          {/* Unauthenticated Callout */}
          {!token && (
            <div className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F6B51B]/40 bg-[#F6B51B]/12 px-4 py-3 text-xs text-[#F7F5ED]">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 text-[#F6B51B]" />
                <span>
                  Sign in or launch a 1-click Quick Demo Profile to chat with Twiggy Genie.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="font-nav rounded-full bg-[#F6B51B] px-3.5 py-1.5 font-bold text-[#04291F]"
              >
                Open Auth
              </button>
            </div>
          )}

          {/* Message Stream */}
          <div
            ref={scrollContainerRef}
            className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
          >
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-[#F7F5ED]/70">
                <Bot className="h-10 w-10 text-[#F6B51B]" />
                <p className="font-display mt-3 text-xl font-semibold text-[#F7F5ED]">
                  Ready to take your craving
                </p>
                <p className="mt-1.5 max-w-sm text-xs leading-relaxed">
                  Twiggy Genie streams live answers and executes real MCP tools against your
                  safety profile—never fabricated results or unconfirmed orders.
                </p>
              </div>
            ) : (
              messages.map((msg, msgIndex) => {
                const inlineCatalogCards =
                  msg.role === 'assistant'
                    ? renderInlineCatalogCards(msg.toolTraces)
                    : null;
                const hasCatalogCards = Boolean(inlineCatalogCards);
                // Never collapse an assistant message when an order confirmation preview is attached.
                const compactForCards = hasCatalogCards && !msg.confirmationPreview;
                const prevUserText =
                  msg.role === 'assistant' &&
                  msgIndex > 0 &&
                  messages[msgIndex - 1]?.role === 'user'
                    ? messages[msgIndex - 1].text
                    : '';
                const preferText = EXPLICIT_TEXT_QUERY_RE.test(prevUserText);

                return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm ${
                      msg.role === 'user'
                        ? 'bg-[#14583D] text-[#F7F5ED]'
                        : 'border border-white/10 bg-white/8 text-[#F7F5ED]'
                    }`}
                  >
                    <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#F7F5ED]/65">
                      {msg.role === 'user' ? (
                        <>
                          <User className="h-3 w-3" />
                          <span>You</span>
                        </>
                      ) : (
                        <>
                          <Bot className="h-3 w-3 text-[#F6B51B]" />
                          <span>Twiggy Genie</span>
                        </>
                      )}
                    </div>

                    {/* Expandable MCP Tool Chips */}
                    {msg.toolTraces.length > 0 && (
                      <div className="mb-2.5 flex flex-col gap-1.5">
                        {msg.toolTraces.map((trace) => {
                          const key = `${msg.id}-${trace.call_id}`;
                          const expanded = Boolean(expandedTools[key]);
                          return (
                            <div
                              key={key}
                              className="rounded-xl border border-white/12 bg-[#04291F]/90 text-xs"
                            >
                              <button
                                type="button"
                                onClick={() => toggleToolExpand(key)}
                                className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left"
                              >
                                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#F7F5ED]">
                                  <Wrench className="h-3 w-3 text-[#F6B51B]" />
                                  {trace.tool}
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                  {trace.status === 'running' ? (
                                    <span className="rounded-full bg-[#F6B51B]/20 px-2 py-0.5 text-[10px] font-semibold text-[#F6B51B]">
                                      Running
                                    </span>
                                  ) : trace.status === 'ok' ? (
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-[#83A95B]/20 px-2 py-0.5 text-[10px] font-semibold text-[#83A95B]">
                                      <CheckCircle2 className="h-3 w-3" />
                                      Pass
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-semibold text-red-300">
                                      <XCircle className="h-3 w-3" />
                                      Failed
                                    </span>
                                  )}
                                  {expanded ? (
                                    <ChevronDown className="h-3.5 w-3.5 text-[#F7F5ED]/60" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5 text-[#F7F5ED]/60" />
                                  )}
                                </span>
                              </button>

                              {expanded && (
                                <div className="space-y-2 border-t border-white/10 p-2.5 font-mono text-[11px] text-[#F7F5ED]/85">
                                  <div>
                                    <div className="text-[10px] uppercase text-[#F7F5ED]/50">
                                      Arguments
                                    </div>
                                    <pre className="mt-0.5 max-h-36 overflow-auto whitespace-pre-wrap break-all rounded bg-black/30 p-2">
                                      {JSON.stringify(trace.arguments, null, 2)}
                                    </pre>
                                  </div>
                                  {trace.data && (
                                    <div>
                                      <div className="text-[10px] uppercase text-[#F7F5ED]/50">
                                        Result
                                      </div>
                                      <pre className="mt-0.5 max-h-44 overflow-auto whitespace-pre-wrap break-all rounded bg-black/30 p-2">
                                        {JSON.stringify(trace.data, null, 2)}
                                      </pre>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Assistant / User Text */}
                    {msg.text && (
                      msg.role === 'assistant' ? (
                        <FormattedGenieText
                          text={msg.text}
                          hasCatalogCards={compactForCards}
                          preferText={preferText}
                        />
                      ) : (
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                      )
                    )}

                    {msg.isStreaming && !msg.text && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-[#F7F5ED]/70">
                        <span className="h-2 w-2 animate-pulse rounded-full bg-[#F6B51B]" />
                        Thinking with MCP tools...
                      </span>
                    )}

                    {/* Inline Restaurant & Dish Cards from tool_result */}
                    {inlineCatalogCards}

                    {/* Inline Confirmation Required Summary */}
                    {msg.confirmationPreview && (
                      <div className="mt-3 rounded-2xl border border-[#F6B51B]/60 bg-[#F6B51B]/12 p-3.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-nav inline-flex items-center gap-1.5 font-bold text-[#F6B51B]">
                            {msg.confirmationPreview.requires_high_value_confirmation ? (
                              <AlertTriangle className="h-4 w-4" />
                            ) : (
                              <ShieldCheck className="h-4 w-4" />
                            )}
                            Confirmation Required
                          </span>
                          <span className="font-price font-bold text-white">
                            {formatINR(msg.confirmationPreview.total_amount)}
                          </span>
                        </div>
                        <p className="mt-1 text-[#F7F5ED]/80">
                          ID:{' '}
                          <code className="font-mono">
                            {msg.confirmationPreview.confirmation_id}
                          </code>{' '}
                          · ETA {msg.confirmationPreview.estimated_eta_minutes} min
                        </p>
                        <button
                          type="button"
                          onClick={openCheckoutModal}
                          className="font-nav mt-2.5 rounded-full bg-[#F6B51B] px-4 py-1.5 font-bold text-[#04291F]"
                        >
                          Review &amp; Confirm Order
                        </button>
                      </div>
                    )}

                    {/* SSE Error */}
                    {msg.error && (
                      <div
                        role="alert"
                        className="mt-2 rounded-xl border border-red-400/40 bg-red-950/60 px-3 py-2 text-xs text-red-200"
                      >
                        <span className="font-mono font-semibold">
                          {msg.error.error_code}:
                        </span>{' '}
                        {msg.error.message}
                      </div>
                    )}
                  </div>
                </div>
                );
              })
            )}
          </div>

          {/* Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="border-t border-white/10 bg-[#04291F] p-3.5"
          >
            <div className="flex items-center gap-2 rounded-full border border-white/15 bg-white/8 px-4 py-1.5 focus-within:border-[#F6B51B]">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  token
                    ? 'Ask Twiggy Genie to find dishes, manage cart, or preview your order...'
                    : 'Sign in first to chat with Twiggy Genie...'
                }
                aria-label="Message Twiggy Genie"
                className="flex-1 bg-transparent py-2 text-sm text-[#F7F5ED] placeholder:text-[#F7F5ED]/45 focus:outline-none"
              />
              {isStreaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  aria-label="Stop streaming"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-red-500/80 text-white transition hover:bg-red-500"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  aria-label="Send message"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#F6B51B] text-[#04291F] transition hover:bg-[#eab015] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}

export default AiOrderingSection;

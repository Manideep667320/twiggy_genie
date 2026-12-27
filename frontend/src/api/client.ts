import { getStoredToken, useAppStore } from '../store/appStore';
import type {
  ApiErrorResponse,
  AuthTokenResponse,
  CancelOrderRequest,
  CancelOrderResponse,
  CartMutateRequest,
  CartView,
  ConversationStateResponse,
  DecimalValue,
  ErrorCode,
  EvalTokenRequest,
  EvalTokenResponse,
  GenieCartSyncPayload,
  GenieChatRequest,
  GenieConfirmationRequiredPayload,
  GenieDonePayload,
  GenieErrorPayload,
  GenieSessionPayload,
  GenieSSEEvent,
  GenieTokenPayload,
  GenieToolCallPayload,
  GenieToolResultPayload,
  HealthResponse,
  LoginRequest,
  MenuResponse,
  OrderDetailResponse,
  PlaceOrderRequest,
  PlaceOrderResponse,
  PreviewOrderRequest,
  PreviewOrderResponse,
  ProfileUpdateRequest,
  RegisterRequest,
  RestaurantSearchParams,
  RestaurantSearchResponse,
  UserProfileResponse,
} from '../types/api';

const rawBaseUrl = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
  'http://localhost:8000'
)
  .trim()
  .replace(/^["']|["']$/g, '')
  .replace(/\/+$/, '');
export const API_BASE_URL = rawBaseUrl;

export class ApiClientError extends Error {
  readonly status: number;
  readonly errorCode: ErrorCode | string;
  readonly details: Record<string, unknown>;

  constructor(
    status: number,
    errorCode: ErrorCode | string,
    message: string,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.errorCode = errorCode;
    this.details = details;
  }
}

export function parseDecimal(value: DecimalValue | null | undefined): number {
  if (value === null || value === undefined) {
    return 0;
  }
  const parsed = typeof value === 'number' ? value : Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatINR(value: DecimalValue | null | undefined): string {
  const numeric = parseDecimal(value);
  return `₹${numeric.toLocaleString('en-IN', {
    minimumFractionDigits: numeric % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function resolveToken(): string | null {
  return useAppStore.getState().token ?? getStoredToken();
}

function buildUrl(path: string, query?: Record<string, unknown>): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`${API_BASE_URL}${normalizedPath}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.toString();
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  let payload: Partial<ApiErrorResponse> | null = null;
  try {
    payload = (await response.json()) as Partial<ApiErrorResponse>;
  } catch {
    payload = null;
  }

  const errorCode =
    payload?.error_code ||
    (response.status === 401 ? 'UNAUTHORIZED' : 'INTERNAL_ERROR');
  const message =
    payload?.message ||
    response.statusText ||
    `Request failed with status ${response.status}`;
  const details = payload?.details ?? {};

  return new ApiClientError(response.status, errorCode, message, details);
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, unknown>;
  auth?: boolean;
  signal?: AbortSignal;
}

async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, query, auth = true, signal } = options;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (auth) {
    const token = resolveToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  const response = await fetch(buildUrl(path, query), {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  if (response.status === 401) {
    useAppStore.getState().handleUnauthorized();
    throw await parseErrorResponse(response);
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as T;
}

/* -------------------------------------------------------------------------- */
/* Public & Auth Endpoints                                                    */
/* -------------------------------------------------------------------------- */

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/health', { auth: false, signal });
}

export async function createEvalToken(
  payload: EvalTokenRequest,
  signal?: AbortSignal,
): Promise<EvalTokenResponse> {
  const res = await apiRequest<EvalTokenResponse>('/api/eval/token', {
    method: 'POST',
    body: payload,
    auth: false,
    signal,
  });
  useAppStore.getState().setToken(res.token);
  return res;
}

export async function registerUser(
  payload: RegisterRequest,
  signal?: AbortSignal,
): Promise<AuthTokenResponse> {
  const res = await apiRequest<AuthTokenResponse>('/api/auth/register', {
    method: 'POST',
    body: payload,
    auth: false,
    signal,
  });
  useAppStore.getState().setAuth(res.token, res.user);
  return res;
}

export async function loginUser(
  payload: LoginRequest,
  signal?: AbortSignal,
): Promise<AuthTokenResponse> {
  const res = await apiRequest<AuthTokenResponse>('/api/auth/login', {
    method: 'POST',
    body: payload,
    auth: false,
    signal,
  });
  useAppStore.getState().setAuth(res.token, res.user);
  return res;
}

export async function getMe(signal?: AbortSignal): Promise<UserProfileResponse> {
  const user = await apiRequest<UserProfileResponse>('/api/auth/me', { signal });
  useAppStore.getState().setUser(user);
  return user;
}

export async function updateProfile(
  payload: ProfileUpdateRequest,
  signal?: AbortSignal,
): Promise<UserProfileResponse> {
  const user = await apiRequest<UserProfileResponse>('/api/auth/profile', {
    method: 'PATCH',
    body: payload,
    signal,
  });
  useAppStore.getState().setUser(user);
  // Updating safety profile invalidates unconsumed confirmations on the backend.
  useAppStore.getState().setPendingPreview(null);
  return user;
}

/* -------------------------------------------------------------------------- */
/* Catalog Endpoints                                                          */
/* -------------------------------------------------------------------------- */

export function searchRestaurants(
  params?: RestaurantSearchParams,
  signal?: AbortSignal,
): Promise<RestaurantSearchResponse> {
  return apiRequest<RestaurantSearchResponse>('/api/restaurants', {
    query: params ? { ...params } : undefined,
    signal,
  });
}

export function getRestaurantMenu(
  restaurantId: string,
  onlyCompliant = true,
  signal?: AbortSignal,
): Promise<MenuResponse> {
  return apiRequest<MenuResponse>(
    `/api/restaurants/${encodeURIComponent(restaurantId)}/menu`,
    {
      query: { only_compliant: onlyCompliant },
      signal,
    },
  );
}

/* -------------------------------------------------------------------------- */
/* Cart Endpoints                                                             */
/* -------------------------------------------------------------------------- */

export async function getCart(signal?: AbortSignal): Promise<CartView> {
  const cart = await apiRequest<CartView>('/api/cart', { signal });
  useAppStore.getState().setCart(cart);
  return cart;
}

export async function mutateCart(
  payload: CartMutateRequest,
  signal?: AbortSignal,
): Promise<CartView> {
  const cart = await apiRequest<CartView>('/api/cart/items', {
    method: 'POST',
    body: payload,
    signal,
  });
  useAppStore.getState().setCart(cart);
  useAppStore.getState().setPendingPreview(null);
  return cart;
}

export async function clearCart(signal?: AbortSignal): Promise<CartView> {
  const cart = await apiRequest<CartView>('/api/cart', {
    method: 'DELETE',
    signal,
  });
  useAppStore.getState().setCart(cart);
  useAppStore.getState().setPendingPreview(null);
  return cart;
}

/* -------------------------------------------------------------------------- */
/* Order Endpoints                                                            */
/* -------------------------------------------------------------------------- */

export async function previewOrder(
  payload?: PreviewOrderRequest,
  signal?: AbortSignal,
): Promise<PreviewOrderResponse> {
  const preview = await apiRequest<PreviewOrderResponse>('/api/orders/preview', {
    method: 'POST',
    body: payload ?? {},
    signal,
  });
  useAppStore.getState().setPendingPreview(preview);
  return preview;
}

export async function placeOrder(
  payload: PlaceOrderRequest,
  signal?: AbortSignal,
): Promise<PlaceOrderResponse> {
  const order = await apiRequest<PlaceOrderResponse>('/api/orders', {
    method: 'POST',
    body: payload,
    signal,
  });
  useAppStore.getState().setPendingPreview(null);
  useAppStore.getState().setActiveOrderId(order.order_id);
  return order;
}

export function listOrders(signal?: AbortSignal): Promise<OrderDetailResponse[]> {
  return apiRequest<OrderDetailResponse[]>('/api/orders', { signal });
}

export function getOrder(
  orderId: string,
  signal?: AbortSignal,
): Promise<OrderDetailResponse> {
  return apiRequest<OrderDetailResponse>(
    `/api/orders/${encodeURIComponent(orderId)}`,
    { signal },
  );
}

export function cancelOrder(
  orderId: string,
  payload?: CancelOrderRequest,
  signal?: AbortSignal,
): Promise<CancelOrderResponse> {
  return apiRequest<CancelOrderResponse>(
    `/api/orders/${encodeURIComponent(orderId)}/cancel`,
    {
      method: 'POST',
      body: payload ?? {},
      signal,
    },
  );
}

/* -------------------------------------------------------------------------- */
/* Genie Conversational SSE Client                                            */
/* -------------------------------------------------------------------------- */

export function getConversation(
  conversationId: string,
  signal?: AbortSignal,
): Promise<ConversationStateResponse> {
  return apiRequest<ConversationStateResponse>(
    `/api/genie/conversations/${encodeURIComponent(conversationId)}`,
    { signal },
  );
}

export interface GenieStreamHandlers {
  onEvent?: (event: GenieSSEEvent) => void;
  onSession?: (payload: GenieSessionPayload) => void;
  onToken?: (payload: GenieTokenPayload) => void;
  onToolCall?: (payload: GenieToolCallPayload) => void;
  onToolResult?: (payload: GenieToolResultPayload) => void;
  onCartSync?: (payload: CartView) => void;
  onConfirmationRequired?: (payload: PreviewOrderResponse) => void;
  onDone?: (payload: GenieDonePayload) => void;
  onError?: (payload: GenieErrorPayload) => void;
}

function dispatchSSEBlock(rawBlock: string, handlers: GenieStreamHandlers): void {
  const normalized = rawBlock.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return;
  }

  let eventName = 'message';
  const dataLines: string[] = [];

  for (const line of normalized.split('\n')) {
    if (line.startsWith(':')) {
      continue;
    }
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length === 0) {
    return;
  }

  const rawJson = dataLines.join('\n');
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return;
  }

  const store = useAppStore.getState();

  switch (eventName) {
    case 'session': {
      const data = parsed as GenieSessionPayload;
      store.setActiveConversationId(data.conversation_id);
      handlers.onSession?.(data);
      handlers.onEvent?.({ event: 'session', data });
      break;
    }
    case 'token': {
      const data = parsed as GenieTokenPayload;
      handlers.onToken?.(data);
      handlers.onEvent?.({ event: 'token', data });
      break;
    }
    case 'tool_call': {
      const data = parsed as GenieToolCallPayload;
      handlers.onToolCall?.(data);
      handlers.onEvent?.({ event: 'tool_call', data });
      break;
    }
    case 'tool_result': {
      const data = parsed as GenieToolResultPayload;
      handlers.onToolResult?.(data);
      handlers.onEvent?.({ event: 'tool_result', data });
      break;
    }
    case 'cart_sync': {
      const data = parsed as CartView;
      store.setCart(data);
      if (
        store.pendingPreview &&
        (data.cart_version !== store.pendingPreview.cart_version ||
          data.cart_id === null)
      ) {
        store.setPendingPreview(null);
      }
      handlers.onCartSync?.(data);
      handlers.onEvent?.({ event: 'cart_sync', data });
      break;
    }
    case 'confirmation_required': {
      const data = parsed as PreviewOrderResponse;
      store.setPendingPreview(data);
      handlers.onConfirmationRequired?.(data);
      handlers.onEvent?.({ event: 'confirmation_required', data });
      break;
    }
    case 'done': {
      const data = parsed as GenieDonePayload;
      handlers.onDone?.(data);
      handlers.onEvent?.({ event: 'done', data });
      break;
    }
    case 'error': {
      const data = parsed as GenieErrorPayload;
      if (data.error_code === 'UNAUTHORIZED') {
        store.handleUnauthorized();
      }
      handlers.onError?.(data);
      handlers.onEvent?.({ event: 'error', data });
      break;
    }
    default:
      break;
  }
}

export async function streamGenieChat(
  payload: GenieChatRequest,
  handlers: GenieStreamHandlers,
  options: { signal?: AbortSignal } = {},
): Promise<void> {
  const token = resolveToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(buildUrl('/api/genie/chat'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: options.signal,
  });

  if (response.status === 401) {
    useAppStore.getState().handleUnauthorized();
    const err = await parseErrorResponse(response);
    handlers.onError?.({
      error_code: err.errorCode,
      message: err.message,
      details: err.details,
    });
    throw err;
  }

  if (!response.ok) {
    const err = await parseErrorResponse(response);
    handlers.onError?.({
      error_code: err.errorCode,
      message: err.message,
      details: err.details,
    });
    throw err;
  }

  if (!response.body) {
    throw new ApiClientError(500, 'INTERNAL_ERROR', 'Empty SSE response stream.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        dispatchSSEBlock(block, handlers);
        boundary = buffer.indexOf('\n\n');
      }
    }

    buffer += decoder.decode().replace(/\r\n/g, '\n');
    if (buffer.trim()) {
      dispatchSSEBlock(buffer, handlers);
    }
  } finally {
    reader.releaseLock();
  }
}

export type { GenieCartSyncPayload, GenieConfirmationRequiredPayload };

/* -------------------------------------------------------------------------- */
/* OAuth 2.1 Consent & Connected MCP Agents                                   */
/* -------------------------------------------------------------------------- */

export interface OAuthConsentRequestView {
  request_id: string;
  client_id: string;
  client_name: string;
  redirect_host: string;
  scopes: string[];
  resource: string | null;
  expires_at: string;
}

export interface OAuthDecisionResponse {
  redirect_to: string;
}

export interface OAuthConnectionSummary {
  client_id: string;
  client_name: string;
  scopes: string[];
  connected_at: string;
  active_tokens: number;
}

export interface OAuthRevokeResponse {
  client_id: string;
  revoked_tokens: number;
}

export function getOAuthConsentRequest(
  requestId: string,
  signal?: AbortSignal,
): Promise<OAuthConsentRequestView> {
  return apiRequest<OAuthConsentRequestView>(
    `/api/oauth/requests/${encodeURIComponent(requestId)}`,
    { auth: false, signal },
  );
}

export function submitOAuthDecision(
  requestId: string,
  decision: 'approve' | 'deny',
  signal?: AbortSignal,
): Promise<OAuthDecisionResponse> {
  return apiRequest<OAuthDecisionResponse>(
    `/api/oauth/requests/${encodeURIComponent(requestId)}/decision`,
    {
      method: 'POST',
      body: { decision },
      auth: true,
      signal,
    },
  );
}

export function listOAuthConnections(
  signal?: AbortSignal,
): Promise<OAuthConnectionSummary[]> {
  return apiRequest<OAuthConnectionSummary[]>('/api/oauth/connections', {
    auth: true,
    signal,
  });
}

export function revokeOAuthConnection(
  clientId: string,
  signal?: AbortSignal,
): Promise<OAuthRevokeResponse> {
  return apiRequest<OAuthRevokeResponse>(
    `/api/oauth/connections/${encodeURIComponent(clientId)}`,
    {
      method: 'DELETE',
      auth: true,
      signal,
    },
  );
}

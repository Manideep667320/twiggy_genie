/**
 * Canonical TypeScript API contracts for Twiggy Genie.
 * Mirrors backend/app/schemas/*.py, backend/app/models/enums.py, and SSE events.
 */

export type DecimalValue = string | number;

export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export type VegType = 'veg' | 'egg' | 'nonveg';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export type SupportedCity =
  | 'Bengaluru'
  | 'Mumbai'
  | 'Delhi'
  | 'Hyderabad'
  | 'Chennai'
  | 'Pune';

export const SUPPORTED_CITIES: readonly SupportedCity[] = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
] as const;

export type CartMutationMode = 'add' | 'set' | 'remove';

export type ErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'RESOURCE_NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'SAFETY_DIET_VIOLATION'
  | 'SAFETY_ALLERGEN_CONFLICT'
  | 'SAFETY_UNKNOWN_ALLERGEN'
  | 'SAFETY_BUDGET_EXCEEDED'
  | 'HIGH_VALUE_CONFIRMATION_REQUIRED'
  | 'RESTAURANT_CLOSED'
  | 'DISH_UNAVAILABLE'
  | 'CART_EMPTY'
  | 'CART_RESTAURANT_CONFLICT'
  | 'CONFIRMATION_EXPIRED'
  | 'CONFIRMATION_ALREADY_USED'
  | 'CART_MODIFIED_AFTER_PREVIEW'
  | 'INVALID_ORDER_STATE_FOR_CANCEL'
  | 'INTERNAL_ERROR';

export interface ApiErrorResponse {
  error_code: ErrorCode | string;
  message: string;
  details: Record<string, unknown>;
}

export interface HealthResponse {
  status: string;
  database: string;
  simulator: string;
}

/* -------------------------------------------------------------------------- */
/* Auth & Profile                                                             */
/* -------------------------------------------------------------------------- */

export interface EvalTokenRequest {
  diet: DietType;
  allergens?: string[];
  city: string;
  budget?: number | string | null;
}

export interface EvalTokenResponse {
  token: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  city: string;
  address: string;
  diet?: DietType;
  allergens?: string[];
  default_budget?: number | string | null;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface ProfileUpdateRequest {
  city?: string | null;
  address?: string | null;
  diet?: DietType | null;
  allergens?: string[] | null;
  default_budget?: number | string | null;
}

export interface UserProfileResponse {
  id: string;
  email: string;
  is_eval_user: boolean;
  city: string;
  address: string;
  diet: DietType;
  allergens: string[];
  default_budget: DecimalValue | null;
}

export interface AuthTokenResponse {
  token: string;
  user: UserProfileResponse;
}

/* -------------------------------------------------------------------------- */
/* Catalog (Restaurants & Menus)                                              */
/* -------------------------------------------------------------------------- */

export interface DishSummary {
  id: string;
  name: string;
  price: DecimalValue;
  veg_type: VegType;
  jain_friendly: boolean;
  allergens: string[] | null;
  spice_level: number;
  prep_minutes: number;
  rating: DecimalValue;
  is_available: boolean;
}

export interface DishDetail extends DishSummary {
  allergen_metadata_known: boolean;
  is_compliant: boolean;
  rejection_reason: string | null;
}

export interface RestaurantDetail {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: DecimalValue;
  price_band: number;
  open_hours: string;
  is_open: boolean;
  estimated_eta_minutes: number;
  description_untrusted: string | null;
}

export interface RestaurantSummary extends RestaurantDetail {
  matching_dishes: DishSummary[];
}

export interface RestaurantSearchParams {
  city?: string;
  cuisine?: string;
  query?: string;
  max_price?: number | string;
  min_rating?: number | string;
  max_eta?: number;
  min_spice_level?: number;
  max_spice_level?: number;
  include_closed?: boolean;
  limit?: number;
}

export interface RestaurantSearchResponse {
  restaurants: RestaurantSummary[];
  effective_filters_applied: Record<string, unknown>;
}

export interface MenuResponse {
  restaurant: RestaurantDetail;
  dishes: DishDetail[];
}

/* -------------------------------------------------------------------------- */
/* Cart & Orders                                                              */
/* -------------------------------------------------------------------------- */

export interface CartMutateRequest {
  dish_id: string;
  quantity?: number;
  mode?: CartMutationMode;
  replace_cart?: boolean;
}

export interface CartItemView {
  dish_id: string;
  dish_name: string;
  quantity: number;
  unit_price: DecimalValue;
  line_total: DecimalValue;
  veg_type: VegType;
  jain_friendly: boolean;
  allergens: string[] | null;
  spice_level: number;
}

export interface CartView {
  cart_id: string | null;
  cart_version: number;
  restaurant_id: string | null;
  restaurant_name: string | null;
  is_restaurant_open: boolean | null;
  items: CartItemView[];
  subtotal: DecimalValue;
  delivery_fee: DecimalValue;
  tax_amount: DecimalValue;
  total_amount: DecimalValue;
  estimated_eta_minutes: number | null;
  effective_budget: DecimalValue | null;
  within_budget: boolean;
}

export interface PreviewOrderRequest {
  request_budget?: number | string | null;
}

export interface PreviewOrderResponse {
  confirmation_id: string;
  cart_version: number;
  expires_at: string;
  requires_high_value_confirmation: boolean;
  delivery_address: string;
  estimated_eta_minutes: number;
  subtotal: DecimalValue;
  delivery_fee: DecimalValue;
  tax_amount: DecimalValue;
  total_amount: DecimalValue;
  items: CartItemView[];
  allergen_disclaimer: string;
}

export interface PlaceOrderRequest {
  confirmation_id: string;
  high_value_confirmed: boolean;
}

export interface PlaceOrderResponse {
  order_id: string;
  status: 'PLACED';
  total_amount: DecimalValue;
  estimated_eta_minutes: number;
  delivery_address: string;
  placed_at: string;
}

export interface OrderItemView {
  dish_id: string;
  dish_name: string;
  quantity: number;
  unit_price: DecimalValue;
  line_total: DecimalValue;
}

export interface OrderEventView {
  previous_state: string | null;
  new_state: string;
  reason: string | null;
  created_at: string;
}

export interface OrderDetailResponse {
  order_id: string;
  status: OrderStatus;
  restaurant_id: string;
  restaurant_name: string;
  subtotal: DecimalValue;
  delivery_fee: DecimalValue;
  tax_amount: DecimalValue;
  total_amount: DecimalValue;
  estimated_eta_minutes: number;
  delivery_address: string;
  can_cancel: boolean;
  placed_at: string;
  items: OrderItemView[];
  events: OrderEventView[];
}

export interface CancelOrderRequest {
  reason?: string | null;
}

export interface CancelOrderResponse {
  order_id: string;
  previous_status: OrderStatus;
  status: 'CANCELLED';
  cancelled_at: string;
}

/* -------------------------------------------------------------------------- */
/* Genie Conversational Agent & SSE Events                                    */
/* -------------------------------------------------------------------------- */

export interface GenieChatRequest {
  conversation_id?: string | null;
  message: string;
}

export interface ConversationStateResponse {
  conversation_id: string;
  active_cart_id: string | null;
  pending_confirmation_id: string | null;
  last_previewed_cart_version: number | null;
  extracted_constraints: Record<string, unknown>;
  messages: Array<Record<string, unknown>>;
  updated_at: string;
}

export interface GenieSessionPayload {
  conversation_id: string;
}

export interface GenieTokenPayload {
  delta: string;
}

export interface GenieToolCallPayload {
  call_id: string;
  tool: string;
  arguments: Record<string, unknown>;
}

export interface GenieToolResultPayload {
  call_id: string;
  tool: string;
  ok: boolean;
  data: Record<string, unknown>;
}

export interface GenieDonePayload {
  conversation_id: string;
  finish_reason: string;
  tool_calls?: number;
  usage?: {
    input_tokens: number;
    output_tokens: number;
  };
}

export interface GenieErrorPayload {
  error_code: ErrorCode | string;
  message: string;
  details?: Record<string, unknown>;
}

export type GenieCartSyncPayload = CartView;
export type GenieConfirmationRequiredPayload = PreviewOrderResponse;

export type GenieSSEEvent =
  | { event: 'session'; data: GenieSessionPayload }
  | { event: 'token'; data: GenieTokenPayload }
  | { event: 'tool_call'; data: GenieToolCallPayload }
  | { event: 'tool_result'; data: GenieToolResultPayload }
  | { event: 'cart_sync'; data: GenieCartSyncPayload }
  | { event: 'confirmation_required'; data: GenieConfirmationRequiredPayload }
  | { event: 'done'; data: GenieDonePayload }
  | { event: 'error'; data: GenieErrorPayload };

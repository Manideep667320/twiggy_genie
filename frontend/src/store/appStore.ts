import { create } from 'zustand';
import type {
  CartView,
  PreviewOrderResponse,
  SupportedCity,
  UserProfileResponse,
} from '../types/api';

const TOKEN_STORAGE_KEY = 'twiggy_genie_token';
const CONVERSATION_STORAGE_KEY = 'twiggy_genie_conversation_id';
const ACTIVE_ORDER_STORAGE_KEY = 'twiggy_genie_active_order_id';

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function clearStoredToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function getStoredConversationId(): string | null {
  try {
    return window.localStorage.getItem(CONVERSATION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredConversationId(id: string | null): void {
  try {
    if (id) {
      window.localStorage.setItem(CONVERSATION_STORAGE_KEY, id);
    } else {
      window.localStorage.removeItem(CONVERSATION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function getStoredActiveOrderId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_ORDER_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredActiveOrderId(id: string | null): void {
  try {
    if (id) {
      window.localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, id);
    } else {
      window.localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export interface AppErrorBanner {
  error_code: string;
  message: string;
}

export interface AppState {
  token: string | null;
  user: UserProfileResponse | null;
  isUnauthorized: boolean;
  authModalOpen: boolean;

  selectedCity: SupportedCity;
  selectedCuisine: string | null;
  searchQuery: string;

  cart: CartView | null;
  cartDrawerOpen: boolean;
  pendingPreview: PreviewOrderResponse | null;
  activeOrderId: string | null;
  activeMenuRestaurantId: string | null;
  checkoutModalOpen: boolean;
  orderTrackerOpen: boolean;

  activeConversationId: string | null;
  genieDrawerOpen: boolean;
  geniePromptDraft: string;

  lastError: AppErrorBanner | null;

  setAuth: (token: string, user?: UserProfileResponse | null) => void;
  setToken: (token: string | null) => void;
  setUser: (user: UserProfileResponse | null) => void;
  clearAuth: () => void;
  handleUnauthorized: () => void;
  setAuthModalOpen: (open: boolean) => void;

  setSelectedCity: (city: SupportedCity) => void;
  setSelectedCuisine: (cuisine: string | null) => void;
  setSearchQuery: (query: string) => void;

  setCart: (cart: CartView | null) => void;
  setCartDrawerOpen: (open: boolean) => void;
  setPendingPreview: (preview: PreviewOrderResponse | null) => void;
  setActiveOrderId: (orderId: string | null) => void;
  setActiveMenuRestaurantId: (id: string | null) => void;
  setCheckoutModalOpen: (open: boolean) => void;
  setOrderTrackerOpen: (open: boolean) => void;

  setActiveConversationId: (conversationId: string | null) => void;
  setGenieDrawerOpen: (open: boolean) => void;
  setGeniePromptDraft: (draft: string) => void;
  openGenieWithPrompt: (prompt: string) => void;

  setLastError: (error: AppErrorBanner | null) => void;
}

const VALID_CITIES = new Set<string>([
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
]);

function toSupportedCity(city: string | undefined): SupportedCity {
  if (city && VALID_CITIES.has(city)) {
    return city as SupportedCity;
  }
  return 'Bengaluru';
}

export const useAppStore = create<AppState>((set) => ({
  token: getStoredToken(),
  user: null,
  isUnauthorized: false,
  authModalOpen: false,

  selectedCity: 'Bengaluru',
  selectedCuisine: null,
  searchQuery: '',

  cart: null,
  cartDrawerOpen: false,
  pendingPreview: null,
  activeOrderId: getStoredActiveOrderId(),
  activeMenuRestaurantId: null,
  checkoutModalOpen: false,
  orderTrackerOpen: false,

  activeConversationId: getStoredConversationId(),
  genieDrawerOpen: false,
  geniePromptDraft: '',

  lastError: null,

  setAuth: (token, user = null) => {
    setStoredToken(token);
    set((state) => ({
      token,
      user: user ?? state.user,
      isUnauthorized: false,
      authModalOpen: false,
      selectedCity: user ? toSupportedCity(user.city) : state.selectedCity,
    }));
  },

  setToken: (token) => {
    if (token) {
      setStoredToken(token);
    } else {
      clearStoredToken();
    }
    set({ token, isUnauthorized: false });
  },

  setUser: (user) =>
    set((state) => ({
      user,
      isUnauthorized: false,
      selectedCity: user ? toSupportedCity(user.city) : state.selectedCity,
    })),

  clearAuth: () => {
    clearStoredToken();
    setStoredConversationId(null);
    setStoredActiveOrderId(null);
    set({
      token: null,
      user: null,
      isUnauthorized: false,
      cart: null,
      pendingPreview: null,
      activeOrderId: null,
      activeMenuRestaurantId: null,
      checkoutModalOpen: false,
      orderTrackerOpen: false,
      activeConversationId: null,
    });
  },

  handleUnauthorized: () => {
    clearStoredToken();
    setStoredActiveOrderId(null);
    set({
      token: null,
      user: null,
      isUnauthorized: true,
      cart: null,
      pendingPreview: null,
      activeOrderId: null,
    });
  },

  setAuthModalOpen: (authModalOpen) => set({ authModalOpen }),

  setSelectedCity: (selectedCity) => set({ selectedCity }),
  setSelectedCuisine: (selectedCuisine) => set({ selectedCuisine }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),

  setCart: (cart) => set({ cart }),
  setCartDrawerOpen: (cartDrawerOpen) => set({ cartDrawerOpen }),
  setPendingPreview: (pendingPreview) => set({ pendingPreview }),
  setActiveOrderId: (activeOrderId) => {
    setStoredActiveOrderId(activeOrderId);
    set({ activeOrderId });
  },
  setActiveMenuRestaurantId: (activeMenuRestaurantId) => set({ activeMenuRestaurantId }),
  setCheckoutModalOpen: (checkoutModalOpen) => set({ checkoutModalOpen }),
  setOrderTrackerOpen: (orderTrackerOpen) => set({ orderTrackerOpen }),

  setActiveConversationId: (activeConversationId) => {
    setStoredConversationId(activeConversationId);
    set({ activeConversationId });
  },
  setGenieDrawerOpen: (genieDrawerOpen) => set({ genieDrawerOpen }),
  setGeniePromptDraft: (geniePromptDraft) => set({ geniePromptDraft }),
  openGenieWithPrompt: (prompt) =>
    set({ geniePromptDraft: prompt, genieDrawerOpen: true }),

  setLastError: (lastError) => set({ lastError }),
}));

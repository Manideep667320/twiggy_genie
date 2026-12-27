import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  createEvalToken,
  formatINR,
  getMe,
  loginUser,
  registerUser,
  updateProfile,
} from '../../api/client';
import { useAppStore } from '../../store/appStore';
import { SUPPORTED_CITIES, type DietType, type SupportedCity } from '../../types/api';
import { COMMON_ALLERGENS, extractApiError, useEscapeKey } from './commerceHelpers';
import { ConnectedAgentsPanel } from './ConnectedAgentsPanel';

export interface AuthModalProps {
  isOpen?: boolean;
  onClose?: () => void;
}

type AuthView = 'login' | 'register' | 'demo';

const DIET_OPTIONS: Array<{ value: DietType; label: string }> = [
  { value: 'veg', label: 'Veg' },
  { value: 'jain', label: 'Jain' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'nonveg', label: 'Non-Veg' },
];

const DEFAULT_REG_ADDRESS_BY_CITY: Record<SupportedCity, string> = {
  Bengaluru: '12th Main, Indiranagar, Bengaluru',
  Mumbai: 'Linking Road, Bandra West, Mumbai',
  Delhi: 'Khan Market, New Delhi',
  Hyderabad: 'Jubilee Hills, Road No. 36, Hyderabad',
  Chennai: 'Nungambakkam High Road, Chennai',
  Pune: 'Koregaon Park, Lane 7, Pune',
};

const INPUT_CLASS =
  'peer w-full rounded-xl border border-[#16231C]/18 bg-[#FCFBF7] px-4 py-3 text-[15px] text-[#16231C] placeholder-transparent outline-none transition-all duration-200 focus:border-[#072B20] focus:ring-2 focus:ring-[#072B20]/12';

const LABEL_CLASS =
  'pointer-events-none absolute -top-2.5 left-3 rounded bg-[#FCFBF7] px-1.5 font-nav text-[11px] font-semibold tracking-[0.02em] text-[#072B20] transition-all duration-200 peer-placeholder-shown:top-3.5 peer-placeholder-shown:left-4 peer-placeholder-shown:bg-transparent peer-placeholder-shown:px-0 peer-placeholder-shown:text-[15px] peer-placeholder-shown:font-normal peer-placeholder-shown:text-[#626B63] peer-focus:-top-2.5 peer-focus:left-3 peer-focus:bg-[#FCFBF7] peer-focus:px-1.5 peer-focus:text-[11px] peer-focus:font-semibold peer-focus:text-[#072B20]';

export function AuthModal({ isOpen, onClose }: AuthModalProps) {
  const queryClient = useQueryClient();
  const storeOpen = useAppStore((s) => s.authModalOpen);
  const setStoreOpen = useAppStore((s) => s.setAuthModalOpen);
  const token = useAppStore((s) => s.token);
  const user = useAppStore((s) => s.user);
  const selectedCity = useAppStore((s) => s.selectedCity);
  const clearAuth = useAppStore((s) => s.clearAuth);
  const isUnauthorized = useAppStore((s) => s.isUnauthorized);

  const open = isOpen ?? storeOpen;
  const handleClose = () => {
    if (onClose) {
      onClose();
    } else {
      setStoreOpen(false);
    }
  };

  useEscapeKey(open, handleClose);

  const [view, setView] = useState<AuthView>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [showRegPrefs, setShowRegPrefs] = useState(false);
  const [showProfilePrefs, setShowProfilePrefs] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Quick Demo state
  const [demoCity, setDemoCity] = useState<SupportedCity>(selectedCity);
  const [demoDiet, setDemoDiet] = useState<DietType>('veg');
  const [demoAllergens, setDemoAllergens] = useState<string[]>([]);
  const [demoBudget, setDemoBudget] = useState<string>('500');

  // Login / Register state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [regCity, setRegCity] = useState<SupportedCity>(selectedCity);
  const [regAddress, setRegAddress] = useState(
    DEFAULT_REG_ADDRESS_BY_CITY[selectedCity],
  );
  const [regDiet, setRegDiet] = useState<DietType>('veg');
  const [regAllergens, setRegAllergens] = useState<string[]>([]);
  const [regBudget, setRegBudget] = useState<string>('600');

  // Logged-in Profile Edit state
  const [editCity, setEditCity] = useState<string>(user?.city ?? selectedCity);
  const [editAddress, setEditAddress] = useState<string>(user?.address ?? '');
  const [editDiet, setEditDiet] = useState<DietType>(user?.diet ?? 'veg');
  const [editAllergens, setEditAllergens] = useState<string[]>(
    user?.allergens ?? [],
  );
  const [editBudget, setEditBudget] = useState<string>(
    user?.default_budget != null ? String(user.default_budget) : '',
  );

  useEffect(() => {
    if (user) {
      setEditCity(user.city);
      setEditAddress(user.address);
      setEditDiet(user.diet);
      setEditAllergens(user.allergens ?? []);
      setEditBudget(user.default_budget != null ? String(user.default_budget) : '');
    }
  }, [user]);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      setStatusMsg(null);
      setShowPassword(false);
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const toggleAllergen = (
    list: string[],
    setter: (next: string[]) => void,
    item: string,
  ) => {
    setter(list.includes(item) ? list.filter((a) => a !== item) : [...list, item]);
  };

  const invalidateCommerceQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['restaurants'] }),
      queryClient.invalidateQueries({ queryKey: ['cart'] }),
      queryClient.invalidateQueries({ queryKey: ['orders'] }),
      queryClient.invalidateQueries({ queryKey: ['menu'] }),
    ]);
  };

  const handleInstantDemo = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setDemoLoading(true);
    try {
      await createEvalToken({
        city: selectedCity,
        diet: 'veg',
        allergens: [],
        budget: 800,
      });
      await getMe();
      await invalidateCommerceQueries();
      handleClose();
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setDemoLoading(false);
    }
  };

  const handleCustomDemoSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setSubmitting(true);
    try {
      const numericBudget = demoBudget.trim() ? Number(demoBudget.trim()) : null;
      await createEvalToken({
        city: demoCity,
        diet: demoDiet,
        allergens: demoAllergens,
        budget:
          numericBudget !== null && Number.isFinite(numericBudget) && numericBudget > 0
            ? numericBudget
            : null,
      });
      await getMe();
      await invalidateCommerceQueries();
      handleClose();
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAccountSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setSubmitting(true);
    try {
      if (view === 'login') {
        await loginUser({ email: email.trim(), password });
      } else {
        const numericBudget = regBudget.trim() ? Number(regBudget.trim()) : null;
        await registerUser({
          email: email.trim(),
          password,
          city: regCity,
          address: regAddress.trim(),
          diet: regDiet,
          allergens: regAllergens,
          default_budget:
            numericBudget !== null && Number.isFinite(numericBudget) && numericBudget > 0
              ? numericBudget
              : null,
        });
      }
      await invalidateCommerceQueries();
      handleClose();
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleProfileSave = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setSubmitting(true);
    try {
      const numericBudget = editBudget.trim() ? Number(editBudget.trim()) : null;
      await updateProfile({
        city: editCity,
        address: editAddress.trim() || undefined,
        diet: editDiet,
        allergens: editAllergens,
        default_budget:
          numericBudget !== null && Number.isFinite(numericBudget) && numericBudget > 0
            ? numericBudget
            : null,
      });
      await invalidateCommerceQueries();
      setStatusMsg('Preferences saved. Checkout previews were refreshed.');
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    clearAuth();
    queryClient.removeQueries({ queryKey: ['cart'] });
    queryClient.removeQueries({ queryKey: ['orders'] });
    await queryClient.invalidateQueries({ queryKey: ['restaurants'] });
    setView('login');
    setStatusMsg('Signed out.');
  };

  const isSignedIn = Boolean(token && user);
  const avatarLetter = (user?.email?.trim()[0] ?? 'T').toUpperCase();

  const heading = isSignedIn
    ? 'Your Twiggy account'
    : view === 'login'
      ? 'Sign in'
      : view === 'register'
        ? 'Create account'
        : 'Quick demo access';

  const subtitle = isSignedIn
    ? user?.email
    : view === 'login'
      ? 'Continue to Twiggy & Twiggy Genie'
      : view === 'register'
        ? 'Set up your account in seconds'
        : 'Start an isolated session with your dietary rules';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#041B14]/70 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      {/* Clean Google-Sign-In-inspired Double-Bezel centered card */}
      <div className="tg-bezel-light relative max-h-[92vh] w-full max-w-[448px] bg-[#F5F1E8]/75 shadow-[0_32px_80px_-24px_rgba(4,27,20,0.6)]">
        <div className="tg-bezel-core-light relative max-h-[calc(92vh-0.75rem)] overflow-y-auto px-7 pt-9 pb-8 sm:px-9 sm:pt-10 sm:pb-9">
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close sign in dialog"
            className="absolute top-4 right-4 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#626B63] transition hover:bg-[#072B20]/6 hover:text-[#16231C]"
          >
            <X className="h-4.5 w-4.5" strokeWidth={1.5} aria-hidden="true" />
          </button>

          {/* Centered Brand Mark & Heading (Google Sign-In aesthetic) */}
          <div className="flex flex-col items-center text-center">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#072B20] text-[#E2A93B] shadow-sm">
              {isSignedIn ? (
                <span className="font-display text-lg font-medium">{avatarLetter}</span>
              ) : (
                <Sparkles className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
              )}
            </span>

            <h2
              id="auth-modal-title"
              className="font-display mt-4 text-[1.75rem] leading-tight font-medium tracking-[-0.025em] text-[#16231C]"
            >
              {heading}
            </h2>
            <p className="mt-1.5 text-sm text-[#626B63]">{subtitle}</p>
          </div>

          {/* Alerts */}
          {isUnauthorized && !token && (
            <div className="mt-5 rounded-xl border border-[#E2A93B]/45 bg-[#E2A93B]/12 px-3.5 py-2.5 text-xs leading-relaxed text-[#6E4E0A]">
              Your session expired. Sign in again or launch a quick demo below.
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="mt-5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs leading-relaxed text-red-800"
            >
              {errorMsg}
            </div>
          )}

          {statusMsg && (
            <div className="mt-5 rounded-xl border border-[#7C9A63]/35 bg-[#7C9A63]/12 px-3.5 py-2.5 text-xs leading-relaxed text-[#072B20]">
              {statusMsg}
            </div>
          )}

          {/* SIGNED-IN VIEW */}
          {isSignedIn && user ? (
            <div className="mt-6 space-y-5">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span className="font-nav rounded-full bg-[#072B20]/6 px-3 py-1 text-[11px] font-semibold text-[#072B20] uppercase">
                  {user.diet}
                </span>
                <span className="font-nav rounded-full bg-[#072B20]/6 px-3 py-1 text-[11px] font-semibold text-[#072B20]">
                  {user.city}
                </span>
                <span className="font-price rounded-full bg-[#072B20]/6 px-3 py-1 text-[11px] font-semibold text-[#072B20]">
                  {user.default_budget ? formatINR(user.default_budget) : 'No cap'}
                </span>
                {user.is_eval_user && (
                  <span className="font-nav rounded-full bg-[#E2A93B]/18 px-3 py-1 text-[11px] font-semibold text-[#7A560B]">
                    Demo
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowProfilePrefs((prev) => !prev)}
                className="font-nav flex w-full cursor-pointer items-center justify-between rounded-xl border border-[#16231C]/12 bg-[#F5F1E8]/60 px-4 py-3 text-xs font-semibold text-[#16231C] transition hover:bg-[#F5F1E8]"
              >
                <span className="inline-flex items-center gap-2">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#072B20]" strokeWidth={1.5} />
                  Dietary &amp; delivery preferences
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[#626B63] transition-transform duration-300 ${
                    showProfilePrefs ? 'rotate-180' : ''
                  }`}
                  strokeWidth={1.5}
                />
              </button>

              {showProfilePrefs && (
                <form onSubmit={handleProfileSave} className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block text-[11px] font-semibold text-[#626B63]">
                      City
                      <select
                        value={editCity}
                        onChange={(e) => setEditCity(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#16231C]/16 bg-[#FCFBF7] px-3 py-2.5 text-sm font-medium text-[#16231C] outline-none focus:border-[#072B20]"
                      >
                        {SUPPORTED_CITIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block text-[11px] font-semibold text-[#626B63]">
                      Budget cap (₹)
                      <input
                        type="number"
                        min={1}
                        step="1"
                        placeholder="Optional"
                        value={editBudget}
                        onChange={(e) => setEditBudget(e.target.value)}
                        className="font-price mt-1 w-full rounded-xl border border-[#16231C]/16 bg-[#FCFBF7] px-3 py-2.5 text-sm font-medium text-[#16231C] outline-none focus:border-[#072B20]"
                      />
                    </label>
                  </div>

                  <label className="block text-[11px] font-semibold text-[#626B63]">
                    Delivery address
                    <input
                      type="text"
                      value={editAddress}
                      onChange={(e) => setEditAddress(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#16231C]/16 bg-[#FCFBF7] px-3 py-2.5 text-sm text-[#16231C] outline-none focus:border-[#072B20]"
                    />
                  </label>

                  <div>
                    <span className="block text-[11px] font-semibold text-[#626B63]">
                      Diet rule
                    </span>
                    <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                      {DIET_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setEditDiet(opt.value)}
                          className={`font-nav cursor-pointer rounded-lg border py-2 text-[11px] font-semibold transition ${
                            editDiet === opt.value
                              ? 'border-[#072B20] bg-[#072B20] text-[#F5F1E8]'
                              : 'border-[#16231C]/14 bg-[#FCFBF7] text-[#16231C] hover:border-[#072B20]/40'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="block text-[11px] font-semibold text-[#626B63]">
                      Excluded allergens
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {COMMON_ALLERGENS.map((allergen) => {
                        const active = editAllergens.includes(allergen);
                        return (
                          <button
                            key={allergen}
                            type="button"
                            onClick={() =>
                              toggleAllergen(editAllergens, setEditAllergens, allergen)
                            }
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                              active
                                ? 'border-[#072B20] bg-[#072B20] text-[#F5F1E8]'
                                : 'border-[#16231C]/15 bg-[#FCFBF7] text-[#16231C] hover:border-[#072B20]/40'
                            }`}
                          >
                            {active && (
                              <Check className="h-3 w-3 text-[#E2A93B]" strokeWidth={2} />
                            )}
                            {allergen.replace(/_/g, ' ')}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="font-nav inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#072B20] px-5 py-2.5 text-sm font-semibold text-[#F5F1E8] transition hover:bg-[#0F4432] disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    {submitting ? 'Saving...' : 'Save changes'}
                  </button>
                </form>
              )}

              {token && <ConnectedAgentsPanel token={token} />}

              <div className="border-t border-[#16231C]/10 pt-4 text-center">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="font-nav inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#16231C]/14 px-4 py-2 text-xs font-semibold text-[#626B63] transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                >
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Sign out
                </button>
              </div>
            </div>
          ) : view === 'login' ? (
            /* GOOGLE SIGN-IN STYLE PRIMARY VIEW */
            <div className="mt-7 space-y-5">
              {/* One-click instant access button (Google-style pill) */}
              <button
                type="button"
                disabled={demoLoading || submitting}
                onClick={handleInstantDemo}
                className="font-nav flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-full border border-[#16231C]/16 bg-white px-5 py-3 text-sm font-semibold text-[#16231C] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-all duration-200 hover:border-[#072B20]/35 hover:bg-[#F5F1E8]/70 active:scale-[0.99] disabled:opacity-60"
              >
                {demoLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#072B20]" />
                ) : (
                  <Sparkles className="h-4 w-4 text-[#E2A93B]" strokeWidth={1.6} />
                )}
                <span>
                  {demoLoading
                    ? 'Starting demo...'
                    : `Continue with quick demo (${selectedCity})`}
                </span>
              </button>

              <div className="flex items-center gap-3 text-[11px] font-medium text-[#626B63]">
                <span className="h-px flex-1 bg-[#16231C]/10" aria-hidden="true" />
                <span>or sign in with email</span>
                <span className="h-px flex-1 bg-[#16231C]/10" aria-hidden="true" />
              </div>

              <form onSubmit={handleAccountSubmit} className="space-y-4">
                <div className="relative">
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email address"
                    className={INPUT_CLASS}
                  />
                  <label htmlFor="auth-email" className={LABEL_CLASS}>
                    Email address
                  </label>
                </div>

                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className={`${INPUT_CLASS} pr-11`}
                  />
                  <label htmlFor="auth-password" className={LABEL_CLASS}>
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[#626B63] transition hover:text-[#16231C]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" strokeWidth={1.5} />
                    ) : (
                      <Eye className="h-4 w-4" strokeWidth={1.5} />
                    )}
                  </button>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setView('register');
                      setErrorMsg(null);
                    }}
                    className="font-nav cursor-pointer rounded-full px-2 py-1.5 text-sm font-semibold text-[#072B20] transition hover:bg-[#072B20]/6"
                  >
                    Create account
                  </button>

                  <button
                    type="submit"
                    disabled={submitting || demoLoading}
                    className="font-nav inline-flex cursor-pointer items-center justify-center gap-2 rounded-full bg-[#072B20] px-7 py-2.5 text-sm font-semibold text-[#F5F1E8] transition-all duration-200 hover:bg-[#0F4432] active:scale-[0.98] disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    {submitting ? 'Signing in...' : 'Next'}
                  </button>
                </div>
              </form>

              <p className="pt-2 text-center text-xs text-[#626B63]">
                Want specific dietary or allergen rules?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setDemoCity(selectedCity);
                    setView('demo');
                    setErrorMsg(null);
                  }}
                  className="font-semibold text-[#072B20] underline underline-offset-2 transition hover:text-[#0F4432] cursor-pointer"
                >
                  Customize demo
                </button>
              </p>
            </div>
          ) : view === 'register' ? (
            /* CLEAN CREATE ACCOUNT VIEW */
            <form onSubmit={handleAccountSubmit} className="mt-7 space-y-4">
              <div className="relative">
                <input
                  id="reg-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className={INPUT_CLASS}
                />
                <label htmlFor="reg-email" className={LABEL_CLASS}>
                  Email address
                </label>
              </div>

              <div className="relative">
                <input
                  id="reg-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create password"
                  className={`${INPUT_CLASS} pr-11`}
                />
                <label htmlFor="reg-password" className={LABEL_CLASS}>
                  Password (8+ characters)
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer rounded-full p-1 text-[#626B63] transition hover:text-[#16231C]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.5} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.5} />
                  )}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-[11px] font-semibold text-[#626B63]">
                  City
                  <select
                    value={regCity}
                    onChange={(e) => {
                      const next = e.target.value as SupportedCity;
                      setRegCity(next);
                      setRegAddress(DEFAULT_REG_ADDRESS_BY_CITY[next]);
                    }}
                    className="mt-1 w-full rounded-xl border border-[#16231C]/18 bg-[#FCFBF7] px-3 py-2.5 text-sm font-medium text-[#16231C] outline-none focus:border-[#072B20]"
                  >
                    {SUPPORTED_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-[11px] font-semibold text-[#626B63]">
                  Budget cap (₹)
                  <input
                    type="number"
                    min={1}
                    value={regBudget}
                    onChange={(e) => setRegBudget(e.target.value)}
                    placeholder="Optional"
                    className="font-price mt-1 w-full rounded-xl border border-[#16231C]/18 bg-[#FCFBF7] px-3 py-2.5 text-sm font-medium text-[#16231C] outline-none focus:border-[#072B20]"
                  />
                </label>
              </div>

              <div className="relative">
                <input
                  id="reg-address"
                  type="text"
                  required
                  minLength={5}
                  value={regAddress}
                  onChange={(e) => setRegAddress(e.target.value)}
                  placeholder="Delivery address"
                  className={INPUT_CLASS}
                />
                <label htmlFor="reg-address" className={LABEL_CLASS}>
                  Delivery address
                </label>
              </div>

              <button
                type="button"
                onClick={() => setShowRegPrefs((prev) => !prev)}
                className="font-nav flex w-full cursor-pointer items-center justify-between rounded-xl border border-[#16231C]/12 bg-[#F5F1E8]/60 px-3.5 py-2.5 text-xs font-semibold text-[#16231C] transition hover:bg-[#F5F1E8]"
              >
                <span>
                  Dietary &amp; allergen rules ({regDiet.toUpperCase()}
                  {regAllergens.length > 0 ? ` · ${regAllergens.length} excluded` : ''})
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[#626B63] transition-transform ${
                    showRegPrefs ? 'rotate-180' : ''
                  }`}
                  strokeWidth={1.5}
                />
              </button>

              {showRegPrefs && (
                <div className="space-y-3 rounded-xl border border-[#16231C]/10 bg-[#F5F1E8]/45 p-3.5">
                  <div className="grid grid-cols-4 gap-1.5">
                    {DIET_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setRegDiet(opt.value)}
                        className={`font-nav cursor-pointer rounded-lg border py-1.5 text-[11px] font-semibold transition ${
                          regDiet === opt.value
                            ? 'border-[#072B20] bg-[#072B20] text-[#F5F1E8]'
                            : 'border-[#16231C]/14 bg-[#FCFBF7] text-[#16231C]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {COMMON_ALLERGENS.map((allergen) => {
                      const checked = regAllergens.includes(allergen);
                      return (
                        <button
                          key={allergen}
                          type="button"
                          onClick={() =>
                            toggleAllergen(regAllergens, setRegAllergens, allergen)
                          }
                          className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                            checked
                              ? 'border-[#072B20] bg-[#072B20] text-[#F5F1E8]'
                              : 'border-[#16231C]/14 bg-[#FCFBF7] text-[#16231C]'
                          }`}
                        >
                          {checked && (
                            <Check className="h-3 w-3 text-[#E2A93B]" strokeWidth={2} />
                          )}
                          {allergen.replace(/_/g, ' ')}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setView('login');
                    setErrorMsg(null);
                  }}
                  className="font-nav cursor-pointer rounded-full px-2 py-1.5 text-sm font-semibold text-[#072B20] transition hover:bg-[#072B20]/6"
                >
                  Sign in instead
                </button>

                <button
                  type="submit"
                  disabled={submitting}
                  className="font-nav inline-flex cursor-pointer items-center justify-center gap-2 rounded-full bg-[#072B20] px-6 py-2.5 text-sm font-semibold text-[#F5F1E8] transition hover:bg-[#0F4432] active:scale-[0.98] disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {submitting ? 'Creating...' : 'Create account'}
                </button>
              </div>
            </form>
          ) : (
            /* CUSTOMIZE QUICK DEMO VIEW */
            <form onSubmit={handleCustomDemoSubmit} className="mt-7 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-[11px] font-semibold text-[#626B63]">
                  City
                  <select
                    value={demoCity}
                    onChange={(e) => setDemoCity(e.target.value as SupportedCity)}
                    className="mt-1 w-full rounded-xl border border-[#16231C]/18 bg-[#FCFBF7] px-3 py-2.5 text-sm font-medium text-[#16231C] outline-none focus:border-[#072B20]"
                  >
                    {SUPPORTED_CITIES.map((city) => (
                      <option key={city} value={city}>
                        {city}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-[11px] font-semibold text-[#626B63]">
                  Budget cap (₹)
                  <input
                    type="number"
                    min={1}
                    step="1"
                    placeholder="e.g. 500"
                    value={demoBudget}
                    onChange={(e) => setDemoBudget(e.target.value)}
                    className="font-price mt-1 w-full rounded-xl border border-[#16231C]/18 bg-[#FCFBF7] px-3 py-2.5 text-sm font-medium text-[#16231C] outline-none focus:border-[#072B20]"
                  />
                </label>
              </div>

              <div>
                <span className="block text-[11px] font-semibold text-[#626B63]">
                  Dietary rule
                </span>
                <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                  {DIET_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDemoDiet(opt.value)}
                      className={`font-nav cursor-pointer rounded-xl border py-2 text-xs font-semibold transition ${
                        demoDiet === opt.value
                          ? 'border-[#072B20] bg-[#072B20] text-[#F5F1E8]'
                          : 'border-[#16231C]/14 bg-[#FCFBF7] text-[#16231C] hover:border-[#072B20]/40'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-[11px] font-semibold text-[#626B63]">
                  Allergens to exclude
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {COMMON_ALLERGENS.map((allergen) => {
                    const checked = demoAllergens.includes(allergen);
                    return (
                      <label
                        key={allergen}
                        className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium capitalize transition ${
                          checked
                            ? 'border-[#072B20] bg-[#072B20] text-[#F5F1E8]'
                            : 'border-[#16231C]/14 bg-[#FCFBF7] text-[#16231C] hover:border-[#072B20]/40'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            toggleAllergen(demoAllergens, setDemoAllergens, allergen)
                          }
                          className="sr-only"
                        />
                        {checked && (
                          <Check className="h-3 w-3 text-[#E2A93B]" strokeWidth={2} />
                        )}
                        <span>{allergen.replace(/_/g, ' ')}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setView('login');
                    setErrorMsg(null);
                  }}
                  className="font-nav inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-1.5 text-sm font-semibold text-[#072B20] transition hover:bg-[#072B20]/6"
                >
                  <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
                  Back
                </button>

                <button
                  type="submit"
                  disabled={submitting}
                  className="font-nav inline-flex cursor-pointer items-center justify-center gap-2 rounded-full bg-[#E2A93B] px-6 py-2.5 text-sm font-bold text-[#041B14] transition hover:bg-[#EAB956] active:scale-[0.98] disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {submitting ? 'Starting...' : 'Launch demo'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default AuthModal;

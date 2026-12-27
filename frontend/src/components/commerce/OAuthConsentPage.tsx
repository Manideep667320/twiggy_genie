import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  getMe,
  getOAuthConsentRequest,
  loginUser,
  registerUser,
  submitOAuthDecision,
  type OAuthConsentRequestView,
} from '../../api/client';
import { useAppStore } from '../../store/appStore';
import { SUPPORTED_CITIES, type SupportedCity } from '../../types/api';
import { extractApiError } from './commerceHelpers';

const SCOPE_LABELS: Record<string, { title: string; detail: string }> = {
  'mcp:tools': {
    title: 'Discover menus, manage cart & place orders',
    detail:
      'Use Twiggy Genie MCP tools under your dietary, allergen, and budget safety rules. Final order placement and totals above ₹2,000 still require explicit confirmation.',
  },
};

const INPUT_CLASS =
  'peer w-full rounded-xl border border-[#16231C]/18 bg-[#FCFBF7] px-4 py-3 text-[15px] text-[#16231C] placeholder-transparent outline-none transition-all duration-200 focus:border-[#072B20] focus:ring-2 focus:ring-[#072B20]/12';

const LABEL_CLASS =
  'pointer-events-none absolute -top-2.5 left-3 rounded bg-[#FCFBF7] px-1.5 font-nav text-[11px] font-semibold tracking-[0.02em] text-[#072B20] transition-all duration-200 peer-placeholder-shown:top-3.5 peer-placeholder-shown:left-4 peer-placeholder-shown:bg-transparent peer-placeholder-shown:px-0 peer-placeholder-shown:text-[15px] peer-placeholder-shown:font-normal peer-placeholder-shown:text-[#626B63] peer-focus:-top-2.5 peer-focus:left-3 peer-focus:bg-[#FCFBF7] peer-focus:px-1.5 peer-focus:text-[11px] peer-focus:font-semibold peer-focus:text-[#072B20]';

function isSafeRedirectTarget(url: string): boolean {
  try {
    const parsed = new URL(url);
    const scheme = parsed.protocol.toLowerCase();
    return !['javascript:', 'data:', 'vbscript:', 'file:', 'blob:'].includes(scheme);
  } catch {
    return false;
  }
}

export function OAuthConsentPage() {
  const token = useAppStore((s) => s.token);
  const user = useAppStore((s) => s.user);
  const clearAuth = useAppStore((s) => s.clearAuth);

  const requestId = new URLSearchParams(window.location.search).get('request_id') ?? '';

  const [loading, setLoading] = useState(true);
  const [consentReq, setConsentReq] = useState<OAuthConsentRequestView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [regCity, setRegCity] = useState<SupportedCity>('Bengaluru');
  const [regAddress, setRegAddress] = useState('12th Main, Indiranagar, Bengaluru');

  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!requestId) {
      setLoadError('Missing OAuth request_id parameter.');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    getOAuthConsentRequest(requestId, controller.signal)
      .then((data) => {
        setConsentReq(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setLoadError(extractApiError(err).message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [requestId]);

  useEffect(() => {
    if (token && !user) {
      getMe().catch(() => {
        // Handled by apiRequest 401 handler
      });
    }
  }, [token, user]);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setSubmitting(true);
    try {
      if (authMode === 'login') {
        await loginUser({ email: email.trim(), password });
      } else {
        await registerUser({
          email: email.trim(),
          password,
          city: regCity,
          address: regAddress.trim(),
          diet: 'veg',
          allergens: [],
        });
      }
      await getMe();
    } catch (err) {
      setActionError(extractApiError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (decision: 'approve' | 'deny') => {
    if (!requestId) return;
    setActionError(null);
    setSubmitting(true);
    try {
      const res = await submitOAuthDecision(requestId, decision);
      if (!isSafeRedirectTarget(res.redirect_to)) {
        throw new Error('Blocked unsafe redirect URI returned by server.');
      }
      window.location.assign(res.redirect_to);
    } catch (err) {
      setActionError(extractApiError(err).message);
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#041B14] px-4 py-12 text-[#16231C]">
      <div className="tg-grain-overlay" aria-hidden="true" />
      <div
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_20%_15%,rgba(226,169,59,0.12),transparent_42%),radial-gradient(circle_at_85%_85%,rgba(15,68,50,0.45),transparent_50%)]"
        aria-hidden="true"
      />

      <div className="tg-bezel-dark relative z-10 w-full max-w-[468px]">
        <div className="rounded-[calc(2rem-0.375rem)] bg-[#FCFBF7] px-7 py-8 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] sm:px-9 sm:py-9">
          {/* Header */}
          <div className="flex flex-col items-center text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#E2A93B] text-[#041B14] shadow-[0_8px_20px_-8px_rgba(226,169,59,0.65)]">
              <Sparkles className="h-5 w-5" strokeWidth={1.9} />
            </div>
            <p className="font-nav mt-3 text-[11px] font-bold tracking-[0.2em] text-[#626B63] uppercase">
              Twiggy · OAuth 2.1
            </p>
            <h1 className="font-display mt-2 text-[28px] leading-tight font-normal tracking-[-0.025em] text-[#16231C]">
              Connect AI agent
            </h1>
          </div>

          {loading ? (
            <div className="mt-8 flex flex-col items-center gap-3 py-6 text-sm text-[#626B63]">
              <Loader2 className="h-5 w-5 animate-spin text-[#072B20]" />
              <span>Verifying authorization request...</span>
            </div>
          ) : loadError || !consentReq ? (
            <div className="mt-6 space-y-4">
              <div className="flex items-start gap-2.5 rounded-2xl border border-[#7A2E1D]/20 bg-[#FBEAE4] p-4 text-sm text-[#7A2E1D]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-nav font-semibold">Cannot continue</p>
                  <p className="mt-0.5 text-xs leading-relaxed">
                    {loadError ?? 'This authorization request is unavailable.'}
                  </p>
                </div>
              </div>
              <a
                href="/"
                className="font-nav inline-flex w-full items-center justify-center rounded-full border border-[#16231C]/15 px-4 py-2.5 text-sm font-semibold text-[#072B20] transition hover:bg-[#072B20]/5"
              >
                Return to Twiggy
              </a>
            </div>
          ) : (
            <div className="mt-6 space-y-5">
              {/* Client card */}
              <div className="rounded-2xl border border-[#16231C]/10 bg-[#F5F1E8]/80 p-4">
                <p className="text-sm leading-snug text-[#16231C]">
                  <span className="font-semibold">{consentReq.client_name}</span> wants to access
                  your Twiggy account via MCP.
                </p>
                <p className="font-nav mt-2 text-[11px] font-medium text-[#626B63]">
                  Redirects back to{' '}
                  <span className="rounded bg-[#072B20]/8 px-1.5 py-0.5 font-mono text-[11px] text-[#072B20]">
                    {consentReq.redirect_host}
                  </span>
                </p>
              </div>

              {/* Scopes */}
              <div className="space-y-2.5">
                <p className="font-nav text-[11px] font-bold tracking-[0.14em] text-[#626B63] uppercase">
                  Permissions requested
                </p>
                {consentReq.scopes.map((scope) => {
                  const info = SCOPE_LABELS[scope] ?? {
                    title: scope,
                    detail: 'Authorized access to your Twiggy account.',
                  };
                  return (
                    <div
                      key={scope}
                      className="flex items-start gap-2.5 rounded-xl border border-[#16231C]/10 bg-white/80 p-3"
                    >
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#072B20] text-[#E2A93B]">
                        <Check className="h-3 w-3" strokeWidth={2.5} />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#16231C]">{info.title}</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-[#626B63]">
                          {info.detail}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {actionError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#7A2E1D]/20 bg-[#FBEAE4] px-3.5 py-2.5 text-xs text-[#7A2E1D]"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{actionError}</span>
                </div>
              )}

              {!token ? (
                /* Sign-in / Register inline */
                <form onSubmit={handleAuthSubmit} className="space-y-4 border-t border-[#16231C]/10 pt-5">
                  <p className="text-center text-xs text-[#626B63]">
                    Sign in to Twiggy to review and authorize this connection.
                  </p>

                  <div className="relative">
                    <input
                      id="oauth-email"
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="Email address"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={INPUT_CLASS}
                    />
                    <label htmlFor="oauth-email" className={LABEL_CLASS}>
                      Email address
                    </label>
                  </div>

                  <div className="relative">
                    <input
                      id="oauth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={authMode === 'register' ? 8 : 1}
                      autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                      placeholder="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={`${INPUT_CLASS} pr-11`}
                    />
                    <label htmlFor="oauth-password" className={LABEL_CLASS}>
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-[#626B63] transition hover:bg-[#16231C]/6 hover:text-[#16231C]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>

                  {authMode === 'register' && (
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block text-[11px] font-semibold text-[#626B63]">
                        City
                        <select
                          value={regCity}
                          onChange={(e) => setRegCity(e.target.value as SupportedCity)}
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
                        Delivery address
                        <input
                          type="text"
                          required
                          minLength={5}
                          value={regAddress}
                          onChange={(e) => setRegAddress(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#16231C]/18 bg-[#FCFBF7] px-3 py-2.5 text-sm font-medium text-[#16231C] outline-none focus:border-[#072B20]"
                        />
                      </label>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode((m) => (m === 'login' ? 'register' : 'login'));
                        setActionError(null);
                      }}
                      className="font-nav cursor-pointer rounded-full px-2 py-1.5 text-sm font-semibold text-[#072B20] transition hover:bg-[#072B20]/6"
                    >
                      {authMode === 'login' ? 'Create account' : 'Sign in instead'}
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="font-nav inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#072B20] px-6 py-2.5 text-sm font-semibold text-[#F5F1E8] transition hover:bg-[#0F4432] disabled:opacity-60"
                    >
                      {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      {authMode === 'login' ? 'Sign in' : 'Create & continue'}
                    </button>
                  </div>
                </form>
              ) : (
                /* Signed-in approval view */
                <div className="space-y-4 border-t border-[#16231C]/10 pt-5">
                  <div className="flex items-center justify-between rounded-xl border border-[#16231C]/10 bg-white px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#16231C]">
                        {user?.email ?? 'Signed-in Twiggy user'}
                      </p>
                      {user && (
                        <p className="text-[11px] text-[#626B63] capitalize">
                          {user.city} · {user.diet}
                          {user.allergens.length > 0
                            ? ` · No ${user.allergens.join(', ')}`
                            : ''}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => clearAuth()}
                      className="font-nav ml-3 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#626B63] transition hover:bg-[#16231C]/6 hover:text-[#16231C]"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Switch
                    </button>
                  </div>

                  <div className="flex items-center gap-2 text-[11px] text-[#626B63]">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-[#072B20]" />
                    <span>You can revoke this agent’s access anytime from your account panel.</span>
                  </div>

                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleDecision('deny')}
                      className="font-nav inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#16231C]/18 px-4 py-2.5 text-sm font-semibold text-[#16231C] transition hover:bg-[#16231C]/5 disabled:opacity-60"
                    >
                      <X className="h-4 w-4" />
                      Deny
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleDecision('approve')}
                      className="font-nav inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#E2A93B] px-4 py-2.5 text-sm font-bold text-[#041B14] transition hover:bg-[#EAB956] disabled:opacity-60"
                    >
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Check className="h-4 w-4" strokeWidth={2.5} />
                      )}
                      Allow access
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default OAuthConsentPage;

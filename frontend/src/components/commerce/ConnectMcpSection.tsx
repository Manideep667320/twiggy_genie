import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Check,
  Copy,
  KeyRound,
  Plug,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { API_BASE_URL, listOAuthConnections } from '../../api/client';
import { useAppStore } from '../../store/appStore';

type ClientTab = 'claude' | 'codex' | 'inspector' | 'discovery';

const MCP_TOOLS = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
] as const;

export function ConnectMcpSection() {
  const token = useAppStore((s) => s.token);
  const setAuthModalOpen = useAppStore((s) => s.setAuthModalOpen);
  const [activeTab, setActiveTab] = useState<ClientTab>('claude');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyErrorKey, setCopyErrorKey] = useState<string | null>(null);

  const mcpUrl = `${API_BASE_URL}/mcp`;
  const protectedMetaUrl = `${API_BASE_URL}/.well-known/oauth-protected-resource/mcp`;
  const authServerMetaUrl = `${API_BASE_URL}/.well-known/oauth-authorization-server`;

  const connectionsQuery = useQuery({
    queryKey: ['oauth-connections', token],
    queryFn: ({ signal }) => listOAuthConnections(signal),
    enabled: Boolean(token),
    staleTime: 30_000,
  });

  const activeAgentCount = connectionsQuery.data?.length ?? 0;

  const snippets: Record<ClientTab, { label: string; hint: string; code: string }> = {
    claude: {
      label: 'Claude Code',
      hint: 'Run in your terminal, then type /mcp inside Claude Code to approve via browser.',
      code: `claude mcp add --transport http twiggy ${mcpUrl}`,
    },
    codex: {
      label: 'Codex CLI',
      hint: 'Codex automatically detects OAuth 2.1 when connecting to Twiggy.',
      code: `codex mcp add twiggy --url ${mcpUrl}`,
    },
    inspector: {
      label: 'MCP Inspector',
      hint: 'Choose Transport: Streamable HTTP and paste the Twiggy MCP URL below.',
      code: `npx @modelcontextprotocol/inspector\n# Transport: Streamable HTTP\n# URL: ${mcpUrl}`,
    },
    discovery: {
      label: 'OAuth Discovery',
      hint: 'Standards-compliant RFC 9728 and RFC 8414 endpoints for any MCP-compatible agent.',
      code: `Protected Resource: ${protectedMetaUrl}\nAuthorization Server: ${authServerMetaUrl}`,
    },
  };

  const handleCopy = async (key: string, value: string) => {
    setCopyErrorKey(null);
    let copied = false;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      try {
        const temp = document.createElement('textarea');
        temp.value = value;
        temp.setAttribute('readonly', '');
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        copied = document.execCommand('copy');
        document.body.removeChild(temp);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } else {
      setCopyErrorKey(key);
      window.setTimeout(() => {
        setCopyErrorKey((prev) => (prev === key ? null : prev));
      }, 2200);
    }
  };

  const activeSnippet = snippets[activeTab];

  return (
    <section
      id="connect-mcp"
      aria-labelledby="connect-mcp-heading"
      className="relative overflow-x-clip bg-[#041B14] py-24 text-[#F5F1E8] sm:py-32"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/4 right-1/4 h-[28rem] w-[28rem] rounded-full bg-[#0F4432]/38 blur-3xl"
      />

      <div className="relative mx-auto max-w-7xl px-5 sm:px-8">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-start">
          {/* Left Editorial Summary */}
          <div className="space-y-7 lg:col-span-5">
            <div>
              <span className="tg-eyebrow-dark">
                <Plug className="h-3 w-3" strokeWidth={1.6} aria-hidden="true" />
                Remote MCP · OAuth 2.1
              </span>
              <h2
                id="connect-mcp-heading"
                className="font-display mt-5 text-[clamp(2.1rem,4vw,3.4rem)] leading-[1.03] font-medium tracking-[-0.03em] text-[#F5F1E8]"
              >
                Order straight from your{' '}
                <em className="font-normal text-[#E2A93B] italic">AI agent.</em>
              </h2>
              <p className="mt-4 max-w-md text-sm leading-[1.72] text-[#F5F1E8]/70 sm:text-base">
                Connect Claude Code, Codex, Cursor, or any MCP-compatible assistant
                to Twiggy with one URL. No API keys or token pasting — approve access
                once through OAuth 2.1 and revoke it anytime.
              </p>
            </div>

            {/* 3-Step Flow */}
            <div className="space-y-3 border-t border-[#F5F1E8]/10 pt-6">
              {[
                { step: '01', title: 'Add the MCP URL', desc: 'Paste the endpoint into your agent’s MCP settings.' },
                { step: '02', title: 'Approve in your browser', desc: 'Sign in on Twiggy and grant scoped mcp:tools access.' },
                { step: '03', title: 'Order with server safety', desc: 'Diet, allergens, budget, and confirmations stay enforced server-side.' },
              ].map((item) => (
                <div key={item.step} className="flex items-start gap-3.5">
                  <span className="font-nav mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#E2A93B]/30 bg-[#E2A93B]/10 text-[10px] font-bold text-[#E2A93B]">
                    {item.step}
                  </span>
                  <div>
                    <p className="font-nav text-sm font-semibold text-[#F5F1E8]">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#F5F1E8]/62">
                      {item.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* Real Connected Agents Status */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <span className="font-nav inline-flex items-center gap-2 rounded-full border border-[#7C9A63]/35 bg-[#7C9A63]/12 px-3.5 py-1.5 text-xs font-medium text-[#F5F1E8]/90">
                <ShieldCheck className="h-3.5 w-3.5 text-[#7C9A63]" strokeWidth={1.6} />
                {connectionsQuery.isLoading
                  ? 'Checking connected agents...'
                  : connectionsQuery.isError
                    ? 'Could not check connected agents'
                    : activeAgentCount === 0
                      ? 'No external agents connected yet'
                      : `${activeAgentCount} connected ${activeAgentCount === 1 ? 'agent' : 'agents'}`}
              </span>

              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="font-nav inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#F5F1E8]/18 px-3.5 py-1.5 text-xs font-semibold text-[#E2A93B] transition hover:border-[#E2A93B]/50 hover:bg-[#F5F1E8]/6"
              >
                <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} />
                Manage / Revoke
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          {/* Right Double-Bezel Setup Card */}
          <div className="tg-bezel-dark lg:col-span-7">
            <div className="tg-bezel-core-dark space-y-6 p-6 sm:p-8">
              {/* Live Endpoint Bar */}
              <div>
                <p className="font-nav text-[10px] font-bold tracking-[0.2em] text-[#E2A93B] uppercase">
                  Streamable HTTP Endpoint
                </p>
                <div className="mt-2.5 flex items-center justify-between gap-3 rounded-2xl border border-[#F5F1E8]/12 bg-[#041B14]/80 px-4 py-3">
                  <code className="min-w-0 truncate font-mono text-xs text-[#F5F1E8] sm:text-sm">
                    {mcpUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy('url', mcpUrl)}
                    className="font-nav inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[#E2A93B] px-3.5 py-1.5 text-[11px] font-bold text-[#041B14] transition hover:bg-[#EAB956] active:scale-[0.98]"
                  >
                    {copiedKey === 'url' ? (
                      <>
                        <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
                        Copied
                      </>
                    ) : copyErrorKey === 'url' ? (
                      'Copy failed'
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.8} />
                        Copy URL
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Client Tabs */}
              <div>
                <div
                  role="tablist"
                  aria-label="MCP client setup commands"
                  className="flex flex-wrap gap-2"
                >
                  {(Object.keys(snippets) as ClientTab[]).map((tabKey) => {
                    const isActive = activeTab === tabKey;
                    return (
                      <button
                        key={tabKey}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setActiveTab(tabKey)}
                        className={`font-nav cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-300 ${
                          isActive
                            ? 'bg-[#F5F1E8] text-[#041B14]'
                            : 'border border-[#F5F1E8]/14 bg-white/5 text-[#F5F1E8]/75 hover:border-[#E2A93B]/40 hover:text-[#F5F1E8]'
                        }`}
                      >
                        {snippets[tabKey].label}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 rounded-2xl border border-[#F5F1E8]/12 bg-[#041B14]/88 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2 text-[11px] text-[#F5F1E8]/60">
                      <Terminal className="h-3.5 w-3.5 shrink-0 text-[#E2A93B]" strokeWidth={1.5} />
                      <span>{activeSnippet.hint}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy(activeTab, activeSnippet.code)}
                      className="font-nav inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[#F5F1E8]/16 px-2.5 py-1 text-[11px] font-semibold text-[#F5F1E8]/85 transition hover:border-[#E2A93B]/50 hover:text-[#E2A93B]"
                    >
                      {copiedKey === activeTab ? (
                        <>
                          <Check className="h-3 w-3 text-[#7C9A63]" strokeWidth={2.2} />
                          Copied
                        </>
                      ) : copyErrorKey === activeTab ? (
                        'Failed'
                      ) : (
                        <>
                          <Copy className="h-3 w-3" strokeWidth={1.6} />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="mt-3 overflow-x-auto font-mono text-xs leading-relaxed text-[#F5F1E8]/95">
                    <code>{activeSnippet.code}</code>
                  </pre>
                </div>
              </div>

              {/* 8 Typed Tools */}
              <div className="border-t border-[#F5F1E8]/10 pt-5">
                <p className="font-nav text-[10px] font-bold tracking-[0.18em] text-[#F5F1E8]/55 uppercase">
                  8 Authenticated MCP Tools
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {MCP_TOOLS.map((tool) => (
                    <span
                      key={tool}
                      className="rounded-full border border-[#F5F1E8]/12 bg-[#041B14]/60 px-2.5 py-1 font-mono text-[11px] text-[#F5F1E8]/80"
                    >
                      {tool}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default ConnectMcpSection;

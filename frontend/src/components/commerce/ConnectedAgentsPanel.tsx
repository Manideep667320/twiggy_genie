import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import {
  listOAuthConnections,
  revokeOAuthConnection,
} from '../../api/client';
import { extractApiError } from './commerceHelpers';

export function ConnectedAgentsPanel({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const connectionsQuery = useQuery({
    queryKey: ['oauth-connections', token],
    queryFn: ({ signal }) => listOAuthConnections(signal),
    enabled: Boolean(token && expanded),
  });

  const handleRevoke = async (clientId: string) => {
    setErrorMsg(null);
    setRevokingId(clientId);
    try {
      await revokeOAuthConnection(clientId);
      await queryClient.invalidateQueries({ queryKey: ['oauth-connections', token] });
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="font-nav flex w-full cursor-pointer items-center justify-between rounded-xl border border-[#16231C]/12 bg-[#F5F1E8]/60 px-4 py-3 text-xs font-semibold text-[#16231C] transition hover:bg-[#F5F1E8]"
      >
        <span className="inline-flex items-center gap-2">
          <ShieldCheck className="h-3.5 w-3.5 text-[#072B20]" strokeWidth={1.6} />
          Connected AI agents (MCP)
        </span>
        <ChevronDown
          className={`h-4 w-4 text-[#626B63] transition-transform duration-300 ${
            expanded ? 'rotate-180' : ''
          }`}
          strokeWidth={1.5}
        />
      </button>

      {expanded && (
        <div className="space-y-2 rounded-xl border border-[#16231C]/10 bg-white/70 p-3">
          {errorMsg && (
            <p className="rounded-lg bg-[#FBEAE4] px-2.5 py-1.5 text-[11px] text-[#7A2E1D]">
              {errorMsg}
            </p>
          )}
          {connectionsQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-3 text-xs text-[#626B63]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading connections...
            </div>
          ) : connectionsQuery.isError ? (
            <p className="py-2 text-center text-xs text-[#7A2E1D]">
              Could not load connected agents.
            </p>
          ) : !connectionsQuery.data || connectionsQuery.data.length === 0 ? (
            <p className="py-2 text-center text-xs text-[#626B63]">
              No external AI agents connected yet.
            </p>
          ) : (
            connectionsQuery.data.map((conn) => (
              <div
                key={conn.client_id}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#16231C]/10 bg-[#FCFBF7] px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#16231C]">
                    {conn.client_name}
                  </p>
                  <p className="truncate text-[10px] text-[#626B63]">
                    Scope: {conn.scopes.join(', ')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={revokingId === conn.client_id}
                  onClick={() => handleRevoke(conn.client_id)}
                  className="font-nav inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-red-200 px-2.5 py-1 text-[10px] font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                >
                  {revokingId === conn.client_id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Trash2 className="h-3 w-3" />
                  )}
                  Revoke
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

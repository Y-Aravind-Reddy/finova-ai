/**
 * Client for the role-based agents service, reached through the Express proxy
 * at /api/agents/* (server.ts). The proxy forwards the caller's Supabase token;
 * role and tenant are resolved by the agents service, never by the browser.
 */

export type AgentKind = 'main' | 'finance' | 'support' | 'customer';

export interface AgentMeResponse {
  role: string;
  agent: AgentKind;
  label: string;
  tools: string[];
}

export interface AgentStep {
  tool: string;
  args?: Record<string, unknown>;
  ok: boolean;
  summary?: string;
}

export interface AgentSource {
  title: string;
  document_id?: string;
  similarity?: number;
}

export interface AgentChatResponse {
  answer: string;
  steps: AgentStep[];
  sources: AgentSource[];
  thread_id: string | null;
  agent: AgentKind;
}

/** Error with the HTTP status so the UI can pick the right message. */
export class AgentApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'AgentApiError';
    this.status = status;
  }
}

/** Render free tier can take about a minute to wake up. */
const CLIENT_TIMEOUT_MS = 125_000;
/** After this long without an answer, the UI shows "Waking up the agent…". */
export const AGENT_SLOW_THRESHOLD_MS = 5_000;

async function readJsonSafe(resp: Response): Promise<Record<string, unknown>> {
  try {
    const body = (await resp.json()) as unknown;
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function errorFrom(body: Record<string, unknown>, status: number): AgentApiError {
  const details =
    (typeof body.details === 'string' && body.details) ||
    (typeof body.error === 'string' && body.error) ||
    `Agent service returned HTTP ${status}`;
  return new AgentApiError(details, status);
}

export async function fetchAgentMe(accessToken: string): Promise<AgentMeResponse> {
  const resp = await fetch('/api/agents/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(CLIENT_TIMEOUT_MS),
  });
  const body = await readJsonSafe(resp);
  if (!resp.ok) throw errorFrom(body, resp.status);
  return body as unknown as AgentMeResponse;
}

export async function sendAgentMessage(
  accessToken: string,
  payload: { message: string; thread_id: string | null },
  options: { onSlow?: () => void } = {}
): Promise<AgentChatResponse> {
  const slowTimer = options.onSlow ? window.setTimeout(options.onSlow, AGENT_SLOW_THRESHOLD_MS) : null;
  try {
    const resp = await fetch('/api/agents/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(CLIENT_TIMEOUT_MS),
    });
    const body = await readJsonSafe(resp);
    if (!resp.ok) throw errorFrom(body, resp.status);
    return {
      answer: typeof body.answer === 'string' ? body.answer : '',
      steps: Array.isArray(body.steps) ? (body.steps as AgentStep[]) : [],
      sources: Array.isArray(body.sources) ? (body.sources as AgentSource[]) : [],
      thread_id: typeof body.thread_id === 'string' ? body.thread_id : null,
      agent: (body.agent as AgentKind) || 'customer',
    };
  } finally {
    if (slowTimer !== null) window.clearTimeout(slowTimer);
  }
}

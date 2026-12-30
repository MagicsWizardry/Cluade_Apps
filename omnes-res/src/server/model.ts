/**
 * Talking to the model the author chose. Ollama is asked through its own address (`/api/chat`), because only there can
 * the room for a conversation be set: through `/v1` it keeps to its own default and drops the start of a longer one
 * without a word. LM Studio and anything else that is OpenAI-compatible stays on `/v1`.
 */
export interface ModelSettings { baseUrl: string; model: string; apiKey?: string; categorize?: boolean; room?: number }
export const ROOMS = [8000, 16000, 32000];
export const DEFAULT_ROOM = 16000;
/** how much other servers are taken to have room for: they don't say */
export const OTHER_ROOM = 8000;

export interface ToolCall { id?: string; name: string; args: unknown }
export interface Answer {
  content: string;
  calls: ToolCall[];
  /** the message as the model sent it, to go back in the conversation */
  message: Record<string, unknown>;
  /** it ran out of room or of its longest answer */
  cut: boolean;
}
export class ModelError extends Error {
  constructor(message: string, public reached: boolean, public status = 0, public body = '') { super(message); }
}

export const rootOf = (baseUrl: string) => baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
const head = (m: ModelSettings) => ({ 'Content-Type': 'application/json', ...(m.apiKey ? { Authorization: `Bearer ${m.apiKey}` } : {}) });

const found = new Map<string, { at: number; ollama: boolean }>();
/** Whether an Ollama answers at this address. A yes is kept, a no is asked again after half a minute. */
export async function isOllama(m: ModelSettings): Promise<boolean> {
  const root = rootOf(m.baseUrl);
  const had = found.get(root);
  if (had && (had.ollama || Date.now() - had.at < 30_000)) return had.ollama;
  let ollama = false;
  try {
    const r = await fetch(`${root}/api/version`, { headers: head(m), signal: AbortSignal.timeout(4000) });
    ollama = r.ok && typeof ((await r.json()) as { version?: unknown }).version === 'string';
  } catch {
    /* another kind of server, or none: the question itself will say */
    return false;
  }
  found.set(root, { at: Date.now(), ollama });
  return ollama;
}
export const roomOf = async (m: ModelSettings): Promise<number> => ((await isOllama(m)) ? m.room ?? DEFAULT_ROOM : OTHER_ROOM);

/** What a thinking model says to itself isn't part of its answer. */
const spoken = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^[\s\S]*?<\/think>/, '').trim();

export async function askModel(m: ModelSettings, q: { messages: Record<string, unknown>[]; tools?: unknown[]; temperature: number; longest?: number; timeout?: number }): Promise<Answer> {
  const ollama = await isOllama(m);
  const tools = q.tools?.length ? { tools: q.tools } : {};
  const url = ollama ? `${rootOf(m.baseUrl)}/api/chat` : `${m.baseUrl}/chat/completions`;
  const body = ollama
    ? { model: m.model, messages: q.messages, ...tools, stream: false, think: false, options: { num_ctx: Math.round((m.room ?? DEFAULT_ROOM) * 1.024), temperature: q.temperature, ...(q.longest ? { num_predict: q.longest } : {}) } }
    : { model: m.model, messages: q.messages.map(({ tool_name: _ours, ...x }) => x), ...tools, temperature: q.temperature, ...(q.longest ? { max_tokens: q.longest } : {}) };
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, { method: 'POST', headers: head(m), body: JSON.stringify(body), signal: AbortSignal.timeout(q.timeout ?? 280_000) });
    text = await res.text();
  } catch (e) {
    throw new ModelError(String((e as Error & { cause?: { code?: string } }).cause?.code ?? (e as Error).message), false);
  }
  if (!res.ok) throw new ModelError(`The model answered ${res.status}: ${text.slice(0, 400)}`, true, res.status, text);
  let j: any;
  try {
    j = JSON.parse(text);
  } catch {
    throw new ModelError('not JSON', true, res.status, text);
  }
  const message = ollama ? j.message : j.choices?.[0]?.message;
  if (!message) throw new ModelError('The model sent no answer', true, res.status, text);
  const calls: ToolCall[] = (message.tool_calls ?? []).map((c: any) => {
    let args: unknown = c.function?.arguments ?? {};
    if (typeof args === 'string') { try { args = JSON.parse(args || '{}'); } catch { args = {}; } }
    return { id: c.id, name: String(c.function?.name ?? ''), args };
  });
  const { thinking: _thinking, reasoning_content: _reasoning, ...rest } = message;
  return { content: spoken(String(message.content ?? '')), calls, message: { ...rest, content: spoken(String(message.content ?? '')) }, cut: (ollama ? j.done_reason : j.choices?.[0]?.finish_reason) === 'length' };
}
/** a tool's answer, as each kind of server takes it */
export const toolMessage = (c: ToolCall, content: string) => ({ role: 'tool', ...(c.id ? { tool_call_id: c.id } : {}), tool_name: c.name, content });

/** The models that are downloaded there. */
export async function listModels(m: ModelSettings): Promise<string[]> {
  const base = (await isOllama(m)) ? `${rootOf(m.baseUrl)}/v1` : m.baseUrl;
  const r = await fetch(`${base}/models`, { headers: m.apiKey ? { Authorization: `Bearer ${m.apiKey}` } : {}, signal: AbortSignal.timeout(8000) });
  return (((await r.json()) as { data?: { id: string }[] }).data ?? []).map((x) => x.id);
}

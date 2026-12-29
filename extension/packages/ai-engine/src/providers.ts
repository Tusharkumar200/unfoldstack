import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import type { ProviderId } from '@unfoldstack/shared';
import { isLocalUrl, PROVIDERS } from './catalog';

export interface ProviderConfig {
  provider: ProviderId;
  model: string;
  baseUrl: string;
  apiKey?: string;
}
export interface CompletionRequest {
  /** Sent as given. Providers must not add text, because the user approved exactly this. */
  system: string;
  prompt: string;
  /** JSON Schema the reply must satisfy. */
  schema: Record<string, unknown>;
  maxTokens: number;
  signal?: AbortSignal;
  onProgress?: (chars: number) => void;
}
export interface AIProvider {
  readonly id: ProviderId;
  listModels(signal?: AbortSignal): Promise<string[]>;
  /** Returns the raw reply text. Callers must validate it. */
  complete(request: CompletionRequest): Promise<string>;
}

export class AiError extends Error {
  override name = 'AiError';
}

/** Turns SDK failures into something the user can act on, without echoing request contents. */
export function explain(e: unknown, provider: string): Error {
  if (e instanceof AiError) return e;
  if (
    e instanceof Error &&
    (e.name === 'AbortError' || e instanceof Anthropic.APIUserAbortError || e instanceof OpenAI.APIUserAbortError)
  )
    return new AiError('Cancelled.');
  const status = (e as { status?: unknown }).status;
  if (status === 401) return new AiError(`${provider} rejected the API key. Replace it in AI provider settings.`);
  if (status === 402) return new AiError(`${provider} reports a billing problem on your account.`);
  if (status === 403) return new AiError(`This ${provider} key is not allowed to use that model.`);
  if (status === 404)
    return new AiError(`${provider} does not know that model or address. Check both in AI provider settings.`);
  if (status === 413) return new AiError(`The request was too large for ${provider}.`);
  if (status === 429)
    return new AiError(`${provider} is limiting requests, or your quota is used up. Wait a moment and try again.`);
  if (typeof status === 'number' && status >= 500)
    return new AiError(`${provider} is having trouble (HTTP ${status}). Try again shortly.`);
  if (
    e instanceof Anthropic.APIConnectionError ||
    e instanceof OpenAI.APIConnectionError ||
    (e instanceof TypeError && /fetch/i.test(e.message))
  )
    return new AiError(
      `Could not reach ${provider}. Check your connection${provider.includes('Ollama') ? ' and that Ollama is running' : ''}.`,
    );
  const message = e instanceof Error ? e.message : String(e);
  return new AiError(`${provider} returned an error: ${message.slice(0, 300)}`);
}

class ClaudeProvider implements AIProvider {
  readonly id = 'anthropic';
  private readonly client: Anthropic;
  constructor(private readonly config: ProviderConfig) {
    this.client = new Anthropic({ apiKey: config.apiKey ?? '', baseURL: address(config) });
  }
  async listModels(signal?: AbortSignal) {
    const out: string[] = [];
    for await (const m of this.client.models.list({}, { signal })) out.push(m.id);
    return out;
  }
  async complete(r: CompletionRequest) {
    const stream = this.client.messages.stream(
      {
        model: this.config.model,
        max_tokens: r.maxTokens,
        system: r.system,
        messages: [{ role: 'user', content: r.prompt }],
        output_config: { format: { type: 'json_schema', schema: r.schema } },
      },
      { signal: r.signal },
    );
    let chars = 0;
    stream.on('text', (t) => r.onProgress?.((chars += t.length)));
    const message = await stream.finalMessage();
    if (message.stop_reason === 'refusal')
      throw new AiError('Claude declined this request. Try a smaller scope or a different model.');
    if (message.stop_reason === 'max_tokens')
      throw new AiError('The reply was cut off because it was too long. Try a smaller scope.');
    if (message.stop_reason !== 'end_turn')
      throw new AiError(`Claude stopped early (${message.stop_reason}). Try again.`);
    return message.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  }
}

/**
 * The SDKs fall back to environment variables for addresses and account ids. Every client below sets
 * them explicitly, so a request can only go to the destination shown in the preview.
 */
const address = (c: ProviderConfig) => c.baseUrl || PROVIDERS[c.provider].baseUrl;

/** OpenAI, and every service that speaks its chat-completions protocol. */
class OpenAiProvider implements AIProvider {
  readonly id: ProviderId;
  private readonly client: OpenAI;
  constructor(private readonly config: ProviderConfig) {
    this.id = config.provider;
    this.client = new OpenAI({
      apiKey: config.apiKey || 'not-needed',
      baseURL: address(config),
      organization: null,
      project: null,
    });
  }
  async listModels(signal?: AbortSignal) {
    const out: string[] = [];
    for await (const m of this.client.models.list({ signal })) out.push(m.id);
    return out.sort();
  }
  async complete(r: CompletionRequest) {
    const schemaMode = PROVIDERS[this.id].json === 'schema';
    const stream = await this.client.chat.completions.create(
      {
        model: this.config.model,
        stream: true,
        ...(this.id === 'openai'
          ? { max_completion_tokens: r.maxTokens }
          : { max_tokens: Math.min(r.maxTokens, 8000) }),
        messages: [
          { role: 'system', content: r.system },
          { role: 'user', content: r.prompt },
        ],
        response_format: schemaMode
          ? { type: 'json_schema', json_schema: { name: 'reply', schema: r.schema, strict: true } }
          : { type: 'json_object' },
      },
      { signal: r.signal },
    );
    let text = '';
    for await (const chunk of stream) {
      const c = chunk.choices[0];
      text += c?.delta?.content ?? '';
      if (c?.delta?.refusal) throw new AiError('The model declined this request.');
      if (c?.finish_reason === 'length')
        throw new AiError('The reply was cut off because it was too long. Try a smaller scope.');
      if (c?.finish_reason === 'content_filter') throw new AiError('The provider filtered this reply.');
      r.onProgress?.(text.length);
    }
    return text;
  }
}

class GeminiProvider implements AIProvider {
  readonly id = 'gemini';
  private readonly client: GoogleGenAI;
  constructor(private readonly config: ProviderConfig) {
    this.client = new GoogleGenAI({
      vertexai: false,
      apiKey: config.apiKey ?? '',
      httpOptions: { baseUrl: address(config) },
    });
  }
  async listModels(signal?: AbortSignal) {
    const out: string[] = [];
    for await (const m of await this.client.models.list({ config: { ...(signal ? { abortSignal: signal } : {}) } }))
      if (m.name && (!m.supportedActions || m.supportedActions.includes('generateContent')))
        out.push(m.name.replace(/^models\//, ''));
    return out;
  }
  async complete(r: CompletionRequest) {
    const stream = await this.client.models.generateContentStream({
      model: this.config.model,
      contents: r.prompt,
      config: {
        systemInstruction: r.system,
        maxOutputTokens: r.maxTokens,
        responseMimeType: 'application/json',
        responseJsonSchema: r.schema,
        ...(r.signal ? { abortSignal: r.signal } : {}),
      },
    });
    let text = '';
    for await (const chunk of stream) {
      text += chunk.text ?? '';
      const reason = chunk.candidates?.[0]?.finishReason;
      if (reason === 'MAX_TOKENS')
        throw new AiError('The reply was cut off because it was too long. Try a smaller scope.');
      if (reason && reason !== 'STOP') throw new AiError(`Gemini stopped early (${reason}).`);
      r.onProgress?.(text.length);
    }
    return text;
  }
}

export function createProvider(config: ProviderConfig): AIProvider {
  const info = PROVIDERS[config.provider];
  if (info.needsKey && !config.apiKey) throw new AiError(`Add your ${info.name} API key first.`);
  if (config.provider === 'custom' && !config.baseUrl) throw new AiError('Enter the base URL of your endpoint first.');
  if (config.baseUrl) {
    const u = URL.canParse(config.baseUrl) ? new URL(config.baseUrl) : undefined;
    if (!u || (u.protocol !== 'https:' && !isLocalUrl(config.baseUrl)))
      throw new AiError('The base URL must start with https:// (http:// is allowed only for this computer).');
  }
  if (config.provider === 'anthropic') return new ClaudeProvider(config);
  if (config.provider === 'gemini') return new GeminiProvider(config);
  return new OpenAiProvider(config);
}

/** Confirms the key and address by listing models, which costs nothing. */
export async function testConnection(config: ProviderConfig, signal?: AbortSignal): Promise<string> {
  const name = PROVIDERS[config.provider].name;
  try {
    const models = await createProvider(config).listModels(signal);
    if (!config.model) return `Connected to ${name}. ${models.length} models are available; choose one.`;
    if (!models.length || models.includes(config.model)) return `Connected to ${name} with ${config.model}.`;
    // Aliases are valid but unlisted on some services, so this is a warning, not a failure.
    return `Connected to ${name}, but "${config.model}" is not in its model list. It may still work if it is an alias.`;
  } catch (e) {
    throw explain(e, name);
  }
}
export async function listModels(config: ProviderConfig): Promise<string[]> {
  try {
    return await createProvider(config).listModels();
  } catch (e) {
    throw explain(e, PROVIDERS[config.provider].name);
  }
}

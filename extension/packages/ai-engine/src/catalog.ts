import type { ProviderId } from '@unfoldstack/shared';

export interface ProviderInfo {
  name: string;
  /** Empty when the user has to choose: a guessed model name would fail confusingly. */
  model: string;
  baseUrl: string;
  remote: boolean;
  needsKey: boolean;
  /** How the endpoint is asked for JSON. */
  json: 'schema' | 'object';
}
export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  anthropic: {
    name: 'Anthropic Claude',
    model: 'claude-opus-5-6',
    baseUrl: 'https://api.anthropic.com',
    remote: true,
    needsKey: true,
    json: 'schema',
  },
  openai: {
    name: 'OpenAI',
    model: '',
    baseUrl: 'https://api.openai.com/v1',
    remote: true,
    needsKey: true,
    json: 'schema',
  },
  gemini: {
    name: 'Google Gemini',
    model: '',
    baseUrl: 'https://generativelanguage.googleapis.com',
    remote: true,
    needsKey: true,
    json: 'schema',
  },
  groq: {
    name: 'Groq',
    model: '',
    baseUrl: 'https://api.groq.com/openai/v1',
    remote: true,
    needsKey: true,
    json: 'object',
  },
  openrouter: {
    name: 'OpenRouter',
    model: '',
    baseUrl: 'https://openrouter.ai/api/v1',
    remote: true,
    needsKey: true,
    json: 'object',
  },
  ollama: {
    name: 'Ollama (this computer)',
    model: '',
    baseUrl: 'http://localhost:11434/v1',
    remote: false,
    needsKey: false,
    json: 'schema',
  },
  custom: { name: 'OpenAI-compatible endpoint', model: '', baseUrl: '', remote: true, needsKey: false, json: 'object' },
};

export const isLocalUrl = (url: string) => {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
};
export const isRemote = (c: { provider: ProviderId; baseUrl: string }) =>
  !isLocalUrl(c.baseUrl || PROVIDERS[c.provider].baseUrl);

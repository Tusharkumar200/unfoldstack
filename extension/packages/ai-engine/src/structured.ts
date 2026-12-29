import { z } from 'zod';
import { errorMessage } from '@unfoldstack/shared';
import { PROVIDERS } from './catalog';
import { AiError, createProvider, explain, type AIProvider, type ProviderConfig } from './providers';

/** Strict modes need every property required and no extras; Zod's output already closes objects. */
export function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const visit = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(visit);
    if (!v || typeof v !== 'object') return v;
    const o = Object.fromEntries(
      Object.entries(v)
        // Not supported by every provider's constrained decoding. Zod still enforces them afterwards.
        .filter(
          ([k]) =>
            !['$schema', 'minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems', 'default'].includes(k),
        )
        .map(([k, x]) => [k, visit(x)]),
    );
    if (o.type === 'object' && o.properties)
      return { ...o, required: Object.keys(o.properties as object), additionalProperties: false };
    return o;
  };
  return visit(z.toJSONSchema(schema)) as Record<string, unknown>;
}

function parseReply<T>(schema: z.ZodType<T>, text: string): T {
  // Some open models wrap JSON in a code fence even when told not to.
  const body = text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '');
  return schema.parse(JSON.parse(body));
}

/** The system text for this provider. Endpoints without schema support are told the format in words. */
const systemFor = (config: ProviderConfig, system: string, schema: z.ZodType) =>
  PROVIDERS[config.provider].json === 'schema'
    ? system
    : `${system}\n\nReply with one JSON object matching this JSON Schema:\n${JSON.stringify(jsonSchema(schema))}`;

/** Everything `generate` will send, for the user to read first. */
export function previewText(config: ProviderConfig, o: { system: string; prompt: string; schema: z.ZodType }): string {
  const text = `${systemFor(config, o.system, o.schema)}\n\n${o.prompt}`;
  return PROVIDERS[config.provider].json === 'schema'
    ? `${text}\n\nRequired reply format, sent as a request setting:\n${JSON.stringify(jsonSchema(o.schema))}`
    : text;
}

export interface GenerateOptions<T> {
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  maxTokens?: number;
  signal?: AbortSignal;
  onProgress?: (chars: number) => void;
  /** For tests. */
  provider?: AIProvider;
}

/** Asks for JSON, validates it, and gives the model one chance to correct an invalid reply. */
export async function generate<T>(config: ProviderConfig, o: GenerateOptions<T>): Promise<T> {
  const name = PROVIDERS[config.provider].name;
  if (!config.model) throw new AiError('Choose a model in AI provider settings first.');
  try {
    const provider = o.provider ?? createProvider(config);
    const ask = (prompt: string) =>
      provider.complete({
        system: systemFor(config, o.system, o.schema),
        prompt,
        schema: jsonSchema(o.schema),
        maxTokens: o.maxTokens ?? 32000,
        ...(o.signal ? { signal: o.signal } : {}),
        ...(o.onProgress ? { onProgress: o.onProgress } : {}),
      });
    const first = await ask(o.prompt);
    try {
      return parseReply(o.schema, first);
    } catch (e) {
      const problem = errorMessage(e).slice(0, 1500);
      const second = await ask(
        `${o.prompt}\n\nYour previous reply did not match the required format: ${problem}\nReply again with corrected JSON only.`,
      );
      try {
        return parseReply(o.schema, second);
      } catch {
        throw new AiError(`${name} did not return a usable answer after two attempts, so nothing was changed.`);
      }
    }
  } catch (e) {
    throw explain(e, name);
  }
}

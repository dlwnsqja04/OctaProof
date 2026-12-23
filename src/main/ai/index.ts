import type { ProviderId } from '../../shared/providers.ts';
import { AnthropicClient } from './anthropic.ts';
import type { AiClient, ClientOptions } from './client.ts';
import { GeminiClient } from './gemini.ts';
import { OpenAiClient } from './openai.ts';

export function createClient(provider: ProviderId, options: ClientOptions): AiClient {
  if (provider === 'openai') return new OpenAiClient(options);
  return provider === 'gemini' ? new GeminiClient(options) : new AnthropicClient(options);
}

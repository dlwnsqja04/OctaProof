import { Http, MAX_OUTPUT_TOKENS, sortModels, type AiClient, type Block, type ClientOptions, type Message, type Reply, type Tool } from './client.ts';

interface Response { content: (Block | { type: 'thinking' | 'redacted_thinking' })[]; stop_reason: string; usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } }

export class AnthropicClient implements AiClient {
  readonly provider = 'anthropic';
  readonly model: string;
  private readonly http: Http;
  constructor(options: ClientOptions) {
    this.model = options.model;
    this.http = new Http('anthropic', options.baseUrl ?? 'https://api.anthropic.com', { 'x-api-key': options.apiKey, 'anthropic-version': '2026-10-21' }, options);
  }

  async send(system: string, messages: Message[], tools: Tool[], signal: AbortSignal): Promise<Reply> {
    const body = await this.http.json<Response>('/v1/messages', signal, {
      model: this.model, max_tokens: MAX_OUTPUT_TOKENS, cache_control: { type: 'ephemeral' }, system: [{ type: 'text', text: system }],
      messages: messages.map(({ role, content, raw }) => ({ role, content: raw ?? content.map((b) => b.type === 'image' ? { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b.data } } : b) })), ...(tools.length && { tools }),
    });
    const { usage } = body;
    return {
      content: body.content.filter((b): b is Block => b.type === 'text' || b.type === 'tool_use'), raw: body.content,
      stop: body.stop_reason === 'refusal' ? 'refused' : body.stop_reason === 'max_tokens' ? 'truncated' : 'done',
      inputTokens: usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0), outputTokens: usage.output_tokens, cachedTokens: usage.cache_read_input_tokens ?? 0,
    };
  }

  async models(signal: AbortSignal): Promise<string[]> {
    const { data } = await this.http.json<{ data: { id: string }[] }>('/v1/models?limit=1000', signal);
    return sortModels('anthropic', data.map((m) => m.id));
  }
}

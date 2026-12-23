import { Http, MAX_OUTPUT_TOKENS, sortModels, type AiClient, type Block, type ClientOptions, type Message, type Reply, type Tool } from './client.ts';

type Item = { type: 'function_call'; call_id: string; name: string; arguments: string } | { type: 'message'; content: { type: string; text?: string }[] } | { type: 'reasoning' };
interface Response { status: string; incomplete_details?: { reason?: string } | null; output: Item[]; usage?: { input_tokens_details?: { cached_tokens?: number }; input_tokens: number; output_tokens: number } }

/** Responses API를 쓴다. store: false로 보내 대화 내용을 OpenAI에 보관하지 않게 한다. */
export class OpenAiClient implements AiClient {
  readonly provider = 'openai';
  readonly model: string;
  private readonly http: Http;
  constructor(options: ClientOptions) {
    this.model = options.model;
    this.http = new Http('openai', options.baseUrl ?? 'https://api.openai.com', { authorization: `Bearer ${options.apiKey}` }, options);
  }

  async send(system: string, messages: Message[], tools: Tool[], signal: AbortSignal): Promise<Reply> {
    const body = await this.http.json<Response>('/v1/responses', signal, {
      model: this.model, instructions: system, input: messages.flatMap(toItems), store: false, include: ['reasoning.encrypted_content'], max_output_tokens: MAX_OUTPUT_TOKENS,
      // 선택 항목이 있는 도구라서 strict를 끈다.
      ...(tools.length && { tools: tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: { properties: {}, ...t.input_schema }, strict: false })) }),
    });
    const usage = { inputTokens: body.usage?.input_tokens ?? 0, outputTokens: body.usage?.output_tokens ?? 0, cachedTokens: body.usage?.input_tokens_details?.cached_tokens ?? 0 };
    const refused = body.incomplete_details?.reason === 'content_filter' || body.output.some((i) => i.type === 'message' && i.content.some((c) => c.type === 'refusal'));
    if (refused) return { content: [], raw: undefined, stop: 'refused', ...usage };
    const content = body.status === 'incomplete' ? null : parse(body.output);
    // 잘린 응답은 짝이 맞지 않는 호출이 섞일 수 있으므로 기록에 남기지 않고 다시 요청한다.
    if (!content) return { content: [], raw: undefined, stop: 'truncated', ...usage };
    return { content, raw: body.output, stop: 'done', ...usage };
  }

  async models(signal: AbortSignal): Promise<string[]> {
    const { data } = await this.http.json<{ data: { id: string }[] }>('/v1/models', signal);
    return sortModels('openai', data.map((m) => m.id).filter((id) => /^gpt-([5-9]|\d{2,})/.test(id) && !/image|audio|realtime|transcribe|tts|search|chat|live|translate|healthcare|\d{4}-\d{2}-\d{2}/.test(id)));
  }
}

function toItems(message: Message): unknown[] {
  if (message.raw) return message.raw as unknown[];
  return message.content.flatMap((block): unknown[] => {
    if (block.type === 'tool_result') return [{ type: 'function_call_output', call_id: block.tool_use_id, output: block.is_error ? `오류: ${block.content}` : block.content }];
    if (block.type === 'image') return [{ role: 'user', content: [{ type: 'input_image', image_url: `data:image/jpeg;base64,${block.data}`, detail: 'high' }] }];
    return block.type === 'text' ? [{ role: message.role, content: block.text }] : [];
  });
}

function parse(output: Item[]): Block[] | null {
  const content: Block[] = [];
  for (const item of output) {
    if (item.type === 'function_call') {
      try { content.push({ type: 'tool_use', id: item.call_id, name: item.name, input: JSON.parse(item.arguments || '{}') as Record<string, unknown> }); } catch { return null; }
    } else if (item.type === 'message') content.push(...item.content.filter((c) => c.text).map((c) => ({ type: 'text' as const, text: c.text! })));
  }
  return content;
}

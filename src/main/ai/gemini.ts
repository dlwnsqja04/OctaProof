import { Http, MAX_OUTPUT_TOKENS, sortModels, type AiClient, type Block, type ClientOptions, type Message, type Reply, type Tool } from './client.ts';

interface Part { text?: string; thought?: boolean; thoughtSignature?: string; functionCall?: { id?: string; name: string; args?: Record<string, unknown> } }
interface Response {
  candidates?: { content?: { role?: string; parts?: Part[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string };
  usageMetadata?: { cachedContentTokenCount?: number; promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}
interface ModelPage { models?: { name: string; supportedGenerationMethods?: string[] }[]; nextPageToken?: string }

const BLOCKED = /SAFETY|RECITATION|BLOCKLIST|PROHIBITED_CONTENT|SPII/;
/** Gemini가 번호를 주지 않은 호출에 붙이는 번호. 응답할 때는 빼고 보낸다. */
const LOCAL = 'local-';

/** generateContent는 대화를 서버에 저장하지 않아 이 앱에 맞다. */
export class GeminiClient implements AiClient {
  readonly provider = 'gemini';
  readonly model: string;
  private readonly http: Http;
  private calls = 0;
  constructor(options: ClientOptions) {
    this.model = options.model;
    this.http = new Http('gemini', options.baseUrl ?? 'https://generativelanguage.googleapis.com', { 'x-goog-api-key': options.apiKey }, options);
  }

  async send(system: string, messages: Message[], tools: Tool[], signal: AbortSignal): Promise<Reply> {
    const names = new Map(messages.flatMap((m) => m.content).flatMap((b) => b.type === 'tool_use' ? [[b.id, b.name] as const] : []));
    const body = await this.http.json<Response>(`/v1beta/models/${encodeURIComponent(this.model)}:generateContent`, signal, {
      systemInstruction: { parts: [{ text: system }] }, contents: messages.map((m) => toContent(m, names)), generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS },
      ...(tools.length && { tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: { properties: {}, ...t.input_schema } })) }] }),
    });
    const { cachedContentTokenCount = 0, promptTokenCount = 0, candidatesTokenCount = 0, thoughtsTokenCount = 0 } = body.usageMetadata ?? {};
    const usage = { inputTokens: promptTokenCount, outputTokens: candidatesTokenCount + thoughtsTokenCount, cachedTokens: cachedContentTokenCount };
    const candidate = body.candidates?.[0];
    if (body.promptFeedback?.blockReason || BLOCKED.test(candidate?.finishReason ?? '')) return { content: [], raw: undefined, stop: 'refused', ...usage };
    const parts = candidate?.content?.parts ?? [];
    if (!candidate || !parts.length || (candidate.finishReason && candidate.finishReason !== 'STOP')) return { content: [], raw: undefined, stop: 'truncated', ...usage };
    const content = parts.flatMap((part): Block[] => {
      if (part.functionCall) return [{ type: 'tool_use', id: part.functionCall.id ?? `${LOCAL}${++this.calls}`, name: part.functionCall.name, input: part.functionCall.args ?? {} }];
      return part.text && !part.thought ? [{ type: 'text', text: part.text }] : [];
    });
    return { content, raw: { role: 'model', parts }, stop: 'done', ...usage };
  }

  async models(signal: AbortSignal): Promise<string[]> {
    const found: string[] = [];
    let token = '';
    do {
      const page = await this.http.json<ModelPage>(`/v1beta/models?pageSize=1000${token && `&pageToken=${encodeURIComponent(token)}`}`, signal);
      found.push(...(page.models ?? []).filter((m) => m.supportedGenerationMethods?.includes('generateContent') ?? true).map((m) => m.name.replace(/^models\//, '')));
      token = page.nextPageToken ?? '';
    } while (token);
    return sortModels('gemini', found.filter((id) => /^gemini-([3-9]|\d{2,})/.test(id) && !/image|audio|tts|live|embedding|computer-use|robotics|translate/.test(id)));
  }
}

function toContent(message: Message, names: Map<string, string>): unknown {
  if (message.raw) return message.raw;
  return { role: message.role === 'assistant' ? 'model' : 'user', parts: message.content.flatMap((block): unknown[] => {
    if (block.type === 'text') return [{ text: block.text }];
    if (block.type === 'image') return [{ inlineData: { mimeType: 'image/jpeg', data: block.data } }];
    if (block.type !== 'tool_result') return [];
    return [{ functionResponse: { ...(!block.tool_use_id.startsWith(LOCAL) && { id: block.tool_use_id }), name: names.get(block.tool_use_id) ?? '', response: block.is_error ? { error: block.content } : { result: block.content } } }];
  }) };
}

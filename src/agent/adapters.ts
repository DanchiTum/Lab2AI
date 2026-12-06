import {
  fromChatUsage,
  fromMessagesUsage,
  type ChatUsage,
  type MessagesUsage,
} from '../cost';
import type { Message, Model, ToolCall } from './agent-loop';
import type { AgentTool } from './tools';

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface AdapterOptions {
  readonly url: string;
  readonly model: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly fetch?: Fetch;
}

async function postJson(options: AdapterOptions, body: unknown): Promise<unknown> {
  const send = options.fetch ?? fetch;
  const response = await send(options.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...options.headers },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const text = (await response.text()).slice(0, 500);
    throw new Error(`${options.url} -> HTTP ${response.status}: ${text}`);
  }
  return response.json();
}

interface MessagesBlock {
  readonly type: string;
  readonly text?: string;
  readonly id?: string;
  readonly name?: string;
  readonly input?: unknown;
  readonly [key: string]: unknown;
}

interface MessagesResponse {
  readonly content: unknown;
  readonly usage: MessagesUsage;
}

function parseMessagesBlocks(content: unknown): readonly MessagesBlock[] {
  if (!Array.isArray(content)) {
    throw new Error('Відповідь Messages не містить масив content-блоків');
  }
  return content.filter((block): block is MessagesBlock => (
    block !== null
    && typeof block === 'object'
    && typeof (block as { readonly type?: unknown }).type === 'string'
  ));
}

function toMessagesParam(message: Message): object {
  switch (message.role) {
    case 'user':
      return { role: 'user', content: message.text };
    case 'assistant':
      return {
        role: 'assistant',
        content: [
          ...(message.text !== '' || message.calls.length === 0
            ? [{ type: 'text', text: message.text || '(порожньо)' }]
            : []),
          ...message.calls.map((call) => call.raw ?? {
            type: 'tool_use',
            id: call.id,
            name: call.name,
            input: call.input,
          }),
        ],
      };
    case 'tool':
      return {
        role: 'user',
        content: message.results.map((result) => ({
          type: 'tool_result',
          tool_use_id: result.call.id,
          content: result.content,
          is_error: result.outcome !== 'ok',
        })),
      };
  }
}

export function messagesModel(
  options: AdapterOptions & { readonly maxTokens?: number },
): Model {
  return async (system, messages, tools) => {
    const body = {
      model: options.model,
      max_tokens: options.maxTokens ?? 2048,
      system,
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.jsonSchema,
      })),
      messages: messages.map(toMessagesParam),
    };
    const data = (await postJson(options, body)) as MessagesResponse;
    const blocks = parseMessagesBlocks(data.content);
    const calls: ToolCall[] = blocks
      .filter((block) => block.type === 'tool_use')
      .map((block) => ({
        id: block.id ?? '',
        name: block.name ?? '',
        input: block.input,
        raw: block,
      }));
    const text = blocks
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('');
    return { text, calls, usage: fromMessagesUsage(data.usage) };
  };
}

interface ChatToolCall {
  readonly id?: string;
  readonly type?: string;
  readonly function: { readonly name: string; readonly arguments: string };
  readonly [key: string]: unknown;
}

interface ChatResponse {
  readonly choices: readonly [{
    readonly message: {
      readonly content?: string | null;
      readonly tool_calls?: readonly ChatToolCall[];
      readonly [key: string]: unknown;
    };
  }, ...unknown[]];
  readonly usage: ChatUsage;
}

function parseArguments(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function toChatMessages(message: Message): object[] {
  switch (message.role) {
    case 'user':
      return [{ role: 'user', content: message.text }];
    case 'assistant':
      if (message.calls.length === 0) {
        return [{ role: 'assistant', content: message.text }];
      }
      return [{
        role: 'assistant',
        content: message.text === '' ? null : message.text,
        tool_calls: message.calls.map((call) => call.raw ?? {
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: JSON.stringify(call.input) },
        }),
      }];
    case 'tool':
      return message.results.map((result) => ({
        role: 'tool',
        tool_call_id: result.call.id,
        content: result.outcome === 'ok'
          ? result.content
          : `ПОМИЛКА (${result.outcome}): ${result.content}`,
      }));
  }
}

export function chatCompletionsModel(options: AdapterOptions): Model {
  return async (system, messages, tools) => {
    const body = {
      model: options.model,
      messages: [{ role: 'system', content: system }, ...messages.flatMap(toChatMessages)],
      ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
      ...(options.maxTokens === undefined ? {} : { max_tokens: options.maxTokens }),
      ...(tools.length === 0 ? {} : {
        tools: tools.map((tool) => ({
          type: 'function',
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.jsonSchema,
          },
        })),
      }),
    };
    const data = (await postJson(options, body)) as ChatResponse;
    const message = data.choices[0]?.message;
    if (message === undefined) {
      throw new Error('Відповідь без choices[0].message');
    }
    const calls: ToolCall[] = (message.tool_calls ?? []).map((call, index) => {
      const id = call.id ?? `call_${index}`;
      return {
        id,
        name: call.function.name,
        input: parseArguments(call.function.arguments),
        raw: { ...call, id },
      };
    });
    return {
      text: message.content ?? '',
      calls,
      usage: fromChatUsage(data.usage),
    };
  };
}

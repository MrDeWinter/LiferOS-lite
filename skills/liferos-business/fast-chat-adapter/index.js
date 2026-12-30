// LiferOS's fast chat adapter for The Business (Paperclip), loaded as an external adapter.
// LiferOS installs it (vite-plugins/careerCoach.mjs) when the journal companion is set up.
//
// The Business reloads an adapter by importing this file again with "?t=…"; server.js is imported with the same
// stamp, so a reload takes its new code too (a plain import would keep the first copy until a restart).
const { execute, testEnvironment } = await import(`./server.js${new URL(import.meta.url).search}`);

export const type = 'liferos_fast_chat';
export const label = 'Fast chat (OpenRouter)';

/** Fast models first: a turn should feel live. */
export const models = [
  { id: 'anthropic/claude-haiku-5.5', label: 'Claude Haiku 5.5 (fast)' },
  { id: 'google/gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (fast)' },
  { id: 'openai/gpt-5.4-mini', label: 'GPT-5.4 mini' },
  { id: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5 (deeper, slower)' },
];

export const agentConfigurationDoc = `# liferos_fast_chat configuration

Adapter: liferos_fast_chat (LiferOS)

Use when: an agent talks with a person and each answer should come in about a second (LiferOS's journal companion).
Don't use when: the agent needs tools, files or a workspace; each turn is one model call with the conversation and the agent's instructions, nothing else.

Core fields:
- model (string): an OpenRouter model id. Default: anthropic/claude-haiku-5.5
- The agent's instructions (AGENTS.md in its Instructions) are what it is and how it answers; instructions (string) is used when there's no file
- temperature (number, optional): default 0.7
- maxTokens (number, optional): the longest answer, default 600
- historyMessages (number, optional): earlier messages it reads, default 40
- taskMode (boolean, optional): answers a task with nothing said on it yet (LiferOS's Food reader): the task's words and its pictures (attachments) go to the model once, the answer is posted on the task and the task closed
- env.OPENROUTER_API_KEY (secret): the OpenRouter key, kept in The Business's secrets
- baseUrl (string, optional): an OpenAI-compatible API instead of OpenRouter's
`;

export function createServerAdapter() {
  return {
    type,
    label,
    execute,
    testEnvironment,
    models,
    agentConfigurationDoc,
    // A run key, to read the conversation it answers.
    supportsLocalAgentJwt: true,
    // Its instructions are an AGENTS.md people can edit in The Business; read on each turn.
    supportsInstructionsBundle: true,
    instructionsPathKey: 'instructionsFilePath',
  };
}

# LiferOS skills for The Business

Skills LiferOS writes for The Business (its Paperclip AI workforce). `vite-plugins/careerCoach.mjs` keeps them installed in every active organization while LiferOS runs:

| Skill | Given to | What it's for |
|---|---|---|
| `liferos-guide/` | The organization's lead agent (its CEO, e.g. "The Director") | Knows what LiferOS already has, what can be connected today and how, and asks the person which parts of LiferOS the organization should help with. Stops agents from rebuilding LiferOS's tools as files. |
| `skills/career-ops/liferos/career-coach/` | The Career coach | Job-search help in the CRM, with career-ops' methods (see `skills/career-ops/LIFEROS.md`). |
| `mail-assistant/` | The Mail assistant | Sorts new emails in LiferOS Mail (needs a reply, newsletters, notifications, spam) and points out possible leads; LiferOS does only the moves the person allowed (`src/lib/mail/assistant.ts`). |

To take a skill away from an agent, remove it in The Business (Agents → the agent → Skills). LiferOS only adds the guide to an organization's lead agent once; it won't add it again after that.

## The journal companion

The Temple's journal companion talks with a person by voice, so each answer has to come in about a second. A Business agent on a command-line tool takes far longer, so the companion runs on LiferOS's own adapter:

| Folder | What it is |
|---|---|
| `fast-chat-adapter/` | The `liferos_fast_chat` adapter, installed into The Business as an external adapter (Adapters, from this folder). Each turn is one streamed call to a fast model through OpenRouter: it reads the conversation, answers, and The Business posts the answer and counts its cost in the agent's budget. No tools, files or workspace. The OpenRouter key is a secret in The Business, never in the agent's settings. |
| `journal-companion/AGENTS.md` | The companion's instructions, given to the agent when LiferOS adds it (Settings → The Temple). They're the agent's own afterwards: edit them in The Business (the agent → Instructions); LiferOS sends what each conversation needs (the brief) with its first message. |

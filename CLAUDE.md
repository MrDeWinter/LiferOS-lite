# CLAUDE.md - working on LiferOS

LiferOS is a private operating system for life, work and learning: a React app (`src/`) with its own local server parts (`vite-plugins/`), a website edition, a Windows desktop app and an Android app. [README.md](README.md) says what it does and how to set it up.

**Before changing a part, read its entry in [docs/engineering-notes.md](docs/engineering-notes.md).** It holds the rules, the files they live in and the traps already met. This file is only what applies everywhere.

## The map

| Where | What |
|---|---|
| `src/components/wings/` | One file per wing: Workspace, Temple, Academy, Intelligence (Odin), Company, Automation |
| `src/lib/` | The logic, kept out of the screens. Rules are pure modules: `temple/`, `games/`, `training/`, `food/`, `crm/`, `jobs/`, `mail/`, `calendar/`, `worlds/`, `social/` |
| `src/lib/connector/` | What AI agents may see and do in LiferOS (areas, tools, limits) |
| `src/lib/companion/` | What the phone asks and how LiferOS answers |
| `vite-plugins/serverPlugins.mjs` | The one list of server parts, used by `npm run dev` and the desktop app. Add new ones there |
| `netlify/functions/` | The website's few functions, on the same modules as the desktop's |
| `supabase/migrations/` | The online database. Privacy is row-level security, here and nowhere else |
| `core/`, `skills/career-ops` | Fetched by `npm run forks`, not part of this repository |

**Two editions, one codebase:** `isWebEdition` (`src/lib/edition.ts`) is the website. Odin, Automation and The Company need the desktop app, so nothing in the website's startup may import them (or `cesium`).

## Rules that apply everywhere

1. **Private until shared.** Everything a person makes is theirs alone until they share it. A new table needs row-level security and a case in `npm run test:db`.
2. **Keys stay on the device**, or in the account only sealed with the person's password (`src/lib/vault/`). No answer to an agent, no log and no error may carry one.
3. **AI goes through The Business**, with what's sent said on the screen, and LiferOS still works without it.
4. **Temple points come only from fixed rules**, each under its own key so it counts once. Never from AI, never from a button that only says so.
5. **Every open window follows.** A change shows in every LiferOS window without a refresh. Test new live features with two windows.
6. **Plain words** on the screen. No jargon, no codes, no raw errors: say what happened and what to do.
7. **Never guess at stale data; ask the person.** Never draw a list that couldn't be opened as if it were empty.
8. **Dates, weeks and money** go through `src/lib/region.ts`. Never hard-code Monday, a date order or a currency.
9. **Confirmations** use `confirmAction` (`src/lib/confirm.ts`), never `window.confirm`, `alert` or `prompt`.
10. **No visible windows** from background services: start them through `vite-plugins/background.mjs`.
11. **Only this computer reaches LiferOS.** Other devices reach only the paths in `PHONE_PATHS`. Never open more.
12. **Never compare rows read back from the database as JSON text:** use `stableJson` (`src/lib/jsonText.ts`).

## Look and motion

- Apple's Human Interface Guidelines in LiferOS's own colours; the tokens are in `src/index.css`. New UI matches what's next to it.
- Liquid Glass (`.glass`, `.menu-surface`) is for navigation, never for content. The Temple and Odin have their own skins.
- Motion is GSAP through `src/lib/motion.ts`: brief, with a purpose, and off with Reduce Motion. Nothing moves while LiferOS is idle.
- Icons are Lucide. Colours never carry meaning alone.
- CSS resets belong in `@layer base`; an unlayered one beats every Tailwind utility.

## Code

- TypeScript is strict; every domain object has its type.
- Don't run a formatter over the repository, and keep each file's line endings.
- Comments say why, not what.
- New dependencies must allow use in an MIT project. Say where anything adapted comes from, in the file and under Settings → Skills & tools.
- Changing a file in `core/` or `skills/career-ops` means updating its patch in `forks/` (from that folder: `git add -A`, then `git diff --cached --binary <commit in forks.json>`).

## Checking your work

- `npx tsc --noEmit`, then the tests for the part you changed ([tests/README.md](tests/README.md) lists them).
- Rule tests (`test:temple`, `test:games`, `test:worlds`, `test:jobs`, `test:db`…) need nothing running. Browser tests use Chrome and stand-ins.
- Tests never use a real account, a real person's profile or `~/.liferos`.
- `npm run build:web` also checks the result for keys and secrets.

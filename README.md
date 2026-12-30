# LiferOS lite

A private operating system for your life: work, learning, health and what's going on in the world, in one place, on your own computer.

LiferOS runs on Windows as a desktop app, in the browser as a website you host yourself, and on Android as **LiferCompanion**. It works by itself on one computer with nothing online. If you connect your own [Supabase](https://supabase.com) project, up to 20 people can sign in, share what they choose, and have their data on every device.

## What's in it

| Wing | What you do there |
|---|---|
| **Workspace** | Pages, sheets and slides, boards, a CRM with job search and CVs, Mail, a Calendar, Social posts, and Worlds for building story worlds |
| **The Temple** | Your life as a character sheet: habits, quests, goals, journal, training, runs and rides, food, sleep and energy. Points come only from fixed rules, never from AI |
| **The Academy** | Flashcards, your learning over time, and two games driven by what you really do: the Boss Raid and the Foot Race, alone or together |
| **Odin** | A live 3D globe with flights, ships, satellites, world events, markets and forecasts, which you can also talk to |
| **The Company** | Your AI agents ("The Business"), with organizations, tasks, budgets and approvals |
| **Automation** | A visual flow builder with hundreds of connectors |

Odin, Automation and The Company need the desktop app (or `npm run dev`). The rest also works on the website and the phone.

AI is optional. What an agent may see and do is chosen by you, area by area, and anything that reaches other people can wait for your yes.

## Getting started

You need Windows 10 or 11, [Git](https://git-scm.com) (with Git Bash) and [Node.js 24](https://nodejs.org) (24.14 or newer). LiferOS is built and tested on Windows only.

```bash
npm run forks                              # fetches the projects LiferOS is built on (see below)
npm ci --prefix core/gods-eye-view         # Odin; nothing builds without it
npm ci
npm run dev                                # http://localhost:5175
```

That's enough for everything except the two parts below, which you can add at any time.

**The Company** (AI agents):

```bash
cd core/paperclip
corepack pnpm@9.15.4 install
PATH="$(pwd)/.liferos-bin:$PATH" pnpm --filter @paperclipai/plugin-sdk build   # in Git Bash
```

**Automation**:

```bash
npm install -g bun deno
cd core/activepieces
bun install
```

Each folder's `LIFEROS.md` has the details and the pitfalls. To use LiferOS as a desktop app from this folder, stop `npm run dev` and run `npm run desktop`.

Keys for outside services (Google Maps, OpenRouter, GIPHY and so on) are typed in LiferOS, under Settings → Keys & connections, or in Odin. They stay on your device, unless you choose to keep them in your account, sealed with your password.

### Putting it online, on your phone, and in an installer

[docs/going-live.md](docs/going-live.md) goes through it step by step: the Supabase project, the website on Netlify, the Windows installer and LiferCompanion.

## How the code is laid out

| Folder | What it holds |
|---|---|
| `src/` | LiferOS itself (React, TypeScript) |
| `vite-plugins/` | The server parts: mail, WhatsApp, phones, AI connections, background services |
| `desktop/` | The Windows app (Electron) |
| `netlify/` | The website's functions, using the same modules as the desktop's |
| `apps/relay/` | LiferCompanion (Kotlin, Jetpack Compose) |
| `supabase/` | The online database: migrations, and the tests of who may see what |
| `skills/` | What agents know about LiferOS, and Odin's forecasting |
| `forks/` | LiferOS's changes to the projects it's built on |
| `tests/` | [Tests](tests/README.md), all with stand-ins: none needs a real account |

[CLAUDE.md](CLAUDE.md) is the short guide for contributors and coding agents. [docs/engineering-notes.md](docs/engineering-notes.md) explains how each part works and why.

### The projects LiferOS is built on

They aren't copied into this repository. `npm run forks` downloads each from its own home at the exact version in [forks/forks.json](forks/forks.json) and applies LiferOS's changes, which are plain patches in `forks/`.

| Project | Used for | Licence |
|---|---|---|
| [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view) | Odin | MIT; its data has other terms (below) |
| [Paperclip](https://github.com/paperclipai/paperclip) | The Company | MIT |
| [Activepieces](https://github.com/activepieces/activepieces) | Automation | MIT, except its `ee` folders, which LiferOS doesn't use |
| [career-ops](https://github.com/career-ops-hq/career-ops) | The job search's Career coach | MIT |

## Licences

LiferOS's own code, pictures, music and sounds are under the [MIT licence](LICENSE). Some of what it shows or downloads isn't, and keeps its own terms:

- **Exercise data by RepDB ([repdb.co](https://repdb.co))**, under RepDB's own licence. It isn't in this repository: LiferOS downloads it when you first open the exercise library. Keep the credit if you build on LiferOS.
- **Not for commercial use:** two sets of Odin's data. The submarine cables are TeleGeography's (CC BY-NC-SA 3.0), and the Bhote Koshi satellite pictures, also in `public/events/`, are CC BY-NC 4.0. Take them out before using LiferOS commercially. God's Eye View's `DATA_SOURCES.md` lists the terms of all its data.
- **3D models** in `public/models/` are CC BY 4.0, credited in [their README](public/models/README.md). The raven is LiferOS's own.
- **Maps and places** are © OpenStreetMap contributors (ODbL), with map tiles from OpenFreeMap.
- **The muscle map's drawings** are from [MuscleMap](https://github.com/Jsplice/MuscleMap) (MIT).
- **WhatsApp** uses [Baileys](https://github.com/WhiskeySockets/Baileys) (MIT), whose `libsignal` dependency is GPL-3.0. **Odin's spoken voice** uses kokoro-js, whose phonemizer wraps eSpeak NG (GPL-3.0). Both are installed from npm and never copied in; if you hand out an installer you built, their terms apply to that installer.

LiferOS isn't affiliated with WhatsApp, Google, Meta or any other service it connects to. Linking WhatsApp this way isn't an official WhatsApp feature.

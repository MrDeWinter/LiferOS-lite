# Social: what Mixpost and GrowChief do, and what LiferOS does about it

This is the clean-room record for LiferOS's Social tool (Workspace → Social). It says **what the two products do**, as observed in their public source, and **what LiferOS builds**. It holds no code, table layouts, class names or wording from either product. LiferOS's Social is written from this page, not from their files.

| Product | Read at | Licence | What it is |
|---|---|---|---|
| [Mixpost Lite](https://github.com/inovector/mixpost) | `df57648` (2026-03-16) | MIT | Scheduling and publishing posts to social accounts |
| [GrowChief](https://github.com/growchief/growchief) | `abb1e37` (2025-10-13) | AGPL-3.0 | Outreach sequences to leads, run by browser automation |

GrowChief's licence is the reason for the clean-room rule: AGPL code can't go into LiferOS's MIT release. Mixpost is MIT, but the same rule holds for it: none of either product's code is included. How this was checked is at the end.

How they were read: both are complete source repositories, so the files were read directly (the REA skill says to use ordinary tools for these, and its binary and runtime tools have nothing to open). Evidence below names the file area each finding came from.

---

## 1. Mixpost: publishing

### What it does (observed)

**Accounts.** A person connects social accounts (X, Facebook pages and groups, Mastodon). Each has a name, a handle, a picture, the provider and the provider's own id, and a stored access token. An account can be marked as no longer authorised, and a provider can be switched off for everyone (its "service" holds the app keys the provider needs). Some providers need a second step after sign-in, picking which page or group to manage. *(Evidence: the accounts and services tables; `AccountsController`, `AccountEntitiesController`, `ServicesController`.)*

**Posts.** A post has a status (draft, scheduled, published, failed) and a separate processing state (pending, processing, processed), a scheduled time stored in UTC and shown in the person's chosen time zone, and a published time. It targets one or more accounts. Its content is kept as *versions*: one original, plus an optional version for each account, so the same post can read differently on each network. A version's content is a list of parts (the first is the post; later ones are the follow-ups of a thread), each with text and media. Tags (a name and a colour) can be put on a post. A post can be duplicated, deleted singly or several at once, and soft-deleted. *(Evidence: posts, post versions, post-account link and tags tables; `PostsController`, `DuplicatePostController`, `DeletePostsController`; `PostFormRequest` limits text per part.)*

**Per-network rules.** Every provider declares what it accepts: a minimum and maximum text length, how many photos, videos and GIFs, whether they can be mixed, whether media or text is enough on its own, and whether the same content can go to several of that network's accounts at once. The editor checks a post against these and shows the problems per account; X has the strictest settings (280 characters, one video, no mixing, and no simultaneous posting to several X accounts). *(Evidence: the post-configuration support class, each provider's `postConfigs`, the options in the package config.)*

**The schedule.** A once-a-minute scan finds posts that are scheduled, not yet being processed, and due. Each one is marked as processing and one publish job per target account goes to a queue. A post with any account that failed ends as failed; otherwise published. Per-account results record the provider's post id and any errors. *(Evidence: `RunScheduledPosts`, `PublishPost`, `AccountPublishPost`, `AccountPublishPostJob`.)*

**Care when publishing.** A job does nothing if the post is already in history. It records an error and stops when the provider is switched off or the account's token is no longer valid. If a rate limit is active for the account it waits and tries again; if the provider says the rate limit was exceeded it remembers until when and retries then; if the provider says the token is bad it marks the account unauthorised. Text is cleaned from the editor's HTML to plain text before sending. Tokens that are about to expire (ten minutes ahead) are renewed. *(Evidence: `AccountPublishPostJob`, `SocialProvider` token helpers, `PostContentParser`.)*

**The calendar.** A month or week view of posts by date, with the week starting on Sunday or Monday by the person's setting. New posts can start from a day or time on the calendar. *(Evidence: `CalendarController`, the Calendar components, the settings.)*

**Posts list.** Filter by keyword, status, tags and accounts; newest first; 20 to a page; a banner when any post has failed. *(Evidence: `PostsController`, the post filters.)*

**Media library.** Uploads of images, GIFs and videos with size limits (5 MB, 15 MB, 200 MB) and an allowed-types list; thumbnails; stock photos (Unsplash) and GIFs (Tenor) searchable inside; downloading an external picture into the library. *(Evidence: media controllers, the package config.)*

**Previews.** A per-network mock of how the post will look. *(Evidence: PostPreview components.)*

**Reports.** For each account, audience size over 7, 30 or 90 days, and posts imported back from the network with their numbers; Facebook pages also have their own insight series. Old imported data is deleted after 95 days. *(Evidence: the Report classes, the import jobs, `DeleteOldData`.)*

**Settings.** Time zone, 12 or 24 hour clock, week start, which accounts are pre-selected on new posts, an admin email. System status and logs are shown. *(Evidence: `Settings`, the System controllers.)*

**What the paid version holds back** (visible only as upgrade prompts in the Lite code): post templates, dynamic variables, hashtag groups, a queue of posting slots, follow-up comments on high performers, workspaces and team roles, more networks, and more analytics. They are named in the project's own description, so LiferOS treats them as wanted features and designs them from their purpose, not from anything in the product.

### What LiferOS builds

Kept from the idea: accounts per network; one post, many accounts; per-account versions; threads; tags; per-network checks before anything can be scheduled; a schedule that publishes at the time; per-account results and plain reasons for failures; the calendar and the posts list with filters; duplicate; the media library; later, reports.

Different on purpose:

- **Where it runs.** No server queue. Like the CRM's campaigns, the publisher runs in the sender's open LiferOS (`useCampaignRunner`'s pattern) with one leader window per person. Provider calls go through LiferOS's own relay, because networks refuse browser calls.
- **Secrets.** Account tokens stay on the device, per person, like mailboxes. They are never online and never in an agent's answer.
- **Late posts.** If LiferOS wasn't open at the time, a post more than a few hours late is *not* published by surprise: it becomes "Missed" and waits for a decision (publish now, move, or leave).
- **Retries.** A rate limit or a network error is retried with a growing wait, three times; a bad token stops at once and says the account needs to be signed in again. Nothing is ever published twice: each account's result is recorded before the next step, and a retry skips accounts that already succeeded.
- **Words the person sees** are plain language (see `plain-language-ui`): "Needs sign-in", not "unauthorised".
- **Agents** (The Company, AI apps) work through connector tools, with the person's rules: drafts freely, scheduling and publishing only as the person allows (never, ask first, allowed).

---

## 2. GrowChief: outreach

### What it does (observed)

**Purpose.** It runs step-by-step sequences against leads on LinkedIn and X: visit the profile, send a connection request (X: follow), send a message, send a follow-up, like the last post, wait. It does this by driving a real browser signed in as the person, with stealth patches and human-like mouse movement, and warns in its own README that this breaks the networks' terms and can get accounts banned. *(Evidence: README, the bot providers, `cdp.detection.pass`, `bot.cursor`, `typing.tool`.)*

**Sequences.** A workflow is a tree of steps. Each step type declares which steps may come before it (for example a follow-up message only after a message; a connection request not after another request), how many children it may have, and a priority. Steps include a **delay** counted in hours. *(Evidence: `WorkflowNodes`, the tool definitions in each provider, `workflow.bot.jobs`.)*

**Leads.** A lead is a person on a platform, found by profile address, or by email, or by name and company. When no address is given, an **enrichment waterfall** tries several lookup services in turn until one finds the profile. A lead is unique per platform and address. Which workflow a lead is in is recorded, and each completed action is recorded per lead, account, step and workflow, so nothing is done twice. *(Evidence: the leads and activity tables, `workflow.campaign`, the enrichment providers and DTO.)*

**One public API.** Start a workflow with a lead (so n8n, Make or Zapier can feed it), list workflows, check the connection. *(Evidence: `public.api.controller`.)*

**Pacing, the part worth keeping.**
- **One action at a time per account**, with a ten-minute gap between actions, however many workflows are running on it. A queue per account orders waiting actions by priority, then fairly between workflows (a random order per workflow), then by time.
- **Working hours** per account: for each weekday a start and end in minutes (the default is about 09:00 to 17:00 on weekdays, shorter on Friday, off at the weekend) in the account's time zone. Nothing runs outside them; a delay counts time already spent waiting for working hours.
- **Limits.** A weekly limit can be set for a step type (X follows: 100). When a limit is reached the account does other kinds of action first and the limited action waits until the limit lifts. A restriction (a network refusing an action) is remembered with an end time.
- **Account health.** An account can be paused, or marked as signed out; both stop its queue. If an account is deleted, its workflows are cancelled.
*(Evidence: `workflow.throttle`, `working.hours.manager`, `accounts.step.activity`, the restrictions table, the tool limits.)*

**Plugs.** Automations on an account that need no list of leads: like posts on the home feed and write AI-made comments about subjects the person gives, chosen at random from the ones switched on. *(Evidence: `workflow.plugs`, the `@Plug` definitions, the AI helpers.)*

**Other.** Proxies per account, teams and organizations, billing and credits, notifications, and a "saved actions" list that stops doing the same thing to the same target. *(Evidence: the proxies, subscription, notification and saved-action parts.)*

### What LiferOS builds, and what it does not

LiferOS **keeps** the planning ideas, which are good on their own:

- sequences of steps with rules about what may follow what, and delays in hours;
- leads that come from the CRM (not a second list), with each step done once per lead;
- one action at a time per account, with a gap, a fair order between sequences, working hours in the account's time zone, and weekly limits;
- pausing an account, and a log of what was done.

LiferOS **does not build**, on purpose:

- browser automation that fakes a person (stealth patches, simulated mouse and typing, hiding that a script is driving). It breaks LinkedIn's and X's terms, risks the user's own accounts, and is detection evasion;
- scraping of profiles or lookups of people through lead-finding services that the person hasn't set up themselves;
- bulk or cold unsolicited messaging at volume. LiferOS already says it never sends in bulk (WhatsApp: 20 a minute at most) and the CRM requires a person's marketing permission before campaigns.

So outreach in LiferOS is **assisted, not automated**: a sequence produces, at the right time and within the account's hours and limits, *a task for the person* ("Send Ana a connection request on LinkedIn", with the drafted message and a link), and the person does it and ticks it. Where a network has an official API that allows the action for the person's own account (a message to a connection, a reply, a like, a follow), a step can run through it. A step is marked done when the person ticks it or the API confirms it. CRM contacts carry the history on their timelines as they do for email.

This is a later stage (see the plan); it needs the CRM's leads and the CRM's timelines, and no part of it exists yet.

---

## 3. Staging

1. **Publishing core** (this build): accounts for Mastodon and Bluesky (open networks with no app review), composer with per-account versions and threads, tags, per-network checks, the schedule and its publisher, calendar and posts list, images, and the connector tools for agents, with the person's rules on publishing.
2. **More of Mixpost** (templates, hashtag groups, variables, posting slots, previews, reports, and the networks X, LinkedIn and Facebook Pages built 2026-10-24; an online copy for the website and phones, Instagram, Threads, TikTok and the rest still to come): X, LinkedIn, Facebook and Instagram (these need the person's own developer app and review), templates, variables, hashtag groups, posting slots, reports, an online copy of posts for the website edition and phones, previews.
3. **Outreach (assisted)** from the second half above.

## 4. How "none of their code" is checked

- Their repositories were cloned outside LiferOS (in the session's scratch folder) and are not in the project.
- LiferOS's Social code is written only from this page and from LiferOS's own conventions; names, structures and messages are LiferOS's.
- Before this build is called done, a check compares every new file with every file in both repositories for shared runs of code (seven consecutive normalised lines) and for shared long strings; anything shared is rewritten. `scripts/social-clean-room-check.mjs` runs it again whenever the repositories are cloned (it takes their locations as arguments, and does nothing without them).

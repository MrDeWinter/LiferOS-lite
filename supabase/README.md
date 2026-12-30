# LiferOS online (Supabase)

The optional online part of LiferOS: accounts for up to four people, and the CRM saved online so it's the same on every device and spaces can be shared. Without it, the CRM lives in the browser (IndexedDB) and everything still works.

## Setting it up

1. Create a free project at [supabase.com](https://supabase.com/dashboard).
2. In the project's **SQL editor**, run the setup: every file in `migrations/`, in order (Settings → Online setup → "Copy the setup" puts them all on the clipboard). Run it again after LiferOS updates; it's safe to run more than once.
3. In LiferOS, Settings → Online setup: paste the project address and the **anon public** key (Project Settings → API). Never use the service-role key in LiferOS.
4. In Authentication → Sign In / Providers → Email, turn off **Confirm email**. Supabase's built-in email service only sends to the project's own team (and about two emails an hour), so with confirmation on, nobody else can finish signing up. If you'd rather keep confirmation emails, set up your own email sending (custom SMTP, e.g. Resend's free tier) under Authentication → Emails → SMTP instead. "Forgot your password?" also needs custom SMTP for anyone outside the team.
5. Create the first account on LiferOS's sign-in screen. It owns this LiferOS. Invite up to three more people in Settings → People; they create their own accounts on the same sign-in screen. Sign-ups are invite-only, but with confirmation off an invite isn't tied to proof of the address, so ask people to sign up soon after you invite them.

For the hosted build (Netlify), set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` instead, so nobody has to fill them in.

## What's in the database

| Table | Holds |
|---|---|
| `liferos_people`, `liferos_allowed_emails` | Who's in this LiferOS, each person's own profile (name, role, title, avatar, colour, region, level), and who's invited. The first account owns it; four people at most. People change only their own profile's columns, never their email or join date. |
| `crm_spaces` | Spaces, with owner and member lists filled in from the JSON for the rules. |
| `crm_records`, `crm_activities`, `crm_notes`, `crm_tasks`, `crm_views`, `crm_notifications`, `crm_files` | Everything else, one row per item: its JSON plus the columns the rules and indexes need. |
| Storage bucket `crm-files` | Attachments, private, filed as `<space>/<file>`, 10 MB each. |
| `ws_documents`, `ws_notebooks`, `ws_boards` | The Workspace: pages, notebooks and boards, private to whoever made them until shared (pages: `sharedWith`; boards: their collaborators). 4 MB per page or board. |
| `ws_progress` | Each person's Academy progress. |

Row-level security makes everything private until shared: only a space's owner and members see it; viewers can read and comment; editors change things; only the owner (and people they let share) change who's in. Unique keys keep one row per company (domain), person (email) and job posting.

## Checking the rules

`npm run test:db` runs the rules against a real Postgres in-process (PGlite, no Docker) with Supabase's auth and storage stood in for. Run it after changing a migration.

## Starting over

`reset-dev-data.sql` (in the SQL editor) deletes every account, invite, CRM row and file, and keeps the setup. Use it to clear development data before the real accounts are created. There's no undo.

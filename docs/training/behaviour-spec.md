# Training: what it does, and where the ideas came from

The Temple's Training is LiferOS's own, written clean-room. Its ideas come from what **openGym** ([DuarteSantos8/openGym](https://github.com/DuarteSantos8/openGym)) says it does: its README and its docs, read on 2026-11-18. **None of openGym's code was read or copied.**

openGym is AGPL-3.0, and LiferOS is MIT, so nothing of openGym may be in LiferOS. Its exercise pictures carry their own licence (gymvisual.com, for openGym only), so none of them are used either.

`node scripts/social-clean-room-check.mjs --area=training <openGym folder>` compares every Training file with openGym's repository. It looks for runs of seven lines and for long texts that appear in both. On 2026-11-18 it found nothing shared across 13 files against 8,793.

The exercises come from **RepDB's free tier** instead, under RepDB's own licence. They are downloaded at first use and never kept in the repository: see `src/lib/training/repdb.ts`.

## What a lifting app is expected to do (the behaviour, in LiferOS's words)

### Planning

- **Routines:** a session's exercises in order, each with its sets.
  - A set is reps (a single number, or a range to grow into), or a time held, or a distance. It can have a weight to start from and an optional effort target (reps left in the tank).
  - Rest after each set, per exercise.
  - Warm-up sets, which count nothing toward progress, and drop sets.
  - **Supersets:** two or more exercises done in turn, one set of each.
- **Two ways to schedule:** on set weekdays, or in turn (A, B, C, A…), where the next session is the one after the last done.
- **Starter plans** to begin from, each changeable: full body, upper and lower, push/pull/legs, five sets of five. LiferOS's are written fresh: their exercises, sets and words.
- **A library to pick from:**
  - Search by name, by muscle and by equipment, and filter by body part, kind and level.
  - Only what the person's equipment allows, when they say what they have.
  - The person's own exercises beside the library's.
- **Swaps:** a machine is taken, so do a version of the same movement, or another exercise for the same main muscle. Ones the person can do with their equipment come first.

### Training (Stage 2, on the phone)

- Today's routine starts with last time's weights filled in.
- One tap ticks a set, and its rest timer starts.
- New personal records are pointed out as they happen.
- The rest timer lives in the notification, so it works with the screen off.
- Each side counts on its own for one-sided exercises.
- Sets can be added, copied or removed with an undo.
- A workout can be typed in afterwards, and a past one changed.

### Progress (Stage 3)

- **The next session's target:**
  - Double progression: grow the reps to the top of the range, then add weight.
  - Linear: add weight whenever every set is done.
  - Each target with its reason in words. Missed reps never add weight, and stalls lead to a lighter week.
- An estimated one-rep max per exercise, and its curve over time.
- Which muscles had how much work this week (a body map).
- The weight on the bar in plates (a plate calculator).
- Bodyweight against time, from what the person and Health Connect give.

## Where LiferOS does it differently

- **It's part of the Temple.**
  - Routines, own exercises and settings are Temple items, so they follow the person to every device.
  - XP comes from fixed rules only (Vitality · Strength), and workouts feed quests, goals, the evening review and Energy.
- **Workouts are recorded on the phone (LiferCompanion), offline first,** and sent once each by the phone's own id. The computer plans and shows progress.
- **AI only through The Business:** an agent suggests and the person accepts. No AI keys in Training.
- **Health Connect without double counting:** a band's session overlapping a LiferOS workout is that workout.

## Left out, on purpose

- Gym check-in barcodes.
- Filming sets.
- Apple Watch, Garmin and other watch apps (Wear OS perhaps later).
- AI-provider keys of its own.
- Webhooks: LiferOS's Automation does that.
- Accounts of its own: LiferOS's sign-in is the account.
- 26 languages: LiferOS is in English. RepDB also has German and Spanish, if they are wanted.

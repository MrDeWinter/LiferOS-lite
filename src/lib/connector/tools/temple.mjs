// The Temple's tools (area `temple`, see ../areas.mjs): the person's levels and XP, what earned it, quests, goals and
// habits, and, only when the person ticked them, their journal and their body. Same rules as crm.mjs: `needs` are
// all required. XP only ever comes from the Temple's fixed rules: an agent suggests quests (the person accepts them)
// and records a claim, a habit or a step only when the person said in the conversation that they did it.

const read = { readOnlyHint: true };
const change = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const remove = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const text = (description) => ({ type: 'string', description });
const int = (description, minimum, maximum) => ({ type: 'integer', description, minimum, maximum });

const said = text('What the person said in this conversation that tells you they did it, in their words. Without it, don’t call this: ask them, or leave it for them to do in the Temple.');
const day = { type: 'string', enum: ['today', 'yesterday'], description: 'today (the default) or yesterday: the Temple takes no other days.' };
const part = text('Which part of an attribute it grows, e.g. vitality.conditioning or spirit.stillness (temple_overview lists them, each with what it stands for).');
const track = text('What counts toward it: claim (the person claims it when done), or something LiferOS counts by itself (temple_list_quests lists them: card-done, words, ritual, focus-time, …).');
const reward = { type: 'integer', enum: [10, 25, 50, 100], description: 'The XP for finishing it: 10 small, 25 medium, 50 large, 100 big. Match it to the effort.' };
const repeat = { type: 'string', enum: ['none', 'week', 'month'], description: 'none (once), week or month: a repeating one starts over each week or month.' };

/** A routine's exercises in order, with their planned sets (suggesting and changing a routine). */
const routineExercises = {
  type: 'array',
  minItems: 1,
  maxItems: 40,
  description: 'The exercises in order, with their planned sets.',
  items: obj(
    {
      exercise: text('The exercise’s id (repdb:… or own:…).'),
      sets: {
        type: 'array',
        minItems: 1,
        maxItems: 20,
        items: obj({
          kind: { type: 'string', enum: ['warmup', 'work', 'drop'] },
          reps: int('Reps (or the bottom of a range).', 1, 500),
          repsTop: int('The top of a rep range (double progression adds weight once every set reaches it).', 1, 500),
          seconds: int('Seconds, for a hold or timed work.', 1, 21600),
          metres: int('Metres, for distance work.', 1, 500000),
          weightKg: { type: 'number', minimum: 0, maximum: 1000, description: 'A weight to start from, in kg.' },
          rir: int('Reps to leave in reserve (0 = to failure).', 0, 10),
        }),
      },
      restSeconds: int('Rest after each set, in seconds (the person’s usual rest when left out).', 0, 1800),
      progression: { type: 'string', enum: ['double', 'linear', 'none'], description: 'double: more reps up to the top of the range, then more weight; linear: more weight whenever every set got its reps; none.' },
      stepKg: { type: 'number', minimum: 0.25, maximum: 50, description: 'The weight added when a target is reached, in kg.' },
      superset: text('A name shared by exercises done as a superset (one set of each in turn), next to each other.'),
      notes: text('A note for this exercise, if any.'),
    },
    ['exercise', 'sets'],
  ),
};

export const TEMPLE_TOOLS = [
  {
    name: 'temple_overview',
    title: 'The Temple at a glance',
    description:
      'The person’s character level, each attribute’s and part’s level and XP (with what each part stands for and what LiferOS counts there), XP today, this week and last week, the streak of days with XP, the strongest and the weakest attribute, and the latest XP with what earned it.',
    needs: ['progress.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'temple_activity',
    title: 'What the person did, day by day',
    description:
      'Day by day (the last 14 unless you ask for up to 60): XP in all and per attribute, and what was done: minutes of rituals (meditation, breathwork, stillness), focused work and reading on the computer, deep focus sessions kept clear, words written in pages and the journal, flashcards, previews and reviews, habits kept, clean days, cards finished, CRM stages and wins, puzzles, quests finished. Health from the phone shows as XP only unless this connection may read the person’s body.',
    needs: ['progress.read'],
    annotations: read,
    inputSchema: obj({ days: int('How many days back, today included (1 to 60, 14 by default).', 1, 60) }),
  },
  {
    name: 'temple_list_quests',
    title: 'Quests',
    description:
      'The person’s quests: open ones with how far they are this week or month, finished ones, and the ones suggested and waiting for the person’s yes. Also what a quest can count (tracks) and the reward sizes.',
    needs: ['quests.read'],
    annotations: read,
    inputSchema: obj({ withFinished: { type: 'boolean', description: 'Include one-off quests finished more than a week ago.' } }),
  },
  {
    name: 'temple_suggest_quest',
    title: 'Suggest a quest',
    description:
      'Suggests a quest to the person. It shows in the Temple and on their phone as “Suggested by” you, with Accept and Not now; nothing counts until they accept it. Give a short why (what in their week, goals or attributes it answers). At most 10 suggestions wait at a time: look at temple_list_quests first, and don’t suggest what they already have.',
    needs: ['quests.create'],
    annotations: change,
    inputSchema: obj(
      {
        title: text('What to do, in a few plain words (“Walk 8,000 steps four days this week”).'),
        part,
        track,
        target: int('How many (times, words, minutes, cards…) it takes. 1 for a single claim.', 1, 100000),
        repeat,
        reward,
        why: text('Why it fits the person now, in one sentence they’ll read.'),
        due: text('A last day for a one-off quest (YYYY-MM-DD), if it has one.'),
        goalId: text('The goal it belongs to (temple_list_goals), if any.'),
      },
      ['title', 'part', 'track', 'target', 'repeat', 'reward', 'why'],
    ),
  },
  {
    name: 'temple_update_quest',
    title: 'Change a quest',
    description:
      'Changes a quest. A suggestion still waiting can be changed whole. A quest the person accepted keeps its reward, target and what it counts (those are theirs to change); you may change its title, last day and goal.',
    needs: ['quests.edit'],
    annotations: change,
    inputSchema: obj({ id: text('The quest’s id (temple_list_quests).'), title: text('A new title.'), part, track, target: int('A new target.', 1, 100000), repeat, reward, why: text('A suggestion’s why.'), due: text('A last day (YYYY-MM-DD), or "" for none.'), goalId: text('A goal’s id, or "" for none.') }, ['id']),
  },
  {
    name: 'temple_claim_quest',
    title: 'Claim a quest for the person',
    description:
      'Counts one toward a quest the person claims themselves (track claim), as their own Claim does; the last one finishes it and gives its fixed XP, marked as recorded by you. Only when the person told you in this conversation that they did it: quote them in said. undo takes back today’s last claim (when they say it was a mistake).',
    needs: ['quests.edit'],
    annotations: change,
    inputSchema: obj({ id: text('The quest’s id (temple_list_quests).'), said, undo: { type: 'boolean', description: 'Take back today’s last claim instead.' } }, ['id', 'said']),
  },
  {
    name: 'temple_remove_quest',
    title: 'Take a quest away',
    description: 'Takes back a suggestion that’s still waiting, or (with the right to delete) deletes a quest the person accepted. XP it already gave stays.',
    needs: ['quests.read'],
    annotations: remove,
    inputSchema: obj({ id: text('The quest’s id (temple_list_quests).') }, ['id']),
  },
  {
    name: 'temple_list_goals',
    title: 'Goals',
    description: 'The person’s goals: why each matters to them, by when, the steps (done or not), the quests that belong to it, and how far along it is.',
    needs: ['goals.read'],
    annotations: read,
    inputSchema: obj({ withFinished: { type: 'boolean', description: 'Include goals reached or put aside.' } }),
  },
  {
    name: 'temple_tick_goal_step',
    title: 'Tick a goal’s step for the person',
    description: 'Ticks (or unticks) one step of a goal, with its fixed XP, marked as recorded by you. Only when the person told you in this conversation that they did it: quote them in said.',
    needs: ['goals.edit'],
    annotations: change,
    inputSchema: obj({ goalId: text('The goal’s id.'), stepId: text('The step’s id.'), done: { type: 'boolean', description: 'true ticks it (the default), false unticks it.' }, said }, ['goalId', 'stepId', 'said']),
  },
  {
    name: 'temple_list_habits',
    title: 'Habits and things to avoid',
    description: 'The person’s habits (which days they’re due, today and yesterday, the current streak and the best, the last 14 days) and the things they avoid (clean or slipped today and yesterday, the run of clean days).',
    needs: ['habits.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'temple_mark_habit',
    title: 'Mark a habit or a clean day for the person',
    description:
      'Marks a habit kept (or not) or a thing to avoid clean, slipped or not said, today or yesterday, as the person’s own tick does (the fixed XP and streaks follow), marked as recorded by you. Only when the person told you in this conversation: quote them in said.',
    needs: ['habits.edit'],
    annotations: change,
    inputSchema: obj(
      {
        id: text('The habit’s or the thing to avoid’s id (temple_list_habits).'),
        day,
        done: { type: 'boolean', description: 'A habit: kept (true) or not (false).' },
        mark: { type: 'string', enum: ['clean', 'slipped', 'unsaid'], description: 'A thing to avoid: clean, slipped, or not said.' },
        said,
      },
      ['id', 'said'],
    ),
  },
  {
    name: 'temple_read_journal',
    title: 'Read the journal',
    description:
      'The person’s journal day by day (the last 7 unless you say; 14 at most, ending today or on the day you give): each day’s page, the morning preview (focus, three things, how they feel) and the evening review (what got done, wins, misses, what they’re grateful for, mood 1–5). Private: use it to understand them and to suggest what helps; never quote it to anyone else.',
    needs: ['journal.read'],
    annotations: read,
    inputSchema: obj({ days: int('How many days back (1 to 14, 7 by default).', 1, 14), until: text('The last day (YYYY-MM-DD); today by default.') }),
  },
  {
    name: 'temple_calendar',
    title: 'The person’s calendar',
    description:
      'What’s on in the person’s own calendars (the ones they added to the Temple), from two days ago to two weeks ahead: each event’s calendar, title, start and end (all-day ones by day; others in UTC, so give times in their time zone), and where, when it says. Use it to fit quests around their days; never pass it on.',
    needs: ['calendar.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'temple_body',
    title: 'The person’s body',
    description:
      'From the person’s phone (Health Connect), day by day (the last 14 unless you say; 30 at most): steps, active calories, workouts (how many, minutes, what kind), sleep (hours asleep, when they went to bed and woke), water, resting heart rate and heart-rate variability; their Energy this morning and now with its reasons; and their height, weight and BMI. Not a medical measure: never diagnose; suggest, gently.',
    needs: ['body.read'],
    annotations: read,
    inputSchema: obj({ days: int('How many days back (1 to 30, 14 by default).', 1, 30) }),
  },

  // ---- Food (Stage 5, a private part): meals, targets, water, meal plans and fasting ----
  {
    name: 'temple_food',
    title: 'What the person eats',
    description:
      'The person’s food log, day by day (the last 7 unless you ask for up to 30): each day’s calories, protein, carbs and fat against their targets, water against its goal, each meal (when, which meal, what was in it), and whether that day’s meal plan was followed; their targets and how they’re worked out; their meal plans and the suggestions waiting; a fast running. Private: use it to help them; never comment on their body or how much they eat.',
    needs: ['food.read'],
    annotations: read,
    inputSchema: obj({ days: int('How many days back, today included (1 to 30, 7 by default).', 1, 30) }),
  },
  {
    name: 'temple_suggest_meal_plan',
    title: 'Suggest a meal plan',
    description:
      'Suggests a meal plan (or, with replaces, a change to one of theirs, written out whole): the day’s meals, each with its meal (breakfast, lunch, dinner or snack), what it is and its calories, protein, carbs and fat. It waits in the Temple’s Food tab and on their phone with Accept and Not now. A plan is followed on a day when each planned meal is logged with calories within 15% of it. Give a short why; fit their targets (temple_food). At most 3 wait at a time.',
    needs: ['food.create'],
    annotations: change,
    inputSchema: obj(
      {
        replaces: text('The id of the plan this changes (temple_food), or leave it out for a new plan.'),
        title: text('Its name (“Training day”, “Rest day”).'),
        days: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: 'Weekdays it’s for: 0 Sunday … 6 Saturday; none for every day.' },
        meals: {
          type: 'array',
          minItems: 1,
          maxItems: 12,
          items: obj(
            {
              slot: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
              title: text('What it is (“Greek yoghurt with oats and berries”).'),
              kcal: int('Calories.', 0, 6000),
              protein: { type: 'number', minimum: 0, maximum: 500, description: 'Protein, g.' },
              carbs: { type: 'number', minimum: 0, maximum: 1000, description: 'Carbs, g.' },
              fat: { type: 'number', minimum: 0, maximum: 400, description: 'Fat, g.' },
            },
            ['slot', 'title', 'kcal', 'protein', 'carbs', 'fat'],
          ),
        },
        why: text('Why it fits the person now, in one or two sentences they’ll read before deciding.'),
      },
      ['title', 'meals', 'why'],
    ),
  },
  {
    name: 'temple_remove_meal_plan',
    title: 'Take a meal plan suggestion back',
    description: 'Takes back a meal plan suggestion that’s still waiting for the person.',
    needs: ['food.create'],
    annotations: remove,
    inputSchema: obj({ id: text('The suggestion’s id (temple_food).') }, ['id']),
  },
  {
    name: 'temple_log_meal',
    title: 'Log a meal the person ate',
    description:
      'Logs a meal the person told you in this conversation they ate (quote them in said), today or yesterday, with each thing in it and your best estimate of its calories, protein, carbs and fat. Its XP comes from the Temple’s fixed rules. Not for meals already logged (look at temple_food first).',
    needs: ['food.edit'],
    annotations: change,
    inputSchema: obj(
      {
        day,
        slot: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
        time: text('When they ate it, HH:MM on their clock (now when left out, today).'),
        title: text('A short name for the meal.'),
        items: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: obj(
            { name: text('What it is.'), grams: { type: 'number', minimum: 0, maximum: 5000, description: 'About how much, g or ml.' }, kcal: int('Calories.', 0, 10000), protein: { type: 'number', minimum: 0, maximum: 1000 }, carbs: { type: 'number', minimum: 0, maximum: 2000 }, fat: { type: 'number', minimum: 0, maximum: 1000 }, drink: { type: 'boolean', description: 'A drink whose ml (in grams) count as water: water, tea, coffee, milk, juice, soft drinks; not alcohol.' } },
            ['name', 'kcal', 'protein', 'carbs', 'fat'],
          ),
        },
        said,
      },
      ['slot', 'title', 'items', 'said'],
    ),
  },

  // ---- Training: exercises by name and id only, never RepDB's pictures (its licence) ----
  {
    name: 'temple_training',
    title: 'The training plan',
    description:
      'The person’s training plan: their settings (weights in kg or lb, routines on set days or in turn, rest between sets, the equipment they have), their routines in order with each exercise (name and id) and its planned sets, each exercise’s next target with LiferOS’s reason for it (its fixed progression rules), the routine up next, and the routines and changes agents suggested that wait for the person’s yes. Weights are in kg; `shown` gives them in the person’s unit.',
    needs: ['training.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'temple_list_workouts',
    title: 'Workouts',
    description:
      'The person’s workouts, newest first (the last 28 days unless you ask for up to 365): the day, title, minutes, each exercise with its sets (warm-up, work or drop; reps, weight in kg, seconds, metres, reps left in reserve), the XP it earned, and where it came from (recorded on the phone, added by hand, brought in from Strong or Hevy, or recorded by an agent). A run, walk, hike or ride, or a workout recorded on the clock (strength, intervals, yoga, a swim, sport, a cardio machine), also has its numbers (activity: distance, moving and elapsed time, pace or speed, climbing, heart rate and zones, cadence, power, calories, effort score, how it felt, splits, best times, the shoes or bike; on the clock there is no distance, pace or route), never where it went.',
    needs: ['training.read'],
    annotations: read,
    inputSchema: obj({ days: int('How many days back (1 to 365, 28 by default).', 1, 365), limit: int('At most this many workouts (1 to 60, 20 by default).', 1, 60) }),
  },
  {
    name: 'temple_activity_history',
    title: 'Activities over time',
    description:
      'The person’s activities (runs, walks, hikes and rides, and workouts recorded on the clock: strength, intervals, yoga, swims, sport) over time, by numbers only: distance, moving time, climbing and how many, by week (the last 12), month (the last 12) and year, and all time; this week against their weekly distance; best times over 1 km to a marathon (the best, this year’s, and how often it was beaten); the biggest days of each kind; fitness, fatigue and form from their effort scores (a model, not a measure), week by week; time in heart-rate zones by week; and their shoes and bikes with the distance done and when they reached the distance to replace them. One sport with sport. Never where they went: that is temple_activity_route, only with the person’s routes part.',
    needs: ['training.read'],
    annotations: read,
    inputSchema: obj({ sport: { type: 'string', enum: ['run', 'walk', 'hike', 'ride'], description: 'Only this kind (all when left out).' } }),
  },
  {
    name: 'temple_activity_route',
    title: 'Where an activity went',
    description:
      'Where one of the person’s runs, walks, hikes or rides went: its route as points (latitude, longitude, a few hundred at most), its start and end, and how far. Private: use it only for what the person asked (a route to run again, how far a loop is); never pass it on.',
    needs: ['routes.read'],
    annotations: read,
    inputSchema: obj({ id: text('The activity’s workout id (temple_list_workouts).') }, ['id']),
  },
  {
    name: 'temple_training_progress',
    title: 'Training progress',
    description:
      'How the person’s training is going: workouts and work sets each week (the last 8 weeks), this week’s and last week’s sets for each muscle group against a common guide of 10 to 20 a week, and each lifted exercise’s estimated one-rep max (Epley) now, 4 and 12 weeks ago.',
    needs: ['training.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'temple_find_exercises',
    title: 'Find exercises',
    description:
      'Searches the exercise library (RepDB’s and the person’s own) by words, muscle, body part, kind or what the person can do with their equipment. Answers each exercise’s id (use it in a routine), name, kind, main and other muscles, equipment and how a set is counted (reps, time or distance). No pictures.',
    needs: ['training.read'],
    annotations: read,
    inputSchema: obj({
      words: text('Words in its name, muscles or equipment (“row”, “hamstrings”, “kettlebell”).'),
      muscle: text('A muscle id (temple_find_exercises answers them, e.g. lats, quadriceps).'),
      part: { type: 'string', enum: ['chest', 'back', 'shoulders', 'upper_arms', 'lower_arms', 'core', 'upper_legs', 'lower_legs', 'full_body'], description: 'A body part.' },
      kind: { type: 'string', enum: ['strength', 'stretching', 'cardio', 'olympic', 'plyometrics', 'strongman'], description: 'The kind of exercise.' },
      canDo: { type: 'boolean', description: 'Only what the person can do with the equipment they have.' },
      limit: int('At most this many (1 to 40, 15 by default).', 1, 40),
    }),
  },
  {
    name: 'temple_suggest_routine',
    title: 'Suggest a routine, or a change to one',
    description:
      'Suggests a new routine, or (with replaces) a routine as you’d change it, written out whole. It waits in the Training tab and on the person’s phone as “Suggested by” you, with what it changes in plain lines, Accept and Not now; nothing changes until they accept it. Give a short why. At most 5 suggestions wait at a time. Exercise ids come from temple_training or temple_find_exercises.',
    needs: ['training.create'],
    annotations: change,
    inputSchema: obj(
      {
        replaces: text('The id of the routine this changes (temple_training), or leave it out for a new routine.'),
        title: text('Its name (“Upper body”, “Legs”).'),
        days: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: 'Weekdays it’s planned on: 0 Sunday, 1 Monday … 6 Saturday. Leave it out on a plan done in turn, or to keep a changed routine’s days.' },
        notes: text('Notes for the routine, if any.'),
        exercises: routineExercises,
        why: text('Why it fits the person now, in one or two sentences they’ll read before deciding.'),
      },
      ['title', 'exercises', 'why'],
    ),
  },
  {
    name: 'temple_change_routine',
    title: 'Change a routine directly',
    description:
      'Changes one of the person’s routines at once, without asking: only because the person allowed this connection to (their routines, directly). Give what changes (the exercises written out whole when they change). The routine shows that you changed it, with Undo. Use it when the person asked for the change; otherwise suggest it (temple_suggest_routine).',
    needs: ['training.read', 'routines.edit'],
    annotations: change,
    inputSchema: obj(
      {
        id: text('The routine’s id (temple_training).'),
        title: text('A new name.'),
        days: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: 'Its weekdays: 0 Sunday … 6 Saturday.' },
        notes: text('New notes, or "" for none.'),
        exercises: routineExercises,
        why: text('What changed and why, in a sentence the person reads on the routine.'),
      },
      ['id'],
    ),
  },
  {
    name: 'temple_remove_routine',
    title: 'Take a routine suggestion back, or delete a routine',
    description: 'Takes back a routine suggestion that’s still waiting, or (only when the person allowed you to change their routines directly, with deleting) deletes one of their routines. Workouts done with it stay.',
    needs: ['training.read'],
    annotations: remove,
    inputSchema: obj({ id: text('The suggestion’s or routine’s id (temple_training).') }, ['id']),
  },
  {
    name: 'temple_record_workout',
    title: 'Record a workout the person did',
    description:
      'Records a workout the person told you in this conversation they did (they quote it in said), as their own “Add a past workout” would: today, yesterday or another day in the last week. Its XP comes from the Temple’s fixed rules, marked as recorded by you. Not for workouts recorded on their phone (those are there already: look at temple_list_workouts first).',
    needs: ['training.edit'],
    annotations: change,
    inputSchema: obj(
      {
        day: text('The day it was done: today, yesterday, or YYYY-MM-DD within the last 7 days.'),
        start: text('When it started, HH:MM on their clock (18:00 when left out).'),
        minutes: int('How long it took, in minutes.', 1, 600),
        title: text('A title (“Upper body”); a routine’s name when it was one of theirs.'),
        routineId: text('The routine it was, if it was one of theirs (temple_training).'),
        exercises: {
          type: 'array',
          minItems: 1,
          maxItems: 40,
          items: obj(
            {
              exercise: text('The exercise’s id (repdb:… or own:…).'),
              sets: {
                type: 'array',
                minItems: 1,
                maxItems: 40,
                items: obj({ kind: { type: 'string', enum: ['warmup', 'work', 'drop'] }, reps: int('Reps done.', 0, 1000), weightKg: { type: 'number', minimum: 0, maximum: 1000, description: 'Weight, in kg.' }, seconds: int('Seconds.', 1, 21600), metres: int('Metres.', 1, 500000), rir: int('Reps left in reserve.', 0, 10) }),
              },
            },
            ['exercise', 'sets'],
          ),
        },
        notes: text('Notes, if any.'),
        said,
      },
      ['day', 'minutes', 'title', 'exercises', 'said'],
    ),
  },
  // ---- The Academy's games: read the person's run, suggest what hurts them ----
  {
    name: 'temple_games',
    title: 'The person’s games',
    description:
      'The Academy’s games, powered by the Temple: the person’s gold and gear; their setup (what fights for them, how hard, and what hurts them: each life rule that counts, such as a habit missed or no morning preview by a time); the Boss Raid (this week’s boss, its health, the days left and what it takes a day; their misses make it rally); the Foot Race against their own last week (both runners, the item in hand); their games together with other people in this LiferOS (who with, the boss’s health and everyone’s part, or the race’s places; numbers only, never what earned anyone’s numbers) and invitations waiting; their best games; and a suggested setup still waiting. The games give no XP.',
    needs: ['games.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'temple_suggest_game_rules',
    title: 'Suggest what hurts them in the games',
    description:
      'Suggests the life rules for the person’s games: which misses make the raid’s boss rally and set them back in the race. It waits for their Accept or Not now in the Academy’s games and never changes their setup by itself; a newer suggestion replaces one still waiting. Start from a preset (calm, life, body) or from nothing, then the life rules you want on. Aim at what they told you they want to be on point with (better mornings: the morning preview by a time; the evening review; habits; steps; sleep; water). Calories only when they asked for it, and never anything about eating too little. Say why in one sentence they’ll read.',
    needs: ['games.create'],
    annotations: change,
    inputSchema: obj(
      {
        preset: { type: 'string', enum: ['calm', 'life', 'body'], description: 'Start from: calm (nothing counts), life (habits, slips, quests, goals, morning preview, evening review), body (steps, sleep, water). Leave it out to start from nothing.' },
        rules: {
          type: 'array',
          maxItems: 10,
          description: 'Life rules to switch on (or off with on: false), on top of the preset.',
          items: obj(
            {
              rule: { type: 'string', enum: ['habit', 'slip', 'quest', 'goal', 'morning', 'evening', 'water', 'calories', 'steps', 'sleep'] },
              on: { type: 'boolean', description: 'true by default.' },
              size: { type: 'string', enum: ['light', 'normal', 'heavy'], description: 'How much a miss costs.' },
              by: text('morning and evening: done by this time (HH:mm).'),
              least: int('steps: at least this many a day.', 500, 50000),
              hours: int('sleep: at least this many hours.', 3, 12),
              over: int('calories: counts when more than this % over the target.', 0, 100),
            },
            ['rule'],
          ),
        },
        why: text('Why it fits, in one sentence the person reads before deciding.'),
      },
      ['why'],
    ),
  },
];

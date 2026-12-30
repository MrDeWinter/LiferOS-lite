// Social's tools (area `social`, see ../areas.mjs): the person's social accounts, posts, tags and pictures, and, only as
// the person allows, scheduling and posting. Same rules as crm.mjs: `needs` are all required. Whatever an agent makes
// is marked as the agent's; whatever becomes public (scheduling, posting) follows what the person allowed under
// "Scheduling posts and posting them now": never, ask first, or go ahead. An account's sign-in is never in any answer.

const read = { readOnlyHint: true };
const change = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const gentle = { readOnlyHint: false, destructiveHint: false, idempotentHint: true };
const remove = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };
const outward = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const text = (description) => ({ type: 'string', description });
const int = (description, minimum, maximum) => ({ type: 'integer', description, minimum, maximum });
const strings = (description) => ({ type: 'array', items: { type: 'string' }, description });

const postId = text('A post’s id, as social_list_posts gives it.');
const accountIds = strings('The ids of the accounts it goes to (social_list_accounts gives them). Only signed-in accounts can post.');
const poll = obj(
  {
    question: text('The question, 140 characters at most.'),
    options: { type: 'array', minItems: 2, maxItems: 4, items: { type: 'string' }, description: 'Two to four answers, 30 characters each at most.' },
    days: { type: 'integer', enum: [1, 3, 7, 14], description: 'How long the poll stays open. 3 if you don’t say.' },
  },
  ['question', 'options'],
);
const partItem = (what) =>
  obj({
    text: text(what),
    pictureIds: strings('Pictures from the library (social_list_pictures), at most 4.'),
    poll: { ...poll, description: 'A poll on the FIRST message, for LinkedIn accounts only (other networks refuse it). It goes with the words above and can’t be combined with pictures. Documents (PDF, Word, PowerPoint) are added by the person in the composer.' },
  });
const parts = {
  type: 'array',
  minItems: 1,
  maxItems: 25,
  description: 'The messages of a post, in order: one is a post, more make a thread (each answers the one before). Each has its words, and may have pictures from the library.',
  items: partItem('The words, as they should appear. Plain text; no Markdown or HTML.'),
};
const versions = {
  type: 'object',
  description: 'Optional: an account that should say it differently. Keys are account ids, values are lists of messages like `parts`. Accounts without one say what `parts` says.',
  additionalProperties: { type: 'array', minItems: 1, items: partItem('The words.') },
};
const when = text('When, on the person’s own clock as "YYYY-MM-DD HH:MM" (24-hour), e.g. "2026-11-03 09:30". An ISO time with a zone ("2026-11-03T09:30:00Z") also works. Or "next slot": the next of the person’s posting slots that none of this post’s accounts has a post in (social_list_library shows the slots).');

export const SOCIAL_TOOLS = [
  {
    name: 'social_list_accounts',
    title: 'The social accounts',
    description:
      'The social accounts the person posts to: id, network (Mastodon, Bluesky, X, LinkedIn, a Facebook Page, Threads, Instagram, a Telegram channel or a Discord channel), name, handle, whether it is signed in (an account that needs signing in again can’t post until the person does it, and one whose sign-in is about to run out says when), whether it is paused, and what the network accepts (characters, pictures, whether a thread’s later messages are replies or comments). Never a sign-in.',
    needs: ['accounts.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'social_list_posts',
    title: 'Posts',
    description:
      'The person’s posts, newest first, each with its status (draft, scheduled, posting, posted, partly posted, didn’t post, missed), when it goes out or went out, the start of its text, its accounts, tags and who made it. Filter by status, day range, account, tag or words. social_get_post has the rest.',
    needs: ['posts.read'],
    annotations: read,
    inputSchema: obj({
      status: { type: 'string', enum: ['draft', 'scheduled', 'publishing', 'published', 'partly', 'failed', 'missed', 'needs-attention'], description: 'One status, or needs-attention for the ones that didn’t go out (failed, partly posted, missed).' },
      from: text('Only posts on or after this day, YYYY-MM-DD (the day a post goes out, or went out).'),
      to: text('Only posts on or before this day, YYYY-MM-DD.'),
      accountId: text('Only posts to this account.'),
      tag: text('Only posts with this tag (its name).'),
      search: text('Only posts whose words contain this.'),
      limit: int('How many (25 by default, 100 at most).', 1, 100),
    }),
  },
  {
    name: 'social_get_post',
    title: 'One post',
    description:
      'One post in full: every message, its pictures (id, description), each account’s own version if it has one, tags, the time, what became of it on each account (posted with a link, waiting to try again, or why it didn’t go), and what stops it going out as written (too long for a network, a missing picture, an account that needs signing in).',
    needs: ['posts.read'],
    annotations: read,
    inputSchema: obj({ postId }, ['postId']),
  },
  {
    name: 'social_create_post',
    title: 'Write a post (as a draft)',
    description:
      'Writes a new post as a draft. A draft is never posted: the person looks at it, or you schedule it with social_schedule_post (which follows what they allowed). Say which accounts, and the words (one message, or several for a thread). Check the answer’s `problems`: they say what to fix (for example Bluesky takes 300 characters, Mastodon usually 500). Write only what the person asked for or told you; never invent facts, quotes or links.',
    needs: ['posts.create'],
    annotations: change,
    inputSchema: obj({ accountIds, parts, template: text('Instead of `parts`: the name of one of the person’s templates (social_list_library), whose words and tags the post starts from.'), versions, tags: strings('Tag names to put on it (made if they don’t exist and this connection may add tags).'), note: text('A note for the person, never posted.') }, ['accountIds']),
  },
  {
    name: 'social_update_post',
    title: 'Change a post',
    description:
      'Changes a post that has not gone out yet (a draft, a scheduled post, one that didn’t post or that was missed): its words, accounts, tags, or note. What you send replaces that part; what you leave out stays. A scheduled post stays scheduled. Accounts a post already went to keep what was posted.',
    needs: ['posts.edit'],
    annotations: gentle,
    inputSchema: obj({ postId, accountIds, parts, versions, tags: strings('The tag names it should have (replaces its tags).'), note: text('A note for the person, never posted. Empty to clear it.') }, ['postId']),
  },
  {
    name: 'social_schedule_post',
    title: 'Schedule a post',
    description:
      'Plans a post to go out at a time, from the person’s open LiferOS. It becomes public then, so it follows what the person allowed: if they ask first, this makes a request they answer (in LiferOS, CRM → Notifications, or on the post) and the answer says it is waiting, so don’t ask again; social_get_post shows what became of it. Fails when the post has problems (too long, no account, an account that needs signing in), or the time has passed.',
    needs: ['posts.edit'],
    annotations: outward,
    inputSchema: obj({ postId, at: when }, ['postId', 'at']),
  },
  {
    name: 'social_publish_now',
    title: 'Post now',
    description:
      'Posts a post right away, publicly. Follows what the person allowed, like social_schedule_post: if they ask first, this makes a request and waits for their answer. It can take a while; the answer says how far it got, and social_get_post shows what happened on each account. A message that is already out is never posted twice.',
    needs: ['posts.edit'],
    annotations: outward,
    inputSchema: obj({ postId }, ['postId']),
  },
  {
    name: 'social_unschedule_post',
    title: 'Take a post off the schedule',
    description: 'Takes a scheduled post back to a draft, so it will not go out. Does nothing to a post that is already posting or posted.',
    needs: ['posts.edit'],
    annotations: gentle,
    inputSchema: obj({ postId }, ['postId']),
  },
  {
    name: 'social_duplicate_post',
    title: 'Copy a post',
    description: 'Makes a draft copy of a post (same words, accounts and tags; nothing posted, no time), for a new post that starts from it.',
    needs: ['posts.create'],
    annotations: change,
    inputSchema: obj({ postId }, ['postId']),
  },
  {
    name: 'social_delete_post',
    title: 'Delete a post',
    description: 'Deletes a post from LiferOS. A post that went out stays on the networks: this only removes it here, and says so.',
    needs: ['posts.delete'],
    annotations: remove,
    inputSchema: obj({ postId }, ['postId']),
  },
  {
    name: 'social_list_tags',
    title: 'Tags',
    description: 'The tags posts can have, each with its colour and how many posts use it.',
    needs: ['tags.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'social_create_tag',
    title: 'Add a tag',
    description: 'Adds a tag (a name; the colour is picked for it unless you give six hex digits). The same name twice is the same tag.',
    needs: ['tags.create'],
    annotations: gentle,
    inputSchema: obj({ name: text('The tag, up to 40 characters.'), color: text('Optional: six hex digits, like 2BB673.') }, ['name']),
  },
  {
    name: 'social_update_tag',
    title: 'Change a tag',
    description: 'Renames a tag or changes its colour. Posts keep it.',
    needs: ['tags.edit'],
    annotations: gentle,
    inputSchema: obj({ tag: text('The tag’s current name.'), name: text('The new name.'), color: text('Six hex digits.') }, ['tag']),
  },
  {
    name: 'social_delete_tag',
    title: 'Delete a tag',
    description: 'Deletes a tag and takes it off every post. The posts stay.',
    needs: ['tags.delete'],
    annotations: remove,
    inputSchema: obj({ tag: text('The tag’s name.') }, ['tag']),
  },
  {
    name: 'social_list_pictures',
    title: 'Pictures in the library',
    description: 'The pictures the person has added for posts: id, file name, type, size, its description (alt text) and how many posts use it. You cannot add pictures: the person does that in Social. You can put the ones that are there on a post (pictureIds) and describe them.',
    needs: ['pictures.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'social_describe_picture',
    title: 'Describe a picture',
    description: 'Sets a picture’s description (alt text), which screen readers and the networks show. Describe what is really in it; if you cannot see it, ask the person instead of guessing.',
    needs: ['pictures.edit'],
    annotations: gentle,
    inputSchema: obj({ pictureId: text('A picture’s id.'), description: text('What the picture shows, up to 1,500 characters.') }, ['pictureId', 'description']),
  },
  {
    name: 'social_list_library',
    title: 'Templates, hashtag groups, variables and slots',
    description:
      'What the person keeps to reuse: templates (a name, the words, the tags), hashtag groups (a name and its hashtags), their own variables ({{name}} in a post becomes its value when it goes out, for each account), the variables LiferOS knows ({{weekday}}, {{date}}, {{account}}…), and their posting slots (weekday and time). Write {{variables}} in a post when it should read differently for each day or account; one that is not in this list stops the post.',
    needs: ['library.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'social_save_template',
    title: 'Save a template',
    description: 'Saves a template: words to start posts from. The same name again changes that template (which needs the right to change). It may use {{variables}}. Tags must already exist.',
    needs: ['library.create'],
    annotations: gentle,
    inputSchema: obj({ name: text('The template’s name, up to 60 characters.'), parts: { type: 'array', minItems: 1, maxItems: 25, description: 'The messages: one is a post, more make a thread.', items: obj({ text: text('The words.') }, ['text']) }, tags: strings('Tag names it starts with (they must exist).') }, ['name', 'parts']),
  },
  {
    name: 'social_delete_template',
    title: 'Delete a template',
    description: 'Deletes a template. Posts made from it stay as they are.',
    needs: ['library.delete'],
    annotations: remove,
    inputSchema: obj({ name: text('The template’s name.') }, ['name']),
  },
  {
    name: 'social_save_hashtag_group',
    title: 'Save a hashtag group',
    description: 'Saves a hashtag group: a name and its hashtags (any way of writing them; # signs optional; 30 at most). The same name again changes that group (which needs the right to change).',
    needs: ['library.create'],
    annotations: gentle,
    inputSchema: obj({ name: text('The group’s name, up to 60 characters.'), hashtags: { anyOf: [strings('The hashtags.'), text('The hashtags in one text: "#books #reading".')], description: 'The hashtags.' } }, ['name', 'hashtags']),
  },
  {
    name: 'social_delete_hashtag_group',
    title: 'Delete a hashtag group',
    description: 'Deletes a hashtag group. Hashtags already in posts stay.',
    needs: ['library.delete'],
    annotations: remove,
    inputSchema: obj({ name: text('The group’s name.') }, ['name']),
  },
  {
    name: 'social_next_slot',
    title: 'The next free posting slot',
    description: 'The next of the person’s posting slots that none of the given accounts has a scheduled post in (all accounts when none are given), at least a minute from now. Answers when it is, or that there are no slots or no free one.',
    needs: ['posts.read'],
    annotations: read,
    inputSchema: obj({ accountIds: strings('The accounts the post goes to; leave out for any.') }),
  },
  {
    name: 'social_report',
    title: 'How the accounts and posts are doing',
    description:
      'Followers now and how they changed over 7, 30 or 90 days, how many posts went out, what people did with them (likes, reposts, replies), the best posts, and when posts did best (only once there are enough posts to mean anything). The numbers are the networks’, as of the last time LiferOS asked them while it was open (it says when); a day it was not open has no number of its own. You cannot make it ask. Never guess a number it does not give.',
    needs: ['reports.read'],
    annotations: read,
    inputSchema: obj({ period: { type: 'integer', enum: [7, 30, 90], description: 'Days to look back (30 by default).' }, accountId: text('Only this account.') }),
  },
];

import type { AgentRef, PersonId } from '../../types/crm';
import { crmState, isPrivateSpace, requestApproval } from '../crm/store';
import { PROVIDERS } from '../social/providers';
import { metricsAskedAt } from '../social/metrics';
import { PERIODS, audienceSeries, bestTimes, followerChange, postRows, postedIn } from '../social/reports';
import { BUILTIN_VARIABLES, contextFor } from '../social/variables';
import { publishPost } from '../social/publisher';
import {
  duplicateOf,
  headline,
  isEditable,
  isHexColor,
  keepDone,
  limitsOf,
  newPostFields,
  nextFreeSlot,
  nextTagColor,
  parseHashtags,
  hashtagLine,
  parseWhen,
  partsOfMoment,
  problemsWith,
  searchText,
  calendarMoment,
  dayKey,
  tidy,
} from '../social/rules';
import { changePost, deleteGroups, deletePosts, deleteTag, deleteTemplates, ensureSocial, newGroupId, newPostId, newTagId, newTemplateId, saveGroup, saveMediaMeta, savePost, saveTag, saveTemplate, socialDevice, storeOf, withoutSecret } from '../social/store';
import type { HashtagGroup, PostPart, PostPoll, PostVersion, SocialAccount, SocialPost, SocialTag, SocialTemplate } from '../social/types';
// Plain JavaScript, shared with the server.
import { allows } from './areas.mjs';
import { Refused, SMALL, clean, validDay, type ConnectorJob, type People } from './shared';

/**
 * Social for AI apps (Settings → AI connections, area `social`; the tools are described in tools/social.mjs): the
 * person's posts, tags and pictures, worked on in this window as the person, with the same rules as their own buttons
 * (the same checks before a post can be scheduled, the same publisher). What an agent writes is marked as the agent's;
 * what becomes public (scheduling, posting now) follows what the person allowed: never, ask first (a request they
 * answer, in CRM → Notifications or on the post), or go ahead. An account's sign-in is never in an answer.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

class Work {
  constructor(
    readonly personId: PersonId,
    readonly people: People,
    readonly job: ConnectorJob,
  ) {}

  get c() {
    return this.job.connection;
  }

  get agent(): AgentRef {
    return { name: this.job.agent.name, ...(this.job.agent.via ? { via: this.job.agent.via } : {}), connectionId: this.c.id };
  }

  allows(need: string): boolean {
    return allows(this.c.access, 'social', need);
  }

  get who(): string {
    return this.c.actsFor || 'The person';
  }

  get publishing() {
    return this.c.access.social?.outward?.publishing ?? 'never';
  }

  get accounts(): SocialAccount[] {
    return socialDevice(this.personId).accounts;
  }

  get data() {
    return storeOf(this.personId).data;
  }

  /** What a post's words are counted as: the person's variables filled in, as of the time it goes out. */
  contextFor(post: Pick<SocialPost, 'scheduledAt'>) {
    return contextFor(socialDevice(this.personId).prefs.variables, post.scheduledAt);
  }
}

// ---- What the agent sees ---------------------------------------------------------------------------------

const STATUS_SAYS: Record<SocialPost['status'], string> = {
  draft: 'a draft: it will not be posted',
  scheduled: 'scheduled: it goes out at its time while LiferOS is open',
  publishing: 'being posted now, or waiting to try again on some account',
  published: 'posted',
  partly: 'posted to some accounts and not others',
  failed: 'did not post',
  missed: 'its time passed while LiferOS was closed; it waits for the person to decide',
};

const when = (iso: string | undefined) => (iso ? { at: `${partsOfMoment(iso).day} ${partsOfMoment(iso).time}`, iso } : undefined);

function accountView(a: SocialAccount) {
  const info = PROVIDERS[a.provider];
  const limits = limitsOf(a);
  return {
    ...pick(withoutSecret(a), ['id', 'name', 'handle']),
    network: info.name,
    signedIn: !a.needsSignIn,
    ...(a.paused ? { paused: true } : {}),
    accepts: { characters: limits.maxChars, pictures: limits.maxImages, threads: info.threads, laterMessagesAre: info.threadIs, laterMessagesCanHavePictures: info.laterMessagesTakePictures },
    // A sign-in that can't renew itself (LinkedIn's lasts about 60 days) says when it runs out.
    ...(info.auth === 'oauth' && a.secret.expiresAt && !a.secret.refreshToken && !a.secret.issuedAt ? { signInRunsOutAt: new Date(a.secret.expiresAt).toISOString() } : {}),
  };
}

function pick<T extends object, K extends keyof T>(value: T, keys: K[]): Pick<T, K> {
  return Object.fromEntries(keys.map((k) => [k, value[k]])) as Pick<T, K>;
}

const nameOf = (work: Work, id: string) => {
  const a = work.accounts.find((x) => x.id === id);
  return a ? { id, name: a.name, network: PROVIDERS[a.provider].name } : { id, name: 'a removed account' };
};

function summary(work: Work, post: SocialPost) {
  const tags = new Map(work.data.tags.map((t) => [t.id, t.name]));
  return {
    id: post.id,
    status: post.status,
    statusMeans: STATUS_SAYS[post.status],
    ...(post.scheduledAt || post.publishedAt ? { when: when(post.status === 'published' || post.status === 'partly' ? post.publishedAt ?? post.scheduledAt : post.scheduledAt) } : {}),
    text: headline(post, 200),
    ...(post.original.parts.length > 1 ? { messages: post.original.parts.length } : {}),
    accounts: post.accountIds.map((id) => nameOf(work, id)),
    ...(post.tagIds.length ? { tags: post.tagIds.map((id) => tags.get(id)).filter(Boolean) } : {}),
    ...(post.madeBy ? { madeBy: post.madeBy.agent } : {}),
    ...(post.request ? { waitingForPerson: post.request.want === 'publish-now' ? 'to post it now' : 'to schedule it' } : {}),
  };
}

function versionView(work: Work, version: PostVersion) {
  const media = new Map(work.data.media.map((m) => [m.id, m]));
  return version.parts.map((p) => ({
    text: p.text,
    ...(p.poll ? { poll: { question: p.poll.question, options: p.poll.options, days: p.poll.days } } : {}),
    ...(p.documentId ? { document: media.get(p.documentId)?.name ?? '(missing)' } : {}),
    ...(p.mediaIds.length ? { pictures: p.mediaIds.map((id) => ({ id, name: media.get(id)?.name, description: media.get(id)?.alt ?? '(none)' })) } : {}),
  }));
}

function detail(work: Work, post: SocialPost) {
  const problems = problemsWith(post, work.accounts, new Map(work.data.media.map((m) => [m.id, m])), work.contextFor(post));
  return {
    ...summary(work, post),
    messages: versionView(work, post.original),
    ...(Object.keys(post.versions).length ? { ownVersions: Object.fromEntries(Object.entries(post.versions).map(([id, v]) => [id, versionView(work, v)])) } : {}),
    ...(post.note ? { note: post.note } : {}),
    results: post.accountIds.map((id) => {
      const r = post.results[id];
      return { ...nameOf(work, id), state: r?.state ?? 'waiting', ...(r?.posted[0]?.url ? { link: r.posted[0].url } : {}), ...(r?.error ? { says: r.error } : {}), ...(r?.retryAt ? { nextTryAt: r.retryAt } : {}), ...(r?.needsSignIn ? { needsSigningIn: true } : {}) };
    }),
    problems: problems.map((p) => p.message),
    canGoOut: problems.length === 0,
  };
}

// ---- Reading what was asked ----------------------------------------------------------------------------

const postOf = (work: Work, id: unknown): SocialPost => {
  const post = work.data.posts.find((p) => p.id === clean(id, 120));
  if (!post) throw new Refused('There’s no post with that id. social_list_posts gives them.');
  return post;
};

function accountIdsFrom(work: Work, value: unknown): string[] {
  if (!Array.isArray(value) || !value.length) throw new Refused('accountIds is the list of accounts it goes to (social_list_accounts gives them).');
  const ids = [...new Set(value.map((v) => clean(v, 120)))];
  for (const id of ids) if (!work.accounts.some((a) => a.id === id)) throw new Refused(`There’s no account with the id “${id}”. social_list_accounts gives them.`);
  return ids;
}

/** A poll an agent wrote, as the composer keeps it: what is wrong with it is said when the post is checked. */
function pollFrom(value: unknown, i: number): PostPoll | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Refused(`Message ${i + 1}: poll is an object with a question and options.`);
  const raw = value as Args;
  if (!Array.isArray(raw.options)) throw new Refused(`Message ${i + 1}: a poll’s options are a list of two to four answers.`);
  return { question: clean(raw.question, 400), options: raw.options.slice(0, 8).map((o) => clean(o, 200)), days: Number(raw.days) || 3 };
}

function partsFrom(work: Work, value: unknown, label = 'parts'): PostPart[] {
  if (!Array.isArray(value) || !value.length) throw new Refused(`${label} is a list of messages: each has text, and may have pictureIds.`);
  if (value.length > 25) throw new Refused('A thread has 25 messages at most.');
  const media = new Set(work.data.media.map((m) => m.id));
  return value.map((raw, i) => {
    const item = (raw ?? {}) as Args;
    const mediaIds = Array.isArray(item.pictureIds) ? [...new Set(item.pictureIds.map((m) => clean(m, 120)))] : [];
    for (const id of mediaIds) if (!media.has(id)) throw new Refused(`Message ${i + 1}: there’s no picture with the id “${id}”. social_list_pictures gives them.`);
    const poll = pollFrom(item.poll, i);
    return { text: clean(item.text, 6000), mediaIds, ...(poll ? { poll } : {}) };
  });
}

function versionsFrom(work: Work, value: unknown, accountIds: string[]): Record<string, PostVersion> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new Refused('versions is an object: account id → list of messages.');
  const out: Record<string, PostVersion> = {};
  for (const [id, parts] of Object.entries(value as Record<string, unknown>)) {
    if (!accountIds.includes(id)) throw new Refused(`versions has an account (${id}) that the post doesn’t go to.`);
    out[id] = tidy({ parts: partsFrom(work, parts, `versions.${id}`) });
  }
  return out;
}

/** Tag ids for names: finds them, and adds the ones that don't exist when this connection may add tags. */
async function tagIdsFor(work: Work, names: unknown): Promise<{ ids: string[]; skipped: string[] }> {
  if (!Array.isArray(names)) return { ids: [], skipped: [] };
  const ids: string[] = [];
  const skipped: string[] = [];
  let tags = [...work.data.tags];
  for (const raw of names) {
    const name = clean(raw, 40);
    if (!name) continue;
    const found = tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (found) ids.push(found.id);
    else if (work.allows('tags.create')) {
      const tag: SocialTag = { id: newTagId(), name, color: nextTagColor(tags) };
      await saveTag(work.personId, tag);
      tags = [...tags, tag];
      ids.push(tag.id);
    } else skipped.push(name);
  }
  return { ids: [...new Set(ids)], skipped };
}

const problemsOf = (work: Work, post: SocialPost) => problemsWith(post, work.accounts, new Map(work.data.media.map((m) => [m.id, m])), work.contextFor(post)).map((p) => p.message);

// ---- Reading --------------------------------------------------------------------------------------------

function listAccounts(work: Work): Answer {
  const accounts = work.accounts.map(accountView);
  return { result: { accounts, note: accounts.length ? undefined : 'No accounts are added yet: the person adds them in Social → Accounts.' }, summary: `Listed ${accounts.length} social account${accounts.length === 1 ? '' : 's'}` };
}

function listPosts(work: Work, args: Args): Answer {
  const status = clean(args.status, 20);
  const from = args.from ? validDay(args.from) : undefined;
  const to = args.to ? validDay(args.to) : undefined;
  if ((args.from && !from) || (args.to && !to)) throw new Refused('from and to are days written YYYY-MM-DD.');
  const account = clean(args.accountId, 120);
  const tag = clean(args.tag, 40).toLowerCase();
  const tagId = tag ? work.data.tags.find((t) => t.name.toLowerCase() === tag)?.id : undefined;
  if (tag && !tagId) return { result: { total: 0, posts: [], note: `There’s no tag called “${clean(args.tag, 40)}”.` }, summary: 'Listed 0 posts' };
  const words = clean(args.search, 100).toLowerCase();
  const limit = Math.min(100, Math.max(1, Number(args.limit) || SMALL));
  const matches = work.data.posts.filter((p) => {
    if (status === 'needs-attention' ? !['failed', 'partly', 'missed'].includes(p.status) : status && p.status !== status) return false;
    if (account && !p.accountIds.includes(account)) return false;
    if (tagId && !p.tagIds.includes(tagId)) return false;
    if (words && !searchText(p).includes(words)) return false;
    if (from || to) {
      const at = calendarMoment(p);
      if (!at) return false;
      const day = dayKey(new Date(at));
      if ((from && day < from) || (to && day > to)) return false;
    }
    return true;
  });
  return { result: { total: matches.length, posts: matches.slice(0, limit).map((p) => summary(work, p)) }, summary: `Listed ${Math.min(limit, matches.length)} of ${matches.length} posts` };
}

function getPost(work: Work, args: Args): Answer {
  const post = postOf(work, args.postId);
  return { result: detail(work, post), summary: `Read a post (${post.status})` };
}

// ---- Writing --------------------------------------------------------------------------------------------

async function createPost(work: Work, args: Args): Promise<Answer> {
  const accountIds = accountIdsFrom(work, args.accountIds);
  const template = args.template !== undefined ? templateOf(work, args.template) : undefined;
  if (args.parts === undefined && !template) throw new Refused('Give the words as `parts`, or the name of a template to start from.');
  const parts = args.parts !== undefined ? partsFrom(work, args.parts) : template!.parts.map((p) => ({ text: p.text, mediaIds: [] }));
  const now = new Date().toISOString();
  const tags = await tagIdsFor(work, [...(Array.isArray(args.tags) ? args.tags : []), ...(template ? template.tagIds.map((id) => work.data.tags.find((t) => t.id === id)?.name).filter(Boolean) : [])]);
  const post: SocialPost = {
    id: newPostId(),
    ...newPostFields(accountIds, now),
    original: tidy({ parts }),
    versions: versionsFrom(work, args.versions, accountIds),
    tagIds: tags.ids,
    ...(clean(args.note, 1000) ? { note: clean(args.note, 1000) } : {}),
    madeBy: { agent: work.job.agent.name },
  };
  await savePost(work.personId, post);
  const problems = problemsOf(work, post);
  return {
    result: {
      ...summary(work, post),
      problems,
      ...(tags.skipped.length ? { skippedTags: tags.skipped, tagsNote: 'These tags don’t exist and this connection may not add tags.' } : {}),
      next: problems.length ? 'Fix the problems with social_update_post before it can be scheduled.' : 'It is a draft. social_schedule_post plans it (it follows what the person allowed).',
    },
    summary: `Wrote a draft post for ${accountIds.length} account${accountIds.length === 1 ? '' : 's'}`,
  };
}

async function updatePost(work: Work, args: Args): Promise<Answer> {
  const before = postOf(work, args.postId);
  if (!isEditable(before)) throw new Refused(`That post is ${STATUS_SAYS[before.status]}: it can’t be changed now.`);
  const accountIds = args.accountIds !== undefined ? accountIdsFrom(work, args.accountIds) : before.accountIds;
  const original = args.parts !== undefined ? tidy({ parts: partsFrom(work, args.parts) }) : before.original;
  const versions = args.versions !== undefined ? versionsFrom(work, args.versions, accountIds) : Object.fromEntries(Object.entries(before.versions).filter(([id]) => accountIds.includes(id)));
  const tags = args.tags !== undefined ? await tagIdsFor(work, args.tags) : null;
  const saved = await changePost(work.personId, before.id, (p) => {
    if (!isEditable(p)) return null;
    return {
      ...p,
      accountIds,
      original,
      versions,
      tagIds: tags ? tags.ids : p.tagIds,
      results: keepDone(p.results, accountIds),
      ...(args.note !== undefined ? { note: clean(args.note, 1000) || undefined } : {}),
      // A request for the old text no longer stands.
      request: undefined,
      updatedAt: new Date().toISOString(),
    };
  });
  if (!saved) throw new Refused('That post can’t be changed now.');
  return {
    result: { ...summary(work, saved), problems: problemsOf(work, saved), ...(tags?.skipped.length ? { skippedTags: tags.skipped } : {}) },
    summary: 'Changed a post',
  };
}

const NAMES = (work: Work, post: SocialPost) => post.accountIds.map((id) => nameOf(work, id)).map((a) => ('network' in a ? `${a.name} (${a.network})` : a.name)).join(', ');

/** Asks the person first (CRM → Notifications, and on the post), for what becomes public. */
async function askFirst(work: Work, post: SocialPost, want: 'schedule' | 'publish-now', atIso?: string): Promise<Answer> {
  const s = crmState();
  const own = s.spaces.find((sp) => sp.ownerId === work.personId && isPrivateSpace(sp)) ?? s.spaces.find((sp) => sp.ownerId === work.personId);
  if (!own) throw new Refused('LiferOS couldn’t ask the person right now: their CRM, where approvals are shown, isn’t open yet. Try again in a moment.');
  if (post.request) {
    const existing = s.notifications.find((n) => n.id === post.request?.notificationId && n.approval?.state === 'waiting');
    if (existing) {
      return { result: { done: false, waitingForApproval: true, requestId: existing.id, message: `${work.who} was already asked about this post and hasn’t answered. Don’t ask again; get_request tells what became of it.` }, summary: 'Already waiting for the person’s answer' };
    }
  }
  const named = NAMES(work, post);
  const line = want === 'publish-now' ? `wants to post this now on ${named}` : `wants to schedule a post on ${named} for ${atIso ? `${partsOfMoment(atIso).day} ${partsOfMoment(atIso).time}` : 'later'}`;
  const asked = requestApproval(
    work.personId,
    { spaceId: own.id },
    work.agent,
    { connectionId: work.c.id, action: 'publish_post', to: named, subject: want === 'publish-now' ? 'Post now' : `Schedule for ${atIso ? `${partsOfMoment(atIso).day} ${partsOfMoment(atIso).time}` : 'later'}`, text: headline(post, 400), details: { postId: post.id, want, ...(atIso ? { at: atIso } : {}) } },
    line,
  );
  await changePost(work.personId, post.id, (p) => ({ ...p, request: { agent: work.job.agent.name, want, notificationId: asked.id, at: new Date().toISOString() }, updatedAt: new Date().toISOString() }));
  return {
    result: { done: false, waitingForApproval: true, requestId: asked.id, message: `${work.who} was asked to approve it in LiferOS (CRM → Notifications, and on the post in Social). It happens when they do; get_request tells what became of it. Don’t ask again.` },
    summary: `Asked to ${line.replace(/^wants to /, '')} (waiting for approval)`,
  };
}

function mustBeReady(work: Work, post: SocialPost, needTime?: string): void {
  if (!isEditable(post)) throw new Refused(`That post is ${STATUS_SAYS[post.status]}.`);
  const problems = problemsOf(work, post);
  if (problems.length) throw new Refused(`It can’t go out as written: ${problems.join(' ')}`);
  if (needTime && Date.parse(needTime) <= Date.now()) throw new Refused('That time has passed. Pick a later one (social_schedule_post), or use social_publish_now.');
}

/** What approving does for a schedule: the post goes on the schedule. Used by the agent (when allowed) and the person's yes. */
export async function scheduleNow(personId: PersonId, postId: string, atIso: string, by?: string): Promise<SocialPost> {
  await ensureSocial(personId);
  const saved = await changePost(personId, postId, (p) => {
    if (!isEditable(p)) return null;
    return { ...p, status: 'scheduled', scheduledAt: atIso, results: keepDone(p.results, p.accountIds), request: undefined, ...(by && !p.madeBy ? { madeBy: { agent: by } } : {}), updatedAt: new Date().toISOString() };
  });
  if (!saved || saved.status !== 'scheduled') throw new Error('The post can’t be scheduled any more: it has gone out or been changed.');
  return saved;
}

/** Posts now, waiting a few seconds for it to go; answers how far it got. */
async function postNow(personId: PersonId, postId: string, wait = 4000): Promise<SocialPost | null> {
  const running = publishPost(personId, postId, { manual: true });
  const settled = await Promise.race([running.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), wait))]);
  void settled;
  return storeOf(personId).data.posts.find((p) => p.id === postId) ?? null;
}

async function schedulePost(work: Work, args: Args): Promise<Answer> {
  const post = postOf(work, args.postId);
  const wantsSlot = /^next[ -]?slot$/i.test(clean(args.at, 20));
  const at = wantsSlot ? nextFreeSlot(socialDevice(work.personId).prefs.slots, work.data.posts.filter((p) => p.id !== post.id), post.accountIds, Date.now()) : parseWhen(args.at);
  if (wantsSlot && !at) throw new Refused(socialDevice(work.personId).prefs.slots.length ? 'Every posting slot in the next months already has a post for these accounts.' : 'The person has no posting slots yet: give a time instead.');
  if (!at) throw new Refused('at is when it goes out, written "YYYY-MM-DD HH:MM" on the person’s clock (or an ISO time with a zone), or "next slot".');
  mustBeReady(work, post, at);
  if (work.publishing === 'never') throw new Refused('This connection doesn’t schedule or post: the person does that in Social. Leave it as a draft.');
  if (work.publishing === 'ask') return askFirst(work, post, 'schedule', at);
  const saved = await scheduleNow(work.personId, post.id, at, work.job.agent.name);
  return { result: { done: true, ...summary(work, saved) }, summary: `Scheduled a post for ${partsOfMoment(at).day} ${partsOfMoment(at).time}` };
}

async function publishNow(work: Work, args: Args): Promise<Answer> {
  const post = postOf(work, args.postId);
  mustBeReady(work, post);
  if (work.publishing === 'never') throw new Refused('This connection doesn’t schedule or post: the person does that in Social. Leave it as a draft.');
  if (work.publishing === 'ask') return askFirst(work, post, 'publish-now');
  const after = await postNow(work.personId, post.id);
  if (!after) throw new Refused('The post is gone.');
  return {
    result: { done: after.status === 'published', ...summary(work, after), results: detail(work, after).results, ...(after.status === 'publishing' ? { note: 'Still going out. social_get_post shows how it ended.' } : {}) },
    summary: `Posted now: ${after.status}`,
  };
}

/** The person said yes to an agent's request (executor.approveRequest). */
export async function approveSocialRequest(personId: PersonId, details: Record<string, string>): Promise<void> {
  const data = await ensureSocial(personId);
  const post = data.posts.find((p) => p.id === details.postId);
  if (!post) throw new Error('The post isn’t in LiferOS any more.');
  if (!isEditable(post)) throw new Error('The post has gone out or been changed since it was asked about.');
  const problems = problemsWith(post, socialDevice(personId).accounts, new Map(data.media.map((m) => [m.id, m])), contextFor(socialDevice(personId).prefs.variables, details.want === 'schedule' ? details.at : undefined));
  if (problems.length) throw new Error(`It can’t go out as written: ${problems.map((p) => p.message).join(' ')}`);
  if (details.want === 'schedule') {
    if (!details.at || Date.parse(details.at) <= Date.now()) throw new Error('The time it was to go out has passed. Schedule it again for a later time.');
    await scheduleNow(personId, post.id, details.at);
    return;
  }
  await changePost(personId, post.id, (p) => ({ ...p, request: undefined }));
  const after = await postNow(personId, post.id, 25_000);
  if (after?.status === 'failed') throw new Error(Object.values(after.results).find((r) => r.error)?.error ?? 'It didn’t post.');
}

async function unschedule(work: Work, args: Args): Promise<Answer> {
  const post = postOf(work, args.postId);
  if (post.status !== 'scheduled') throw new Refused(`That post is ${STATUS_SAYS[post.status]}: it isn’t on the schedule.`);
  const saved = await changePost(work.personId, post.id, (p) => (p.status === 'scheduled' ? { ...p, status: 'draft', updatedAt: new Date().toISOString() } : null));
  if (!saved || saved.status !== 'draft') throw new Refused(`That post is ${STATUS_SAYS[post.status]}: it isn’t on the schedule.`);
  return { result: summary(work, saved), summary: 'Took a post off the schedule' };
}

async function duplicate(work: Work, args: Args): Promise<Answer> {
  const post = postOf(work, args.postId);
  const copy: SocialPost = { ...duplicateOf(post, newPostId(), new Date().toISOString()), madeBy: { agent: work.job.agent.name } };
  await savePost(work.personId, copy);
  return { result: summary(work, copy), summary: 'Copied a post to a new draft' };
}

async function deletePost(work: Work, args: Args): Promise<Answer> {
  const post = postOf(work, args.postId);
  if (post.status === 'publishing') throw new Refused('That post is going out right now: wait until it has finished.');
  const out = post.accountIds.filter((id) => post.results[id]?.state === 'done').length;
  await deletePosts(work.personId, [post.id]);
  return {
    result: { deleted: true, ...(out ? { note: 'It stays on the networks it was posted to: this only removed it from LiferOS.' } : {}) },
    summary: 'Deleted a post',
  };
}

// ---- Tags and pictures ---------------------------------------------------------------------------------

function tagOf(work: Work, name: unknown): SocialTag {
  const tag = work.data.tags.find((t) => t.name.toLowerCase() === clean(name, 40).toLowerCase());
  if (!tag) throw new Refused(`There’s no tag called “${clean(name, 40)}”. social_list_tags gives them.`);
  return tag;
}

function listTags(work: Work): Answer {
  const tags = work.data.tags.map((t) => ({ name: t.name, color: t.color, posts: work.data.posts.filter((p) => p.tagIds.includes(t.id)).length }));
  return { result: { tags }, summary: `Listed ${tags.length} tags` };
}

async function createTag(work: Work, args: Args): Promise<Answer> {
  const name = clean(args.name, 40);
  if (!name) throw new Refused('A tag needs a name.');
  const same = work.data.tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (same) return { result: { name: same.name, color: same.color, alreadyThere: true }, summary: `The tag “${same.name}” was already there` };
  const color = args.color !== undefined ? clean(args.color, 7).replace(/^#/, '') : undefined;
  if (color !== undefined && !isHexColor(color)) throw new Refused('color is six hex digits, like 2BB673.');
  const tag: SocialTag = { id: newTagId(), name, color: (color ?? nextTagColor(work.data.tags)).toUpperCase() };
  await saveTag(work.personId, tag);
  return { result: { name: tag.name, color: tag.color }, summary: `Added the tag “${tag.name}”` };
}

async function updateTag(work: Work, args: Args): Promise<Answer> {
  const tag = tagOf(work, args.tag);
  const name = args.name !== undefined ? clean(args.name, 40) : tag.name;
  if (!name) throw new Refused('A tag needs a name.');
  if (name.toLowerCase() !== tag.name.toLowerCase() && work.data.tags.some((t) => t.name.toLowerCase() === name.toLowerCase())) throw new Refused(`There’s already a tag called “${name}”.`);
  const color = args.color !== undefined ? clean(args.color, 7).replace(/^#/, '') : tag.color;
  if (!isHexColor(color)) throw new Refused('color is six hex digits, like 2BB673.');
  await saveTag(work.personId, { ...tag, name, color: color.toUpperCase() });
  return { result: { name, color: color.toUpperCase() }, summary: `Changed the tag “${tag.name}”` };
}

async function removeTag(work: Work, args: Args): Promise<Answer> {
  const tag = tagOf(work, args.tag);
  await deleteTag(work.personId, tag.id);
  return { result: { deleted: tag.name }, summary: `Deleted the tag “${tag.name}”` };
}

function listPictures(work: Work): Answer {
  const used = (id: string) => work.data.posts.filter((p) => [p.original, ...Object.values(p.versions)].some((v) => v.parts.some((part) => part.mediaIds.includes(id)))).length;
  const pictures = work.data.media.filter((m) => m.type.startsWith('image/')).map((m) => ({ id: m.id, name: m.name, type: m.type, kb: Math.max(1, Math.round(m.size / 1024)), ...(m.width && m.height ? { size: `${m.width}×${m.height}` } : {}), description: m.alt ?? '(none yet)', usedInPosts: used(m.id) }));
  return { result: { pictures, note: 'Pictures are added by the person in Social → Pictures.' }, summary: `Listed ${pictures.length} pictures` };
}

async function describePicture(work: Work, args: Args): Promise<Answer> {
  const meta = work.data.media.find((m) => m.id === clean(args.pictureId, 120));
  if (!meta) throw new Refused('There’s no picture with that id. social_list_pictures gives them.');
  const alt = clean(args.description, 1500);
  await saveMediaMeta(work.personId, { ...meta, alt: alt || undefined });
  return { result: { id: meta.id, description: alt || '(cleared)' }, summary: `Described “${meta.name}”` };
}

// ---- Library, slots and reports ------------------------------------------------------------------------

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function templateOf(work: Work, name: unknown): SocialTemplate {
  const found = work.data.templates.find((t) => t.name.toLowerCase() === clean(name, 60).toLowerCase());
  if (!found) throw new Refused(`There’s no template called “${clean(name, 60)}”. social_list_library gives them.`);
  return found;
}

function groupOf(work: Work, name: unknown): HashtagGroup {
  const found = work.data.groups.find((g) => g.name.toLowerCase() === clean(name, 60).toLowerCase());
  if (!found) throw new Refused(`There’s no hashtag group called “${clean(name, 60)}”. social_list_library gives them.`);
  return found;
}

function listLibrary(work: Work): Answer {
  const prefs = socialDevice(work.personId).prefs;
  const tagName = (id: string) => work.data.tags.find((t) => t.id === id)?.name;
  return {
    result: {
      templates: work.data.templates.map((t) => ({ name: t.name, messages: t.parts.map((p) => p.text), tags: t.tagIds.map(tagName).filter(Boolean) })),
      hashtagGroups: work.data.groups.map((g) => ({ name: g.name, hashtags: hashtagLine(g.tags) })),
      variables: prefs.variables.map((v) => ({ use: '{{' + v.name + '}}', value: v.value })),
      variablesLiferOSKnows: Object.entries(BUILTIN_VARIABLES).map(([name, says]) => ({ use: '{{' + name + '}}', says })),
      postingSlots: prefs.slots.map((s) => ({ weekday: WEEKDAYS[s.day], time: s.time })),
    },
    summary: `Read the library (${work.data.templates.length} templates, ${work.data.groups.length} hashtag groups)`,
  };
}

async function saveTemplateTool(work: Work, args: Args): Promise<Answer> {
  const name = clean(args.name, 60);
  if (!name) throw new Refused('A template needs a name.');
  const parts = partsFrom(work, args.parts).map((p) => ({ text: p.text, mediaIds: [] as string[] }));
  if (!parts.some((p) => p.text)) throw new Refused('A template needs some words.');
  const same = work.data.templates.find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (same && !work.allows('library.edit')) throw new Refused(`There’s already a template called “${same.name}”, and this connection may add templates but not change them.`);
  // What a change leaves out stays: a template changed without `tags` keeps its tags.
  const tagIds: string[] = args.tags === undefined && same ? [...same.tagIds] : [];
  for (const raw of Array.isArray(args.tags) ? args.tags : []) {
    const tag = work.data.tags.find((t) => t.name.toLowerCase() === clean(raw, 40).toLowerCase());
    if (!tag) throw new Refused(`There’s no tag called “${clean(raw, 40)}”: it has to exist before a template can use it.`);
    tagIds.push(tag.id);
  }
  const now = new Date().toISOString();
  await saveTemplate(work.personId, { id: same?.id ?? newTemplateId(), name: same?.name ?? name, parts, tagIds: [...new Set(tagIds)], createdAt: same?.createdAt ?? now, updatedAt: now });
  return { result: { saved: same?.name ?? name, changed: Boolean(same) }, summary: `${same ? 'Changed' : 'Saved'} the template “${same?.name ?? name}”` };
}

async function deleteTemplateTool(work: Work, args: Args): Promise<Answer> {
  const template = templateOf(work, args.name);
  await deleteTemplates(work.personId, [template.id]);
  return { result: { deleted: template.name }, summary: `Deleted the template “${template.name}”` };
}

async function saveGroupTool(work: Work, args: Args): Promise<Answer> {
  const name = clean(args.name, 60);
  if (!name) throw new Refused('A hashtag group needs a name.');
  const given = Array.isArray(args.hashtags) ? args.hashtags.map((h) => clean(h, 80)).join(' ') : clean(args.hashtags, 2000);
  const tags = parseHashtags(given);
  if (!tags.length) throw new Refused('There are no hashtags in that: letters, digits and underscores only, and not just numbers.');
  const same = work.data.groups.find((g) => g.name.toLowerCase() === name.toLowerCase());
  if (same && !work.allows('library.edit')) throw new Refused(`There’s already a hashtag group called “${same.name}”, and this connection may add groups but not change them.`);
  await saveGroup(work.personId, { id: same?.id ?? newGroupId(), name: same?.name ?? name, tags });
  return { result: { saved: same?.name ?? name, hashtags: hashtagLine(tags), changed: Boolean(same) }, summary: `${same ? 'Changed' : 'Saved'} the hashtag group “${same?.name ?? name}”` };
}

async function deleteGroupTool(work: Work, args: Args): Promise<Answer> {
  const group = groupOf(work, args.name);
  await deleteGroups(work.personId, [group.id]);
  return { result: { deleted: group.name }, summary: `Deleted the hashtag group “${group.name}”` };
}

function nextSlotTool(work: Work, args: Args): Answer {
  const slots = socialDevice(work.personId).prefs.slots;
  const ids = Array.isArray(args.accountIds) && args.accountIds.length ? accountIdsFrom(work, args.accountIds) : work.accounts.map((a) => a.id);
  const found = nextFreeSlot(slots, work.data.posts, ids, Date.now());
  if (!found) return { result: { found: false, note: slots.length ? 'Every posting slot in the next months already has a post for these accounts.' : 'The person has no posting slots yet.' }, summary: 'No free posting slot' };
  const parts = partsOfMoment(found);
  return { result: { found: true, at: parts.day + ' ' + parts.time, weekday: WEEKDAYS[new Date(found).getDay()], iso: found }, summary: `The next free slot is ${parts.day} ${parts.time}` };
}

function reportTool(work: Work, args: Args): Answer {
  const period = (PERIODS as readonly number[]).includes(Number(args.period)) ? Number(args.period) : 30;
  const accountId = clean(args.accountId, 120);
  if (accountId && !work.accounts.some((a) => a.id === accountId)) throw new Refused('There’s no account with that id. social_list_accounts gives them.');
  const accounts = accountId ? work.accounts.filter((a) => a.id === accountId) : work.accounts;
  const today = new Date(Date.now());
  const { series } = audienceSeries(work.data.audience, accounts.map((a) => a.id), period, today);
  const rows = postRows(work.data.posts, work.data.stats, work.accounts, period, today, accountId || undefined);
  const best = bestTimes(rows, (d) => WEEKDAYS[d]!);
  const asked = metricsAskedAt(work.personId);
  return {
    result: {
      periodDays: period,
      numbersAsOf: asked ? new Date(asked).toISOString() : 'LiferOS has not asked the networks yet, so there are no numbers.',
      followers: series.map((s, i) => ({ account: accounts[i]!.name, network: PROVIDERS[accounts[i]!.provider].name, ...(followerChange(s.values) ?? { now: 'no number yet' }) })),
      postsThatWentOut: postedIn(work.data.posts, period, today, accountId || undefined),
      postsWithNumbers: rows.length,
      totals: rows.reduce((t, r) => ({ likes: t.likes + r.stats.likes, reposts: t.reposts + r.stats.reposts, replies: t.replies + r.stats.replies }), { likes: 0, reposts: 0, replies: 0 }),
      bestPosts: rows.slice(0, 5).map((r) => ({ text: headline(r.post, 120), account: r.account?.name, likes: r.stats.likes, reposts: r.stats.reposts, replies: r.stats.replies, id: r.post.id })),
      whenPostsDoBest: best.enough ? (best.sentences.length ? best.sentences : ['No day or time stands out yet.']) : ['Not enough posts with numbers yet to say.'],
    },
    summary: `Read the report for ${period} days`,
  };
}

// ---- One call -------------------------------------------------------------------------------------------

/** Runs one of Social's tools (its rights are checked by the caller, mayUse). */
export async function runSocialTool(personId: PersonId, people: People, job: ConnectorJob): Promise<Answer> {
  await ensureSocial(personId);
  const work = new Work(personId, people, job);
  const args = job.args ?? {};
  switch (job.tool) {
    case 'social_list_accounts':
      return listAccounts(work);
    case 'social_list_posts':
      return listPosts(work, args);
    case 'social_get_post':
      return getPost(work, args);
    case 'social_create_post':
      return createPost(work, args);
    case 'social_update_post':
      return updatePost(work, args);
    case 'social_schedule_post':
      return schedulePost(work, args);
    case 'social_publish_now':
      return publishNow(work, args);
    case 'social_unschedule_post':
      return unschedule(work, args);
    case 'social_duplicate_post':
      return duplicate(work, args);
    case 'social_delete_post':
      return deletePost(work, args);
    case 'social_list_tags':
      return listTags(work);
    case 'social_create_tag':
      return createTag(work, args);
    case 'social_update_tag':
      return updateTag(work, args);
    case 'social_delete_tag':
      return removeTag(work, args);
    case 'social_list_pictures':
      return listPictures(work);
    case 'social_describe_picture':
      return describePicture(work, args);
    case 'social_list_library':
      return listLibrary(work);
    case 'social_save_template':
      return saveTemplateTool(work, args);
    case 'social_delete_template':
      return deleteTemplateTool(work, args);
    case 'social_save_hashtag_group':
      return saveGroupTool(work, args);
    case 'social_delete_hashtag_group':
      return deleteGroupTool(work, args);
    case 'social_next_slot':
      return nextSlotTool(work, args);
    case 'social_report':
      return reportTool(work, args);
    default:
      throw new Refused(`LiferOS doesn’t know ${job.tool}.`);
  }
}

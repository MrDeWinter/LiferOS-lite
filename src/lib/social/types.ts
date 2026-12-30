import type { PersonId } from '../../types';

/**
 * Social (Workspace → Social): what the person posts, to which accounts, and when. Written from
 * docs/social/behaviour-spec.md. Accounts and their sign-ins stay on this device; posts, tags and pictures are
 * kept in this browser (store.ts).
 */

export type SocialProviderId = 'mastodon' | 'bluesky' | 'x' | 'linkedin' | 'facebook' | 'threads' | 'telegram' | 'discord' | 'instagram';

/** What the person gave to sign an account in. Kept on this device only, and never in any answer to an agent. */
export interface SocialSecret {
  /** Mastodon: an access token made in the server's Preferences → Development. */
  token?: string;
  /** Bluesky: an app password made in Settings → Privacy and security → App passwords. */
  appPassword?: string;
  /** Telegram: the bot's token (from @BotFather) and the channel or chat it posts to (@name or a number). */
  botToken?: string;
  chatId?: string;
  /** Discord: a channel's webhook address (Integrations → Webhooks). Whoever has it can post there, so it is kept like a password. */
  webhookUrl?: string;
  /** Threads: when this sign-in was made or last renewed (milliseconds since 1970); it renews itself after a day. */
  issuedAt?: number;
  // X, LinkedIn, Facebook and Threads sign in with OAuth, with the person's own developer app:
  clientId?: string;
  clientSecret?: string;
  accessToken?: string;
  refreshToken?: string;
  /** When the access token runs out (milliseconds since 1970). It is renewed by itself where the network allows it. */
  expiresAt?: number;
  /** X and LinkedIn: who the account is on the network. */
  userId?: string;
  username?: string;
  /** Facebook: the Page this account posts to. */
  pageId?: string;
}

export interface SocialAccount {
  id: string;
  provider: SocialProviderId;
  /** What the network calls them: @name@server, name.bsky.social. */
  handle: string;
  /** The name shown on their profile. */
  name: string;
  picture?: string;
  /** Mastodon: the server's address, https://example.social */
  server?: string;
  /** Where their profile is on the web. */
  profileUrl?: string;
  /** What this account's own server accepts, when it says (a Mastodon server sets its own length). */
  limits?: { maxChars?: number; maxImages?: number };
  addedAt: string;
  /** The network stopped accepting the sign-in: the account has to be signed in again before it can post. */
  needsSignIn?: boolean;
  /** Skipped by the publisher while true (the person's pause). */
  paused?: boolean;
  secret: SocialSecret;
}

/** A poll on the first message of a post (LinkedIn): a question, two to four answers, and how long it stays open. */
export interface PostPoll {
  question: string;
  options: string[];
  /** 1, 3, 7 or 14. */
  days: number;
}

/** One message of a post: the first is the post, the rest are the replies that make it a thread. */
export interface PostPart {
  text: string;
  mediaIds: string[];
  /** A poll goes with the words and replaces pictures: a message has pictures, a poll or a document, never two of them. */
  poll?: PostPoll;
  /** A document (PDF or Office file) from the library, shown on LinkedIn as a swipeable post. */
  documentId?: string;
}

/** What one account's version of a post says. */
export interface PostVersion {
  parts: PostPart[];
}

/** A message already on the network: what the next part of a thread replies to. */
export interface PostedPart {
  id: string;
  /** Bluesky needs the record's address and content id to reply to it. */
  uri?: string;
  cid?: string;
  url?: string;
}

export type ResultState = 'waiting' | 'done' | 'failed';

export interface AccountResult {
  state: ResultState;
  /** The parts that are already on the network, in order. A retry carries on after them and never posts them again. */
  posted: PostedPart[];
  attempts: number;
  /** When the first try began: the messages are stamped from it, so a try that may have gone through can be found again. */
  startedAt?: string;
  error?: string;
  /** A rate limit or a network hiccup: LiferOS tries again then. */
  retryAt?: string;
  /** The network no longer accepts this account's sign-in. */
  needsSignIn?: boolean;
  at?: string;
}

export type PostStatus =
  /** Being written; nothing happens at a time. */
  | 'draft'
  /** Will go out at `scheduledAt`. */
  | 'scheduled'
  /** Going out now. */
  | 'publishing'
  | 'published'
  /** Went to some accounts and not others. */
  | 'partly'
  | 'failed'
  /** Its time came while LiferOS was closed, and too long ago to post without asking. */
  | 'missed';

/** Who made a post, when it wasn't the person: an agent in The Company or an AI app. */
export interface PostMaker {
  agent: string;
}

/** An agent asked to schedule or post this, and the person hasn't answered yet. */
export interface PostRequest {
  agent: string;
  /** What it asked for: to go out at `scheduledAt`, or now. */
  want: 'schedule' | 'publish-now';
  /** The notification (CRM → Notifications) the person answers it with. */
  notificationId?: string;
  at: string;
}

export interface SocialPost {
  id: string;
  status: PostStatus;
  createdAt: string;
  updatedAt: string;
  /** When it goes out (an exact moment, UTC). */
  scheduledAt?: string;
  publishedAt?: string;
  accountIds: string[];
  original: PostVersion;
  /** Accounts that say it differently. An account without its own version uses the original. */
  versions: Record<string, PostVersion>;
  tagIds: string[];
  results: Record<string, AccountResult>;
  /** A note for the person's own use; never sent. */
  note?: string;
  madeBy?: PostMaker;
  request?: PostRequest;
  /** One LiferOS window publishes a post at a time; another takes over when the lease has run out. */
  lease?: { by: string; until: string };
}

export interface SocialTag {
  id: string;
  name: string;
  /** Six hex digits, no #. */
  color: string;
}

export interface SocialMedia {
  id: string;
  name: string;
  type: string;
  size: number;
  width?: number;
  height?: number;
  /** What a screen reader says for the picture; networks show it too. */
  alt?: string;
  createdAt: string;
}

/** A word the person wrote once to use in many posts: {{name}} becomes its value when the post goes out. */
export interface SocialVariable {
  /** Letters, digits and underscores, lower case. */
  name: string;
  value: string;
}

/** A time of the week a post can be queued for: the next free one is used by "Next free slot". */
export interface PostingSlot {
  id: string;
  /** 0 is Sunday, as Date.getDay() counts. */
  day: number;
  /** 24-hour "HH:MM" on the person's clock. */
  time: string;
}

/** The person's own choices for Social, kept with the account list on this device. */
export interface SocialPrefs {
  /** Accounts that are ticked when a new post starts. */
  defaultAccountIds: string[];
  variables: SocialVariable[];
  slots: PostingSlot[];
}

export interface SocialDevice {
  accounts: SocialAccount[];
  prefs: SocialPrefs;
}

export type SocialOwner = PersonId;

/** What a network says about a post, once checked: the reasons a post can't go out, said plainly. */
export interface PostProblem {
  /** The account it concerns; none for the whole post. */
  accountId?: string;
  message: string;
}

/** A post to start from: words (and tags) that come up again and again. */
export interface SocialTemplate {
  id: string;
  name: string;
  parts: PostPart[];
  tagIds: string[];
  createdAt: string;
  updatedAt: string;
}

/** A named set of hashtags, put into a post in one go. Without the # signs. */
export interface HashtagGroup {
  id: string;
  name: string;
  tags: string[];
}

/** How many people followed an account on a day, as the network said when LiferOS asked. */
export interface AudiencePoint {
  /** `<account id>:<YYYY-MM-DD>` */
  id: string;
  accountId: string;
  day: string;
  followers: number;
  following?: number;
  posts?: number;
}

/** What people did with one of LiferOS's posts, the last time LiferOS asked the network. */
export interface PostStats {
  /** `<account id>:<post id>` */
  id: string;
  accountId: string;
  postId: string;
  likes: number;
  reposts: number;
  replies: number;
  /** When it was measured. */
  at: string;
}

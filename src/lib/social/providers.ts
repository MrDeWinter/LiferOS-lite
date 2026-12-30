import type { SocialProviderId } from './types';

/**
 * The networks Social can post to, and what each accepts. These are the networks' own published limits, kept in one
 * place so the editor, the checks before scheduling and the agents' tools all say the same.
 */
export interface ProviderInfo {
  id: SocialProviderId;
  name: string;
  /** The longest message, in characters as people count them. */
  maxChars: number;
  maxImages: number;
  /** An image the network accepts is at most this many bytes. */
  maxImageBytes: number;
  /** Image types the network accepts. */
  imageTypes: readonly string[];
  /** Messages can follow each other as a thread. */
  threads: boolean;
  /** How the account is signed in, said in a line. */
  signInWith: string;
  /** A message may have no words if it has a picture. */
  pictureAlone: boolean;
  /** How an account is signed in: a token or password the person pastes, or OAuth through their own developer app. */
  auth: 'token' | 'oauth';
  /** What a later message of a thread is on this network: a reply to the one before, or a comment on the first post. */
  threadIs: 'replies' | 'comments';
  /** A later message of a thread can carry pictures (a comment can't). */
  laterMessagesTakePictures: boolean;
  /** The first message can be a poll. */
  polls: boolean;
  /** The first message can be a document (PDF, Word, PowerPoint) that people page through. */
  documents: boolean;
  /** Why no pictures can go (when maxImages is 0), in a few words, for the reason said to the person. */
  noPictures?: string;
  /** A post has to have a picture: words alone aren't a post here (Instagram). */
  needsPicture?: boolean;
  /** The network fetches pictures itself from a public address, so each is handed over through the online outbox (outbox.ts). */
  pictureUrls?: boolean;
  /** Pictures wider or taller than this many pixels are made smaller. */
  maxPictureSide?: number;
  /** The widest and tallest shape a picture may have, as width divided by height. */
  pictureRatio?: { min: number; max: number; words: string };
  /** At most this many #hashtags in a message. */
  maxHashtags?: number;
}

/** The documents LinkedIn takes: PDF, Word and PowerPoint, up to 100 MB and 300 pages. LiferOS sends up to 25 MB. */
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

export const PROVIDERS: Record<SocialProviderId, ProviderInfo> = {
  mastodon: {
    id: 'mastodon',
    name: 'Mastodon',
    // 500 is the default; servers set their own, and the real limit is read when the account is added.
    maxChars: 500,
    maxImages: 4,
    maxImageBytes: 16 * 1024 * 1024,
    imageTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
    threads: true,
    signInWith: 'an access token from your server',
    pictureAlone: true,
    auth: 'token',
    threadIs: 'replies',
    laterMessagesTakePictures: true,
    polls: false,
    documents: false,
  },
  bluesky: {
    id: 'bluesky',
    name: 'Bluesky',
    maxChars: 300,
    maxImages: 4,
    // Bluesky refuses a picture over about 1 MB, so pictures are made smaller before they go.
    maxImageBytes: 950 * 1024,
    imageTypes: ['image/jpeg', 'image/png', 'image/webp'],
    threads: true,
    signInWith: 'an app password',
    pictureAlone: true,
    auth: 'token',
    threadIs: 'replies',
    laterMessagesTakePictures: true,
    polls: false,
    documents: false,
  },
  x: {
    id: 'x',
    name: 'X',
    // Counted the way X counts: an address is 23, and emoji and Chinese, Japanese or Korean characters are 2 each.
    maxChars: 280,
    maxImages: 4,
    maxImageBytes: 5 * 1024 * 1024,
    imageTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
    threads: true,
    signInWith: 'your own X app (Client ID)',
    pictureAlone: true,
    auth: 'oauth',
    threadIs: 'replies',
    laterMessagesTakePictures: true,
    polls: false,
    documents: false,
  },
  linkedin: {
    id: 'linkedin',
    name: 'LinkedIn',
    maxChars: 3000,
    maxImages: 4,
    maxImageBytes: 8 * 1024 * 1024,
    imageTypes: ['image/jpeg', 'image/png', 'image/gif'],
    threads: true,
    signInWith: 'your own LinkedIn app (Client ID and Secret)',
    pictureAlone: true,
    auth: 'oauth',
    threadIs: 'comments',
    laterMessagesTakePictures: false,
    polls: true,
    documents: true,
  },
  facebook: {
    id: 'facebook',
    name: 'Facebook Page',
    maxChars: 5000,
    maxImages: 4,
    maxImageBytes: 4 * 1024 * 1024,
    imageTypes: ['image/jpeg', 'image/png', 'image/gif'],
    threads: true,
    signInWith: 'your own Meta app (App ID and Secret)',
    pictureAlone: true,
    auth: 'oauth',
    threadIs: 'comments',
    laterMessagesTakePictures: false,
    polls: false,
    documents: false,
  },
  threads: {
    id: 'threads',
    name: 'Threads',
    // Counted the way Threads counts: an emoji by its bytes (lengthOn). Text posts only.
    maxChars: 500,
    maxImages: 0,
    maxImageBytes: 8 * 1024 * 1024,
    imageTypes: ['image/jpeg', 'image/png'],
    threads: true,
    signInWith: 'your own Threads app (App ID and Secret)',
    pictureAlone: false,
    auth: 'oauth',
    threadIs: 'replies',
    laterMessagesTakePictures: false,
    polls: false,
    documents: false,
    noPictures: 'Threads only takes a picture from a public web address, which LiferOS can’t give it yet',
  },
  telegram: {
    id: 'telegram',
    name: 'Telegram',
    maxChars: 4096,
    maxImages: 4,
    maxImageBytes: 10 * 1024 * 1024,
    imageTypes: ['image/jpeg', 'image/png'],
    threads: true,
    signInWith: 'a bot token and a channel',
    pictureAlone: true,
    auth: 'token',
    threadIs: 'replies',
    laterMessagesTakePictures: true,
    polls: false,
    documents: false,
  },
  discord: {
    id: 'discord',
    name: 'Discord',
    maxChars: 2000,
    maxImages: 4,
    maxImageBytes: 8 * 1024 * 1024,
    imageTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
    // A webhook can't answer an earlier message, so a thread would only be separate messages.
    threads: false,
    signInWith: 'a channel’s webhook address',
    pictureAlone: true,
    auth: 'token',
    threadIs: 'replies',
    laterMessagesTakePictures: true,
    polls: false,
    documents: false,
  },
  instagram: {
    id: 'instagram',
    name: 'Instagram',
    maxChars: 2200,
    // A carousel holds ten.
    maxImages: 10,
    maxImageBytes: 8 * 1024 * 1024,
    // Instagram takes JPEG only; a PNG or WebP picture is made into one when the post goes out (a GIF would lose its movement).
    imageTypes: ['image/jpeg', 'image/png', 'image/webp'],
    // It can't answer an earlier message without a further permission, so a post is one message.
    threads: false,
    signInWith: 'your own Instagram app (App ID and Secret)',
    pictureAlone: true,
    auth: 'oauth',
    threadIs: 'comments',
    laterMessagesTakePictures: false,
    polls: false,
    documents: false,
    needsPicture: true,
    pictureUrls: true,
    maxPictureSide: 1440,
    pictureRatio: { min: 0.8, max: 1.91, words: 'between 4:5 (tall) and 1.91:1 (wide)' },
    maxHashtags: 30,
  },
};

export const PROVIDER_LIST = Object.values(PROVIDERS);

export const providerName = (id: SocialProviderId) => PROVIDERS[id]?.name ?? id;

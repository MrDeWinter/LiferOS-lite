// Telegram for LiferOS's social relay: a bot (made with @BotFather) that is an admin of the person's channel, or a member of
// their group, posts for them. There is no sign-in window: the person pastes the bot's token and says which channel, and
// the token only ever goes to api.telegram.org. Written from Telegram's public Bot API documentation. Messages are plain
// text (no markup, so nothing in a post can be misread as formatting); a thread is replies in the same chat; one picture is
// a photo with the words as its caption, several are an album; words too long for a caption follow the pictures as a
// message of their own. A bot can't read how many people saw a message, so Reports has the channel's members only.

import { call, endpointOf, outcome, text } from './common.mjs';

const API = () => endpointOf('telegram', 'api', 'https://api.telegram.org');
const WHO = 'Telegram';
const TOKEN = /^\d{5,}:[A-Za-z0-9_-]{20,}$/;
const CAPTION_MAX = 1024;

/** The bot's token and the chat it posts to, checked for shape. A malformed token never reaches a request address. */
function credentials(secret) {
  const token = text(secret?.botToken, 200).trim();
  // "@channel", a number (-100… for channels and groups), or a t.me link to a public channel.
  const chat = text(secret?.chatId, 120).trim().replace(/^https?:\/\/(t|telegram)\.me\//i, '@').replace(/\/.*$/, '');
  if (!TOKEN.test(token) || !chat) throw outcome('sign-in', 'Telegram doesn’t have a bot and a channel for this account. Add it again.');
  return { token, chat: /^-?\d+$/.test(chat) ? chat : chat.startsWith('@') ? chat : `@${chat}` };
}

const bot = (token, method, init) => call(`${API()}/bot${token}/${method}`, init);
const asJson = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** What Telegram's refusal means: its own words where they help the person fix it. */
function failure(res, hint = '') {
  const code = res.json?.error_code ?? res.status;
  const said = text(res.json?.description, 300);
  if (code === 401) return outcome('sign-in', 'Telegram no longer accepts this bot’s token. Make a new one with @BotFather and add the account again.');
  if (code === 429) return outcome('rate-limit', 'Telegram says to slow down.', Number(res.json?.parameters?.retry_after) || 30);
  if (code >= 500) return outcome('temporary', 'Telegram had a problem. LiferOS tries again shortly.');
  return outcome('rejected', `Telegram refused it${said ? `: ${said}` : ` (${code})`}.${hint}`);
}

/** Where a message is on the web: public channels by name, others by their number (members only). */
function linkTo(chat, id) {
  if (chat.startsWith('@')) return `https://t.me/${chat.slice(1)}/${id}`;
  const digits = chat.replace(/^-100/, '').replace(/^-/, '');
  return chat.startsWith('-100') ? `https://t.me/c/${digits}/${id}` : undefined;
}

const reply = (parent) => (parent?.id ? { reply_parameters: { message_id: Number(parent.id), allow_sending_without_reply: false } } : {});

export const telegram = {
  label: WHO,

  async fresh(secret) {
    credentials(secret);
    return { secret, renewed: false };
  },

  async check({ secret }) {
    const { token, chat } = credentials(secret);
    const me = await bot(token, 'getMe');
    if (me.status !== 200 || !me.json?.ok) throw failure(me);
    const got = await bot(token, 'getChat', asJson({ chat_id: chat }));
    if (got.status !== 200 || !got.json?.ok) throw failure(got, ' Check the channel’s name, and that the bot has been added to it.');
    const info = got.json.result;
    // A channel only lets its admins post: say so now rather than when the first post fails.
    if (info.type === 'channel') {
      const member = await bot(token, 'getChatMember', asJson({ chat_id: chat, user_id: me.json.result.id }));
      const status = member.json?.result;
      const may = status?.status === 'creator' || (status?.status === 'administrator' && status.can_post_messages !== false);
      if (!may) throw outcome('rejected', 'The bot isn’t an admin of this channel with permission to post. In Telegram: open the channel → Administrators → add the bot, and let it post messages.');
    }
    const name = text(info.title, 100) || text(info.first_name, 100) || text(info.username, 100) || 'Telegram chat';
    return {
      ok: true,
      handle: info.username ? `@${text(info.username, 100)}` : name,
      name,
      profileUrl: info.username ? `https://t.me/${text(info.username, 100)}` : undefined,
      limits: { maxChars: 4096 },
    };
  },

  async publish({ secret, text: words, pictures, replyTo }) {
    const { token, chat } = credentials(secret);
    const parent = replyTo?.parent;
    const done = (message) => ({ ok: true, posted: { id: String(message.message_id), url: linkTo(chat, message.message_id) } });

    if (!pictures.length) {
      const sent = await bot(token, 'sendMessage', asJson({ chat_id: chat, text: words, ...reply(parent) }));
      if (sent.status !== 200 || !sent.json?.ok) throw failure(sent);
      return done(sent.json.result);
    }

    // Words that fit under the picture go there; longer words follow it as their own message.
    const captioned = Array.from(words).length <= CAPTION_MAX;
    const form = new FormData();
    form.append('chat_id', chat);
    const parentFields = reply(parent);
    if (parentFields.reply_parameters) form.append('reply_parameters', JSON.stringify(parentFields.reply_parameters));
    let method;
    if (pictures.length === 1) {
      method = 'sendPhoto';
      form.append('photo', new Blob([pictures[0].data], { type: pictures[0].type }), `picture.${pictures[0].type.split('/')[1]}`);
      if (captioned && words) form.append('caption', words);
    } else {
      method = 'sendMediaGroup';
      form.append('media', JSON.stringify(pictures.map((p, i) => ({ type: 'photo', media: `attach://p${i}`, ...(i === 0 && captioned && words ? { caption: words } : {}) }))));
      pictures.forEach((p, i) => form.append(`p${i}`, new Blob([p.data], { type: p.type }), `picture${i}.${p.type.split('/')[1]}`));
    }
    const sent = await bot(token, method, { method: 'POST', body: form, timeout: 60_000 });
    if (sent.status !== 200 || !sent.json?.ok) throw failure(sent);
    const first = Array.isArray(sent.json.result) ? sent.json.result[0] : sent.json.result;
    if (!captioned && words) {
      const more = await bot(token, 'sendMessage', asJson({ chat_id: chat, text: words, ...reply({ id: first.message_id }) }));
      if (more.status !== 200 || !more.json?.ok) throw failure(more);
    }
    return done(first);
  },

  /** A bot can't see views or reactions; it can count the channel's members. */
  async metrics({ secret }) {
    const { token, chat } = credentials(secret);
    const got = await bot(token, 'getChatMemberCount', asJson({ chat_id: chat }));
    if (got.status !== 200 || !got.json?.ok) throw failure(got);
    return { ok: true, followers: Number(got.json.result) || 0, following: null, posts: null, stats: {} };
  },
};


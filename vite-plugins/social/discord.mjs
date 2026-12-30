// Discord for LiferOS's social relay: a channel's webhook (Channel settings → Integrations → Webhooks → New Webhook → Copy
// Webhook URL). There is no sign-in window and no bot: whoever has the address can post in that one channel, so it is kept
// on this device like a password and only ever sent to discord.com. Written from Discord's public webhook documentation.
// A webhook can't reply to an earlier message, so a post is one message (threads are off); pictures go as attachments with
// their descriptions; nobody is ever pinged by a post (allowed_mentions is empty), so "@everyone" in the words stays words.
// A webhook can't read anything back, so Reports has nothing for Discord.

import { call, endpointOf, outcome, text } from './common.mjs';

const API = () => endpointOf('discord', 'api', 'https://discord.com');
const WHO = 'Discord';
const HOSTS = new Set(['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com']);

/** The webhook's address, taken apart: nothing but discord.com's own webhook path is ever called. */
function hook(secret) {
  let url;
  try {
    url = new URL(text(secret?.webhookUrl, 400).trim());
  } catch {
    url = null;
  }
  const found = url && /^\/api(?:\/v\d+)?\/webhooks\/(\d{5,25})\/([\w-]{20,120})\/?$/.exec(url.pathname);
  const known = url && (HOSTS.has(url.hostname) || url.host === new URL(API()).host);
  if (!found || !known || url.username || url.password) throw outcome('sign-in', 'Discord doesn’t have a webhook for this account. Add it again with the webhook’s address from Channel settings → Integrations → Webhooks.');
  return `${API()}/api/webhooks/${found[1]}/${found[2]}`;
}

function failure(res) {
  const status = res.status;
  const said = text(res.json?.message, 200);
  if (status === 401 || status === 404) return outcome('sign-in', 'Discord says this webhook doesn’t exist any more (it was deleted). Make a new one in the channel’s settings and add the account again.');
  if (status === 429) return outcome('rate-limit', 'Discord says to slow down.', Math.max(1, Math.ceil(Number(res.json?.retry_after) || Number(res.response?.headers?.get('retry-after')) || 5)));
  if (status >= 500) return outcome('temporary', 'Discord had a problem. LiferOS tries again shortly.');
  return outcome('rejected', `Discord refused it${said ? `: ${said}` : ` (${status})`}.`);
}

const channelLink = (guild, channel) => (guild && channel ? `https://discord.com/channels/${guild}/${channel}` : undefined);

export const discord = {
  label: WHO,

  async fresh(secret) {
    hook(secret);
    return { secret, renewed: false };
  },

  async check({ secret }) {
    const address = hook(secret);
    const got = await call(address);
    if (got.status !== 200 || !got.json?.id) throw failure(got);
    const name = text(got.json.name, 80) || 'Discord channel';
    return {
      ok: true,
      handle: name,
      name,
      picture: got.json.avatar ? `https://cdn.discordapp.com/avatars/${got.json.id}/${text(got.json.avatar, 100)}.png` : undefined,
      profileUrl: channelLink(text(got.json.guild_id, 30), text(got.json.channel_id, 30)),
      limits: { maxChars: 2000 },
    };
  },

  async publish({ secret, text: words, pictures }) {
    const address = `${hook(secret)}?wait=true`;
    const common = { allowed_mentions: { parse: [] } };
    let sent;
    if (!pictures.length) {
      sent = await call(address, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: words, ...common }) });
    } else {
      const form = new FormData();
      form.append('payload_json', JSON.stringify({ content: words, ...common, attachments: pictures.map((p, i) => ({ id: i, filename: `picture${i + 1}.${p.type.split('/')[1]}`, ...(p.alt ? { description: p.alt.slice(0, 1000) } : {}) })) }));
      pictures.forEach((p, i) => form.append(`files[${i}]`, new Blob([p.data], { type: p.type }), `picture${i + 1}.${p.type.split('/')[1]}`));
      sent = await call(address, { method: 'POST', body: form, timeout: 60_000 });
    }
    if (sent.status !== 200 || !sent.json?.id) throw failure(sent);
    const channel = text(sent.json.channel_id, 30);
    const guild = text(sent.json.guild_id, 30);
    return { ok: true, posted: { id: String(sent.json.id), url: guild && channel ? `https://discord.com/channels/${guild}/${channel}/${sent.json.id}` : undefined } };
  },

  /** A webhook can't read anything: the check says it still works, and there are no numbers. */
  async metrics({ secret }) {
    const got = await call(hook(secret));
    if (got.status !== 200) throw failure(got);
    return { ok: true, followers: null, following: null, posts: null, stats: {} };
  },
};


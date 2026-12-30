// LiferOS's Mailjet relay: campaigns from the CRM go out through Mailjet, and their results come
// back. Mailjet's API refuses calls from a web page (no CORS, and the secret key mustn't be exposed
// to other sites), so the browser asks this relay. The person's API key and secret key come with
// each request (they're kept in their browser, Settings → Keys & connections) and are only ever
// sent to api.mailjet.com; nothing is stored here. Errors come back as plain sentences.

const API = 'https://api.mailjet.com';
const TIMEOUT_MS = 25_000;
/** Mailjet's Send API v3.1 takes at most 50 messages a call. */
export const MAX_MESSAGES = 50;
const MAX_PART = 1_000_000;

export class MailjetError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function authOf(body) {
  const key = String(body?.keys?.apiKey ?? '').trim();
  const secret = String(body?.keys?.secretKey ?? '').trim();
  if (!key || !secret) throw new MailjetError('Add your Mailjet API key and secret key in Settings → Keys & connections.', 400);
  if (key.length > 200 || secret.length > 200) throw new MailjetError('Those don’t look like Mailjet keys.', 400);
  return `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`;
}

function plain(status, json) {
  if (status === 401) return 'Mailjet didn’t accept the API key and secret key. Check them in Settings → Keys & connections.';
  if (status === 403) return 'Mailjet refused this. Is the sender address validated in Mailjet, and is the account active?';
  if (status === 429) return 'Mailjet is getting too many requests right now. LiferOS tries again shortly.';
  const said = json?.ErrorMessage ?? json?.Messages?.[0]?.Errors?.[0]?.ErrorMessage ?? '';
  return `Mailjet answered ${status}${said ? `: ${said}` : ''}.`;
}

async function mailjet(auth, method, path, payload) {
  let response;
  try {
    response = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: auth, 'Content-Type': 'application/json', 'User-Agent': 'LiferOS (campaigns)' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new MailjetError(error?.name === 'TimeoutError' ? 'Mailjet took too long to answer. Try again.' : 'Mailjet couldn’t be reached. Are you online?', 502);
  }
  const json = await response.json().catch(() => null);
  return { status: response.status, json };
}

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const isEmail = (v) => typeof v === 'string' && v.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v);

/** The keys work: answers the account's sender addresses and domains, and which are validated. */
async function check(body) {
  const auth = authOf(body);
  const { status, json } = await mailjet(auth, 'GET', '/v3/REST/sender?Limit=1000');
  if (status !== 200) throw new MailjetError(plain(status, json), status === 401 ? 401 : 502);
  return {
    senders: (json?.Data ?? []).map((s) => ({ email: String(s.Email ?? ''), name: String(s.Name ?? ''), active: s.Status === 'Active' })),
  };
}

/**
 * Sends up to 50 personal emails (Send API v3.1), each to one person, grouped under a campaign
 * name so a second try never sends anyone the same email twice (DeduplicateCampaign). Answers,
 * per email, Mailjet's id for it or why it wasn't sent.
 */
async function send(body) {
  const auth = authOf(body);
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  if (messages.length === 0 || messages.length > MAX_MESSAGES) throw new MailjetError(`Send between 1 and ${MAX_MESSAGES} emails at a time.`, 400);
  const out = messages.map((m) => {
    if (!isEmail(m?.to?.email)) throw new MailjetError(`“${text(m?.to?.email, 80)}” isn’t an email address.`, 400);
    if (!isEmail(m?.from?.email)) throw new MailjetError('The sender address isn’t an email address.', 400);
    const unsubscribe = isEmail(m.unsubscribeTo) ? `<mailto:${m.unsubscribeTo}?subject=${encodeURIComponent('Unsubscribe')}>` : null;
    return {
      From: { Email: m.from.email, Name: text(m.from.name, 100) || undefined },
      To: [{ Email: m.to.email, Name: text(m.to.name, 100) || undefined }],
      Subject: text(m.subject, 255),
      TextPart: text(m.text, MAX_PART),
      HTMLPart: text(m.html, MAX_PART),
      CustomID: text(m.customId, 200),
      CustomCampaign: text(m.campaign, 200),
      DeduplicateCampaign: Boolean(m.campaign),
      TrackOpens: m.track ? 'enabled' : 'disabled',
      TrackClicks: m.track ? 'enabled' : 'disabled',
      ...(unsubscribe ? { Headers: { 'List-Unsubscribe': unsubscribe } } : {}),
    };
  });
  const { status, json } = await mailjet(auth, 'POST', '/v3.1/send', { SandboxMode: Boolean(body?.sandbox), Messages: out });
  // Each email is handled on its own: some may be sent while others are refused.
  if (!Array.isArray(json?.Messages)) throw new MailjetError(plain(status, json), status === 401 ? 401 : 502);
  return {
    results: json.Messages.map((m, i) => {
      const sent = m.Status === 'success';
      const error = (m.Errors ?? []).map((e) => e.ErrorMessage).filter(Boolean).join(' ');
      return {
        customId: out[i]?.CustomID ?? '',
        ok: sent,
        // The UUID: Mailjet's numeric ids are bigger than JavaScript numbers hold exactly.
        messageId: sent ? String(m.To?.[0]?.MessageUUID ?? m.To?.[0]?.MessageID ?? '') || null : null,
        error: sent ? null : error || 'Mailjet didn’t send it.',
      };
    }),
  };
}

const STATUS = { queued: 'sent', sent: 'sent', opened: 'opened', clicked: 'clicked', bounce: 'bounced', hardbounced: 'bounced', softbounced: 'bounced', spam: 'spam', unsub: 'unsubscribed', blocked: 'blocked' };

/**
 * What happened to the emails of some campaigns (by the names they were sent under): for each,
 * Mailjet's id, the LiferOS id it was tagged with, and its latest status.
 */
async function results(body) {
  const auth = authOf(body);
  const names = (Array.isArray(body?.campaigns) ? body.campaigns : []).map((n) => text(n, 200)).filter(Boolean).slice(0, 20);
  const found = [];
  for (const name of names) {
    const campaign = await mailjet(auth, 'GET', `/v3/REST/campaign?CustomCampaign=${encodeURIComponent(name)}`);
    if (campaign.status !== 200) throw new MailjetError(plain(campaign.status, campaign.json), campaign.status === 401 ? 401 : 502);
    const id = campaign.json?.Data?.[0]?.ID;
    if (!id) continue; // not sent yet (or Mailjet hasn't filed it)
    for (let offset = 0; offset < 20_000; offset += 1000) {
      const page = await mailjet(auth, 'GET', `/v3/REST/message?Campaign=${id}&ShowCustomID=true&ShowContactAlt=true&Limit=1000&Offset=${offset}`);
      if (page.status !== 200) throw new MailjetError(plain(page.status, page.json), page.status === 401 ? 401 : 502);
      const rows = page.json?.Data ?? [];
      for (const m of rows) {
        const status = STATUS[String(m.Status ?? '').toLowerCase()];
        if (!status) continue;
        found.push({ campaign: name, customId: String(m.CustomID ?? ''), messageId: String(m.ID ?? ''), email: String(m.ContactAlt ?? ''), status, at: m.ArrivedAt ?? null, permanent: Boolean(m.StatePermanent) });
      }
      if (rows.length < 1000) break;
    }
  }
  return { messages: found };
}

export const ACTIONS = { check, send, results };

export async function handleMailjetAction(action, body) {
  const run = ACTIONS[action];
  if (!run) throw new MailjetError('LiferOS’s Mailjet relay doesn’t know that request.', 404);
  return run(body);
}

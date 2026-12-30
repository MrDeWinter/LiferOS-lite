import os from 'node:os';
import { CALENDAR_PATH, CalendarError, readCalendars } from './calendar/feeds.mjs';

/**
 * The Temple's calendars in the desktop app: POST /api/liferos/calendar/events { calendars: [{ name, url }], from, to }
 * answers the events between those moments (calendar/feeds.mjs). Calendar servers don't let a page read them itself,
 * so LiferOS on this computer does, for its own pages on this computer only; the website has the same as a function.
 */

const bare = (address) => String(address ?? '').replace(/^::ffff:/, '');

/** A request from this computer itself (not the home network, nor Tailscale). */
function fromThisComputer(req) {
  const address = bare(req.socket.remoteAddress);
  if (address === '::1' || address.startsWith('127.')) return true;
  return Object.values(os.networkInterfaces())
    .flat()
    .some((i) => i && bare(i.address) === address && !/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(address));
}

function sameOrigin(req) {
  try {
    return Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) throw new CalendarError('Too much asked at once.');
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

export function calendarPlugin() {
  return {
    name: 'liferos-calendar',
    configureServer(server) {
      server.middlewares.use(CALENDAR_PATH, async (req, res) => {
        if (req.method !== 'POST') return send(res, 405, { error: 'Calendars are read with POST.' });
        if (!fromThisComputer(req) || !sameOrigin(req)) return send(res, 403, { error: 'Only LiferOS’s own pages on this computer may read your calendars.' });
        try {
          const body = await readJson(req);
          send(res, 200, await readCalendars(body.calendars, body.from, body.to));
        } catch (error) {
          send(res, error instanceof CalendarError ? 400 : 500, { error: error instanceof CalendarError ? error.message : 'The calendar couldn’t be read.' });
        }
      });
    },
  };
}

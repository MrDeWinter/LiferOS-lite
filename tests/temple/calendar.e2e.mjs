// The Temple's calendar, end to end: LiferOS's calendar reader with a real public calendar (Google's US holidays),
// refusals for addresses it mustn't read, Settings → The Temple → Calendar in a real window, the morning preview's
// list, and an AI app's temple_calendar only once its private tick is on. As the test person, in a throwaway browser
// context. Needs LiferOS's dev server and the internet. Run: npm run test:temple:calendar
import { ORIGIN, TEST_PERSON as ME, check, finish, needs, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

await needs({ liferos: true });
const HOLIDAYS = 'https://calendar.google.com/calendar/ical/en.usa%23holiday%40group.v.calendar.google.com/public/basic.ics';
const pad = (n) => String(n).padStart(2, '0');
const d = new Date();
const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const read = async (calendars, from, to) => {
  const r = await fetch(`${ORIGIN}/api/liferos/calendar/events`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ calendars, from, to }) });
  return { status: r.status, body: await r.json() };
};

// ---- The reader ----
const year = d.getFullYear();
const holidays = await read([{ name: 'Holidays', url: HOLIDAYS.replace('https://', 'webcal://') }], `${year}-01-01T00:00:00Z`, `${year}-03-01T00:00:00Z`);
check(holidays.status === 200 && holidays.body.events.some((e) => e.allDay && e.start === `${year}-01-01`), 'a real calendar is read (webcal:// too), with its all-day days', JSON.stringify(holidays.body).slice(0, 200));
const local = await read([{ name: 'Here', url: 'https://127.0.0.1/cal.ics' }, { name: 'Router', url: 'https://192.168.1.1/cal.ics' }, { name: 'Plain', url: 'http://example.com/cal.ics' }], `${today}T00:00:00Z`, `${today}T23:00:00Z`);
check(local.body.problems?.length === 3 && local.body.problems.every((p) => /private network|https/.test(p.problem)), 'this computer, private networks and plain http are refused', JSON.stringify(local.body.problems));
const page = await read([{ name: 'Web page', url: 'https://example.com/' }], `${today}T00:00:00Z`, `${today}T23:00:00Z`);
check(/doesn’t give a calendar/.test(page.body.problems?.[0]?.problem ?? ''), 'a web page that isn’t a calendar is said in words', page.body.problems?.[0]?.problem);
const crossSite = await fetch(`${ORIGIN}/api/liferos/calendar/events`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' });
check(crossSite.status === 403, 'other sites can’t use it');

// ---- In a window ----
async function connector(action, body) {
  const r = await fetch(`${ORIGIN}/api/liferos/connector/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ person: ME, ...body }) });
  return r.json();
}
for (const c of (await connector('list', {})).connections) await connector('revoke', { id: c.id });
const made = await connector('create', { name: 'Calendar test app', app: 'other', actsFor: 'Sam', access: { temple: { level: 'read' } } });
let rpc = 0;
const tool = async (name) => {
  const r = await fetch(`${ORIGIN}/api/liferos/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${made.token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpc, method: 'tools/call', params: { name, arguments: {} } }) });
  const a = (await r.json()).result;
  return { error: a?.isError ? a.content?.[0]?.text : null, data: a?.structuredContent };
};

const browser = await loadPuppeteer().launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const ctx = await browser.createBrowserContext();
const tab = await ctx.newPage();
const errors = [];
tab.on('pageerror', (e) => errors.push(String(e)));
await tab.goto(`${ORIGIN}/src/lib/temple/days.ts`);
await tab.evaluate(
  (ME, url) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ activeId: ME, people: [{ id: ME, name: 'Sam Carter', role: 'x', title: 'y', avatar: '🦊', color: 'violet', setUp: true, level: 1, currentXp: 0, nextLevelXp: 500 }] }));
    localStorage.setItem(`liferos.temple.calendars.v1.${ME}`, JSON.stringify([{ id: 'cal-1', name: 'US holidays', url }]));
  },
  ME,
  HOLIDAYS,
);
await tab.goto(`${ORIGIN}/`);
await tab.waitForSelector('.app-toolbar', { timeout: 90_000 });

// Settings reads it and says so.
await tab.evaluate(() => import('/src/lib/settings.ts').then((m) => m.openSettings('temple')));
await tab.waitForSelector('section[aria-label="Calendar"]', { timeout: 20_000 });
let said = '';
for (let i = 0; i < 20 && !/Read:/.test(said); i++) {
  await sleep(1000);
  said = await tab.evaluate(() => document.querySelector('section[aria-label="Calendar"]')?.textContent ?? '');
}
check(/US holidays/.test(said) && /Read:/.test(said), 'Settings → The Temple → Calendar reads it', said.match(/Read:[^.]*\./)?.[0] ?? said.slice(0, 200));

// The window answers an agent only once the calendar's private tick is on.
let first = await tool('temple_calendar');
check(Boolean(first.error) && /may not use/.test(first.error), 'without its tick, an agent can’t read the calendar', first.error ?? '');
await connector('update', { id: made.connection.id, patch: { access: { temple: { rights: { calendar: { read: true } } } } } });
let got = { error: 'not yet' };
for (let i = 0; i < 20 && got.error; i++) {
  got = await tool('temple_calendar');
  if (got.error) await sleep(1000);
}
check(!got.error && Array.isArray(got.data?.events) && got.data.timeZone, 'ticked, temple_calendar reads two weeks of it', got.error ?? `${got.data?.events?.length} events, ${got.data?.from} to ${got.data?.to}`);

// The morning preview lists the day (the holiday calendar may have nothing today: then it says so).
await tab.keyboard.press('Escape');
await tab.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'temple' })));
await sleep(1500);
const opened = await tab.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find((b) => /^Plan$|Morning preview/.test(b.textContent?.trim() ?? ''));
  button?.click();
  return Boolean(button);
});
await sleep(4000);
const dialog = await tab.evaluate(() => document.querySelector('[role="dialog"]')?.textContent ?? '');
check(opened && /Today in your calendar/.test(dialog) && (/All day|Nothing in your calendar/.test(dialog)), 'the morning preview shows today from the calendar', dialog.slice(0, 160));

check(errors.length === 0, 'no page errors', errors.slice(0, 2).join(' | '));
for (const c of (await connector('list', {})).connections) await connector('revoke', { id: c.id });
await browser.close();
finish();

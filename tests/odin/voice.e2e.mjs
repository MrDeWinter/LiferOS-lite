// Odin's voice answered by an agent, end to end on LiferOS's dev server: a recorded "Show me Malta…" plays as Chrome's
// microphone, it's heard (Whisper on this computer, or Chrome's own recognizer), Odin flies to Malta by itself, the
// question goes to the agent's chat (intercepted: no agent ever runs), a stand-in answer comes back and is read out
// (Kokoro, or the browser's voice), then it listens again. The agent is in a temporary organization, deleted after.
// The browser profile is kept between runs (helpers.mjs' profileDir) so the voice (1.8 GB) downloads once.
// Needs LiferOS's dev server and The Business. Run: npm run test:odin:voice [-- browser]
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, ORIGIN, TEST_PERSON, call, check, finish, needs, outDir, profileDir, sleep, speechFile, withTemporaryOrganization } from '../helpers.mjs';

const ENGINE = process.argv[2] === 'browser' ? 'browser' : 'local';
const { chromium } = createRequire(path.join(ROOT, 'core', 'activepieces', 'package.json'))('@playwright/test');
const ANSWER = 'Here is **Malta**, in the middle of the Mediterranean. Its temples are older than the pyramids of Giza.';
await needs({ liferos: true, business: true });
const wav = speechFile('speech-malta.wav');

const setup = ({ choice, engine, me }) => {
  if (window.top !== window) return;
  sessionStorage.setItem('liferos.stayLocal', 'yes');
  localStorage.setItem('liferos.people.v1', JSON.stringify({ activeId: me, people: [{ id: me, name: 'Alex Test', role: 'Tester', title: '', avatar: 'A', color: 'indigo', setUp: true }] }));
  localStorage.setItem('gev:first-run-mission:v1', 'suppressed');
  localStorage.setItem(`liferos.odin.voice.v1.${me}`, JSON.stringify(choice));
  // Count what's played (Kokoro's sentences); the browser's own voice is a stand-in that counts (headless has none).
  window.__played = 0;
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    window.__played += this.buffer ? this.buffer.duration : 0;
    return start.apply(this, args);
  };
  window.__browserSpoke = [];
  Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [], cancel() {}, speak(u) { window.__browserSpoke.push(u.text); setTimeout(() => u.onstart?.(), 10); setTimeout(() => u.onend?.(), engine === 'browser' ? 1500 : 30); } }, configurable: true });
};

await withTemporaryOrganization('LiferOS Odin voice test', async (companyId) => {
  const agent = await call('POST', `/companies/${companyId}/agents`, { name: 'Test agent', role: 'general', adapterType: 'process', adapterConfig: { command: process.execPath, args: ['-e', ''] } });
  const experimental = await call('GET', '/instance/settings/experimental');
  if (!experimental.enableAgentChat) await call('PATCH', '/instance/settings/experimental', { enableAgentChat: true });
  const choice = { mode: 'agent', agent: { id: agent.id, companyId, name: 'Test agent' }, lang: 'en-GB', engine: ENGINE };

  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=no-user-gesture-required'];
  args.push(...(ENGINE === 'local' ? ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']));
  const context = await chromium.launchPersistentContext(profileDir('odin-voice'), { channel: 'chrome', headless: true, args, viewport: { width: 1440, height: 950 } });
  try {
    await context.grantPermissions(['microphone'], { origin: ORIGIN });
    await context.addInitScript(setup, { choice, engine: ENGINE, me: TEST_PERSON });
    const page = context.pages()[0] ?? (await context.newPage());
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !/status of [45]\d\d|Failed to load resource|onnxruntime|VerifyEachNode|Rerunning/.test(m.text())) errors.push(m.text().slice(0, 200));
    });
    // The agent's chat: sends intercepted; once asked, a stand-in answer appears and the agent is done.
    const sent = [];
    let answerAt = 0;
    await page.route(/\/api\/issues\/[^/?]+\/comments(\?.*)?$/, async (route) => {
      const req = route.request();
      if (req.method() === 'POST') {
        sent.push(req.postDataJSON().body);
        answerAt = Date.now() + 3000;
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: `q-${sent.length}`, body: 'x', authorType: 'user', createdAt: new Date().toISOString() }) });
      }
      const response = await route.fetch();
      const list = await response.json();
      if (answerAt && Date.now() > answerAt) {
        const answer = { id: 'stand-in-answer', body: ANSWER, authorType: 'agent', authorAgentId: agent.id, createdAt: new Date().toISOString() };
        if (/order=desc/.test(req.url())) list.unshift(answer);
        else list.push(answer);
      }
      return route.fulfill({ response, json: list });
    });
    await page.route(/\/api\/issues\/[^/?]+$/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await route.fetch();
      const issue = await response.json();
      return route.fulfill({ response, json: { ...issue, conversationState: answerAt && Date.now() < answerAt ? 'active' : 'waiting' } });
    });

    await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    const sidebar = page.locator('.branched-menu, .app-sidebar').first();
    await sidebar.waitFor({ timeout: 90_000 });
    await sidebar.getByText('Odin', { exact: true }).click();
    await page.waitForFunction(() => Boolean(window.__godsEyeView?.voiceCommands), null, { timeout: 150_000 });
    const t0 = Date.now();
    await page.locator('#gev-voice-button').click();
    const seen = [];
    let barsMoved = false;
    const end = Date.now() + 6 * 60_000;
    while (Date.now() < end) {
      const snap = await page.evaluate(() => {
        const root = document.getElementById('gev-voice-control');
        const c = root?.querySelector('.gev-voice-caption[data-shown]');
        const bars = [...(root?.querySelectorAll('.gev-voice-visualizer span') ?? [])].map((b) => parseInt(b.style.getPropertyValue('--audio-level') || '0', 10));
        return { status: root?.dataset.status, speaker: root?.dataset.speaker, caption: c ? c.innerText.replace(/\s+/g, ' ') : '-', maxBar: Math.max(0, ...bars), played: window.__played, spoke: window.__browserSpoke.length };
      });
      if (snap.maxBar > 8 && snap.speaker !== 'ai') barsMoved = true;
      const line = `${snap.status}/${snap.speaker} | ${snap.caption.replace(/\d+ %/, 'n %')}`;
      if (seen.at(-1)?.line !== line) seen.push({ line, at: ((Date.now() - t0) / 1000).toFixed(1) });
      if ((snap.played > 2 || snap.spoke > 0) && snap.status === 'listening' && snap.speaker === 'idle') break;
      await page.waitForTimeout(250);
    }
    console.log('--- what the dock showed');
    for (const s of seen) console.log(`${s.at}s ${s.line}`);
    const played = await page.evaluate(() => window.__played);
    const browserSpoke = await page.evaluate(() => window.__browserSpoke);
    await sleep(1500);
    const cam = await page.evaluate(() => {
      const c = window.__gevViewerDebug?.camera?.positionCartographic;
      return c ? { lat: (c.latitude * 180) / Math.PI, lon: (c.longitude * 180) / Math.PI } : null;
    });
    check(barsMoved, 'the bars follow the microphone');
    check(/show me malta/i.test(sent[0] || ''), 'the question was heard and went to the agent', sent[0]?.split('\n')[0]);
    check(/already flying to Malta/.test(sent[0] || ''), 'Odin flew to Malta itself and told the agent');
    check(cam && Math.abs(cam.lat - 35.9) < 1 && Math.abs(cam.lon - 14.4) < 1, 'the globe is over Malta', JSON.stringify(cam));
    if (ENGINE === 'local') {
      check(played > 4, 'Kokoro read the answer out', `${played.toFixed(1)} s of speech played`);
      check(browserSpoke.length === 0, 'the browser’s robotic voice wasn’t used', JSON.stringify(browserSpoke));
    } else check(browserSpoke.join(' ').includes('Here is Malta'), 'the browser’s voice read the answer out, without Markdown', JSON.stringify(browserSpoke));
    check(seen.some((s) => /Test agent Here is Malta, in the middle of the Mediterranean/.test(s.line)), 'the caption shows the answer, without Markdown');
    check(seen.at(-1)?.line.startsWith('listening/idle'), 'then it listens again');
    check(sent.length === 1, 'one question sent (its own voice wasn’t heard as a new question)', String(sent.length));
    check(errors.length === 0, 'no errors in the page', errors.slice(0, 5).join(' | '));
    await page.screenshot({ path: path.join(outDir('shots'), `odin-voice-${ENGINE}.png`) });
    await page.locator('#gev-voice-button').click();
  } finally {
    await context.close();
  }
});
finish();

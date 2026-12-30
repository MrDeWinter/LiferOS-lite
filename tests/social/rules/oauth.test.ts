import assert from 'node:assert/strict';
// @ts-expect-error plain JavaScript
import { handleSocialAction, SocialError } from '../../../vite-plugins/social/relay.mjs';
// @ts-expect-error plain JavaScript
import { commentaryFor } from '../../../vite-plugins/social/linkedin.mjs';
import { startFacebook, startLinkedIn, startX } from './_oauthNetworks';

const xnet = await startX();
const li = await startLinkedIn();
const fb = await startFacebook();
process.env.LIFEROS_SOCIAL_ENDPOINTS = JSON.stringify({ x: { api: xnet.url, auth: xnet.url }, linkedin: { api: li.url, auth: li.url }, facebook: { api: fb.url, auth: fb.url } });

const REDIRECT = 'http://localhost:5175/';
const png = { type: 'image/png', data: Buffer.from('not really a png').toString('base64'), alt: 'A cat' };
const rejects = async (action: string, body: unknown, status: number, match: RegExp) => {
  try {
    await handleSocialAction(action, body);
  } catch (error) {
    assert.ok(error instanceof SocialError, `${error}`);
    assert.equal((error as { status: number }).status, status, (error as Error).message);
    assert.match((error as Error).message, match);
    return;
  }
  assert.fail(`expected ${action} to be refused`);
};
/** The person says yes on the network's page: it sends them back with a code. */
const approve = async (url: string) => {
  const back = new URL((await fetch(url, { redirect: 'manual' })).headers.get('location')!);
  return { code: back.searchParams.get('code')!, state: back.searchParams.get('state')! };
};

// ======================================== X ========================================
const start = (await handleSocialAction('oauth-start', { provider: 'x', clientId: 'xid', redirectUri: REDIRECT })) as any;
const auth = new URL(start.url);
assert.equal(auth.origin + auth.pathname, `${xnet.url}/i/oauth2/authorize`);
assert.equal(auth.searchParams.get('code_challenge_method'), 'S256', 'PKCE');
assert.match(auth.searchParams.get('scope')!, /tweet\.write.*offline\.access/, 'it asks to post, and to keep the sign-in');
assert.equal(auth.searchParams.get('redirect_uri'), REDIRECT);
assert.match(start.state, /^liferos-social\.x\./);
assert.equal(auth.searchParams.get('state'), start.state);
assert.ok(start.verifier.length >= 43, 'a long secret only the page keeps');
await rejects('oauth-start', { provider: 'x', clientId: '', redirectUri: REDIRECT }, 400, /Client ID/);
await rejects('oauth-start', { provider: 'x', clientId: 'a', redirectUri: 'javascript:alert(1)' }, 400, /web address/);
await rejects('oauth-start', { provider: 'mastodon', clientId: 'a', redirectUri: REDIRECT }, 400, /doesn’t sign in this way/);

const back = await approve(start.url);
assert.equal(back.state, start.state, 'the network sends the same state back');
await rejects('oauth-finish', { provider: 'x', clientId: 'xid', clientSecret: 'xsec', redirectUri: REDIRECT, code: back.code, verifier: 'not-the-secret' }, 400, /didn’t accept the sign-in: Value passed for the authorization code was invalid/);
const finished = (await handleSocialAction('oauth-finish', { provider: 'x', clientId: 'xid', clientSecret: 'xsec', redirectUri: REDIRECT, code: back.code, verifier: start.verifier })) as any;
const xa = finished.accounts[0];
assert.deepEqual([xa.handle, xa.name, xa.profileUrl], ['@ana_x', 'Ana X', 'https://x.com/ana_x']);
assert.equal(xa.secret.accessToken, 'xat1');
assert.equal(xa.secret.refreshToken, 'xrt1');
assert.ok(xa.secret.expiresAt > Date.now() + 3600_000, 'when the sign-in runs out is kept');
assert.deepEqual([xa.secret.userId, xa.secret.username, xa.secret.clientId, xa.secret.clientSecret], ['42', 'ana_x', 'xid', 'xsec']);
assert.match(xnet.tokenCalls.at(-1)!.authorization!, /^Basic /, 'an app with a secret signs the token request with it');
assert.equal(xnet.tokenCalls.at(-1)!.fields.code_verifier, start.verifier);

const xs = xa.secret;
const xcheck = (await handleSocialAction('check', { provider: 'x', secret: xs })) as any;
assert.equal(xcheck.handle, '@ana_x');

// posting
const t1 = (await handleSocialAction('publish', { provider: 'x', secret: xs, text: 'Hello from LiferOS', pictures: [], key: 'k1' })) as any;
assert.equal(t1.ok, true);
assert.deepEqual(t1.posted, { id: 't1', url: 'https://x.com/ana_x/status/t1' });
assert.equal(t1.renewedSecret, undefined, 'a sign-in with time left is not renewed');
const reply = (await handleSocialAction('publish', { provider: 'x', secret: xs, text: 'And a reply', pictures: [png], replyTo: { parent: t1.posted, root: t1.posted }, key: 'k2' })) as any;
assert.equal(reply.ok, true);
const replyBody = xnet.tweets.at(-1)!.body;
assert.equal(replyBody.reply.in_reply_to_tweet_id, 't1');
assert.deepEqual(replyBody.media.media_ids, ['media1']);
assert.ok(xnet.calls.includes('POST /2/media/metadata'), 'a picture’s description is sent too');
// what X says is told in words
xnet.fail.push({ status: 429, headers: { 'x-rate-limit-reset': String(Math.round(Date.now() / 1000) + 120) } });
const limited = (await handleSocialAction('publish', { provider: 'x', secret: xs, text: 'x', pictures: [] })) as any;
assert.equal(limited.kind, 'rate-limit');
assert.ok(limited.retryAfter >= 115 && limited.retryAfter <= 121, `${limited.retryAfter}`);
xnet.fail.push({ status: 403, json: { title: 'Forbidden', detail: 'You are not allowed to create a Tweet with duplicate content.' } });
const duplicate = (await handleSocialAction('publish', { provider: 'x', secret: xs, text: 'x', pictures: [] })) as any;
assert.equal(duplicate.kind, 'rejected', 'a 403 from X is its own rule, not a sign-in');
assert.match(duplicate.message, /duplicate content/);
xnet.fail.push({ status: 401, json: { title: 'Unauthorized' } });
assert.equal(((await handleSocialAction('publish', { provider: 'x', secret: xs, text: 'x', pictures: [] })) as any).kind, 'sign-in');
// a try whose answer was lost is found again
xnet.loseAnswer = true;
assert.equal(((await handleSocialAction('publish', { provider: 'x', secret: xs, text: 'cut off https://example.com/long/path', pictures: [] })) as any).kind, 'temporary');
const tweetsBefore = xnet.tweets.length;
const found = (await handleSocialAction('publish', { provider: 'x', secret: xs, text: 'cut off https://example.com/long/path', pictures: [], recheck: true })) as any;
assert.equal(found.ok, true);
assert.equal(xnet.tweets.length, tweetsBefore, 'nothing was posted a second time');
// numbers
xnet.counts['t1'] = { likes: 5, reposts: 2, replies: 1, quotes: 1 };
const xm = (await handleSocialAction('metrics', { provider: 'x', secret: xs, ids: ['t1', 'nope'] })) as any;
assert.deepEqual([xm.followers, xm.following, xm.posts], [900, 80, 1234]);
assert.deepEqual(xm.stats, { t1: { likes: 5, reposts: 3, replies: 1 } }, 'quotes count with reposts; an unknown post is left out');
// a sign-in about to run out is renewed, and the new one comes back with the answer
const nearly = { ...xs, expiresAt: Date.now() + 30_000 };
const renewed = (await handleSocialAction('publish', { provider: 'x', secret: nearly, text: 'After renewing', pictures: [] })) as any;
assert.equal(renewed.ok, true);
assert.equal(renewed.renewedSecret.accessToken, 'xat2');
assert.equal(renewed.renewedSecret.refreshToken, 'xrt2', 'X gives a new refresh token each time; the old one is no good');
assert.ok(renewed.renewedSecret.expiresAt > Date.now() + 3600_000);
assert.equal(xnet.posts.at(-1)!.headers.authorization, 'Bearer xat2', 'the post was made with the renewed sign-in');
assert.equal(xnet.tokenCalls.at(-1)!.fields.grant_type, 'refresh_token');
// …also when the post then fails: the renewed sign-in is not lost
xnet.fail.push({ status: 503 });
const failedAfter = (await handleSocialAction('publish', { provider: 'x', secret: { ...xs, expiresAt: Date.now() + 1000, refreshToken: 'xrt1' }, text: 'x', pictures: [] })) as any;
assert.equal(failedAfter.kind, 'temporary');
assert.equal(failedAfter.renewedSecret?.accessToken, 'xat2');
// a refresh X won't give is a sign-in to do again
const refused = (await handleSocialAction('publish', { provider: 'x', secret: { ...xs, expiresAt: Date.now() + 1000, refreshToken: 'used-up' }, text: 'x', pictures: [] })) as any;
assert.deepEqual([refused.ok, refused.kind], [false, 'sign-in']);
assert.equal(((await handleSocialAction('publish', { provider: 'x', secret: { ...xs, accessToken: '' }, text: 'x', pictures: [] })) as any).kind, 'sign-in');

// ======================================== LinkedIn ========================================
assert.equal(commentaryFor('Hello_world (test) #books'), 'Hello\\_world \\(test\\) {hashtag|\\#|books}', 'reserved characters are written with a backslash; a hashtag as LinkedIn’s own mark');
assert.equal(commentaryFor('Cost: 5 #2026 | a*b~c'), 'Cost: 5 \\#2026 \\| a\\*b\\~c', 'a number is not a hashtag, so its # is just escaped');
assert.equal(commentaryFor('plain words.'), 'plain words.');
assert.equal(commentaryFor('(#tag)'), '\\({hashtag|\\#|tag}\\)');

const lstart = (await handleSocialAction('oauth-start', { provider: 'linkedin', clientId: 'liid', redirectUri: REDIRECT })) as any;
assert.equal(new URL(lstart.url).searchParams.get('scope'), 'openid profile w_member_social');
const lback = await approve(lstart.url);
await rejects('oauth-finish', { provider: 'linkedin', clientId: 'liid', redirectUri: REDIRECT, code: lback.code }, 400, /needs the app’s Client Secret/);
await rejects('oauth-finish', { provider: 'linkedin', clientId: 'liid', clientSecret: 'wrong', redirectUri: REDIRECT, code: lback.code }, 400, /didn’t accept the sign-in: Unable to retrieve access token/);
const la = ((await handleSocialAction('oauth-finish', { provider: 'linkedin', clientId: 'liid', clientSecret: 'li-secret', redirectUri: REDIRECT, code: lback.code })) as any).accounts[0];
assert.deepEqual([la.name, la.secret.userId, la.secret.accessToken], ['Ana L', 'abc123', 'liat']);
assert.ok(la.secret.expiresAt > Date.now() + 59 * 86_400_000, 'about 60 days');
const ls = la.secret;
const post1 = (await handleSocialAction('publish', { provider: 'linkedin', secret: ls, text: 'Hello_world (test) #books', pictures: [] })) as any;
assert.deepEqual(post1.posted, { id: 'urn:li:share:1', url: 'https://www.linkedin.com/feed/update/urn:li:share:1/' });
const sent1 = li.shares.at(-1)!;
assert.equal(sent1.body.author, 'urn:li:person:abc123');
assert.equal(sent1.body.commentary, 'Hello\\_world \\(test\\) {hashtag|\\#|books}');
assert.equal(sent1.body.visibility, 'PUBLIC');
assert.equal(sent1.headers['linkedin-version'], '202601');
assert.equal(sent1.headers['x-restli-protocol-version'], '2.0.0');
// a version LinkedIn has retired: the next older one is tried
li.retireNewest = true;
const older = (await handleSocialAction('publish', { provider: 'linkedin', secret: ls, text: 'With an older version', pictures: [] })) as any;
assert.equal(older.ok, true);
assert.equal(li.shares.at(-1)!.headers['linkedin-version'], '202510');
li.retireNewest = false;
// pictures: one is the post's picture, several are a gallery
const one = (await handleSocialAction('publish', { provider: 'linkedin', secret: ls, text: 'One picture', pictures: [png] })) as any;
assert.equal(one.ok, true);
assert.deepEqual(li.shares.at(-1)!.body.content, { media: { id: 'urn:li:image:1', altText: 'A cat' } });
assert.match(li.uploaded[0]!, /\/upload\/img1 16 image\/png/);
await handleSocialAction('publish', { provider: 'linkedin', secret: ls, text: 'Two pictures', pictures: [png, png] });
assert.deepEqual(li.shares.at(-1)!.body.content.multiImage.images.map((i: any) => i.id), ['urn:li:image:2', 'urn:li:image:3']);
// a poll: the question, two to four answers and how long it stays open
const poll = { question: 'Tabs or spaces?', options: ['Tabs', 'Spaces', ' '], days: 3 };
const polled = (await handleSocialAction('publish', { provider: 'linkedin', secret: ls, text: 'Settle it', pictures: [], poll })) as any;
assert.equal(polled.ok, true);
assert.deepEqual(li.shares.at(-1)!.body.content, { poll: { question: 'Tabs or spaces?', options: [{ text: 'Tabs' }, { text: 'Spaces' }], settings: { duration: 'THREE_DAYS' } } });
await rejects('publish', { provider: 'linkedin', secret: ls, text: 'x', pictures: [], poll: { question: '', options: ['a', 'b'], days: 3 } }, 400, /needs a question/);
await rejects('publish', { provider: 'linkedin', secret: ls, text: 'x', pictures: [], poll: { question: 'Q?', options: ['only one'], days: 3 } }, 400, /two to four answers/);
await rejects('publish', { provider: 'linkedin', secret: ls, text: 'x', pictures: [], poll: { question: 'Q?', options: ['a', 'b', 'c', 'd', 'e'], days: 3 } }, 400, /two to four answers/);
await rejects('publish', { provider: 'linkedin', secret: ls, text: 'x', pictures: [], poll: { question: 'Q?', options: ['a'.repeat(31), 'b'], days: 3 } }, 400, /30 characters/);
await rejects('publish', { provider: 'linkedin', secret: ls, text: 'x', pictures: [], poll: { question: 'Q'.repeat(141), options: ['a', 'b'], days: 3 } }, 400, /140 characters/);
await rejects('publish', { provider: 'linkedin', secret: ls, text: 'x', pictures: [], poll: { question: 'Q?', options: ['a', 'b'], days: 2 } }, 400, /1, 3, 7 or 14 days/);
await rejects('publish', { provider: 'linkedin', secret: ls, text: 'x', pictures: [png], poll: { question: 'Q?', options: ['a', 'b'], days: 7 } }, 400, /not two of them/);
await rejects('publish', { provider: 'x', secret: xs, text: 'x', pictures: [], poll }, 400, /X doesn’t do polls/);
await rejects('publish', { provider: 'facebook', secret: {}, text: 'x', pictures: [], poll }, 400, /doesn’t do polls/);
await rejects('publish', { provider: 'bluesky', server: li.url, secret: {}, text: 'x', pictures: [], poll }, 400, /Bluesky doesn’t do polls/);

// a document: handed to LinkedIn, made into pages (the post waits for AVAILABLE), then posted with its title
const pdf = { type: 'application/pdf', data: Buffer.from('%PDF-1.4 a small deck').toString('base64'), title: 'Q3 deck' };
li.docStates.push('PROCESSING', 'AVAILABLE');
const doc = (await handleSocialAction('publish', { provider: 'linkedin', secret: ls, text: 'Our Q3 deck', pictures: [], document: pdf })) as any;
assert.equal(doc.ok, true, JSON.stringify(doc));
assert.deepEqual(li.shares.at(-1)!.body.content, { media: { id: 'urn:li:document:1', title: 'Q3 deck' } });
assert.ok(li.uploaded.includes('document owner urn:li:person:abc123'), 'a document is owned by the person');
assert.ok(li.uploaded.some((u) => /\/upload\/doc1 21 application\/pdf/.test(u)), 'the file itself is sent to LinkedIn’s upload address');
assert.ok(li.calls.map((c) => decodeURIComponent(c)).filter((c) => c === 'GET /rest/documents/urn:li:document:1').length >= 2, 'it asks again while LinkedIn is still processing');
// LinkedIn can't make the file into a document: said in words, final
li.docStates.push('PROCESSING_FAILED');
const broken = (await handleSocialAction('publish', { provider: 'linkedin', secret: ls, text: 'Broken', pictures: [], document: pdf })) as any;
assert.equal(broken.kind, 'rejected');
assert.match(broken.message, /couldn’t make that file into a document/);
await rejects('publish', { provider: 'linkedin', secret: ls, text: 'x', pictures: [], document: { type: 'image/png', data: pdf.data, title: 'x' } }, 400, /Only PDF, Word and PowerPoint/);
await rejects('publish', { provider: 'linkedin', secret: ls, text: 'x', pictures: [png], document: pdf }, 400, /not two of them/);
await rejects('publish', { provider: 'x', secret: xs, text: 'x', pictures: [], document: pdf }, 400, /X doesn’t do documents/);
await rejects('publish', { provider: 'linkedin', secret: ls, text: '', pictures: [] }, 400, /nothing to post/);

// a thread is comments on the first post
const comment = (await handleSocialAction('publish', { provider: 'linkedin', secret: ls, text: 'Second message', pictures: [], replyTo: { parent: post1.posted, root: post1.posted } })) as any;
assert.equal(comment.ok, true);
assert.deepEqual(li.comments.at(-1), { object: 'urn:li:share:1', text: 'Second message' });
// refusals
li.fail.push({ status: 429, headers: { 'retry-after': '90' } });
assert.deepEqual(pickKinds((await handleSocialAction('publish', { provider: 'linkedin', secret: ls, text: 'x', pictures: [] })) as any), ['rate-limit', 90]);
li.fail.push({ status: 422, json: { message: 'Content is too long' } });
const tooLong = (await handleSocialAction('publish', { provider: 'linkedin', secret: ls, text: 'x', pictures: [] })) as any;
assert.equal(tooLong.kind, 'rejected');
assert.match(tooLong.message, /Content is too long/);
const gone = (await handleSocialAction('publish', { provider: 'linkedin', secret: { ...ls, expiresAt: Date.now() - 1000 }, text: 'x', pictures: [] })) as any;
assert.equal(gone.kind, 'sign-in');
assert.match(gone.message, /has run out \(it lasts about 60 days\)/);
assert.equal(((await handleSocialAction('publish', { provider: 'linkedin', secret: { ...ls, accessToken: 'revoked' }, text: 'x', pictures: [] })) as any).kind, 'sign-in');
const lm = (await handleSocialAction('metrics', { provider: 'linkedin', secret: ls, ids: ['urn:li:share:1'] })) as any;
assert.deepEqual([lm.followers, lm.stats], [null, {}], 'ordinary apps get no numbers from LinkedIn, and the report says so');

// ======================================== Facebook Pages ========================================
const fstart = (await handleSocialAction('oauth-start', { provider: 'facebook', clientId: 'fbid', redirectUri: REDIRECT })) as any;
assert.match(new URL(fstart.url).searchParams.get('scope')!, /pages_manage_posts/);
const fback = await approve(fstart.url);
await rejects('oauth-finish', { provider: 'facebook', clientId: 'fbid', clientSecret: 'wrong', redirectUri: REDIRECT, code: fback.code }, 400, /didn’t accept the sign-in: This authorization code has been used/);
const pages = ((await handleSocialAction('oauth-finish', { provider: 'facebook', clientId: 'fbid', clientSecret: 'fb-secret', redirectUri: REDIRECT, code: fback.code })) as any).accounts;
assert.deepEqual(pages.map((p: any) => [p.handle, p.name, p.secret.pageId, p.secret.accessToken]), [['bluedoorbooks', 'Blue Door Books', '111', 'ptok111'], ['Second Page', 'Second Page', '222', 'ptok222']], 'each Page is an account to pick, with its own token');
assert.ok(fb.tokenCalls.some((c) => c.fields.grant_type === 'fb_exchange_token' && c.fields.fb_exchange_token === 'fbshort'), 'the short sign-in is made long-lived before the Pages are listed');
const ps = pages[0].secret;
const fcheck = (await handleSocialAction('check', { provider: 'facebook', secret: ps })) as any;
assert.deepEqual([fcheck.handle, fcheck.name], ['bluedoorbooks', 'Blue Door Books']);
const fpost = (await handleSocialAction('publish', { provider: 'facebook', secret: ps, text: 'Hello Page', pictures: [] })) as any;
assert.deepEqual(fpost.posted, { id: '111_1', url: 'https://www.facebook.com/111_1' });
assert.equal(fb.feed.at(-1)!.body.message, 'Hello Page');
const withPic = (await handleSocialAction('publish', { provider: 'facebook', secret: ps, text: 'With a picture', pictures: [png] })) as any;
assert.equal(withPic.ok, true);
assert.deepEqual(JSON.parse(fb.feed.at(-1)!.body.attached_media), [{ media_fbid: 'photo1' }], 'pictures are uploaded unpublished, then attached to the post');
const fcomment = (await handleSocialAction('publish', { provider: 'facebook', secret: ps, text: 'Second message', pictures: [], replyTo: { parent: fpost.posted, root: fpost.posted } })) as any;
assert.equal(fcomment.ok, true);
assert.deepEqual(fb.comments.at(-1), { on: '111_1', message: 'Second message' });
fb.fail.push({ status: 400, json: { error: { message: 'Error validating access token: The session has been invalidated.', code: 190 } } });
assert.equal(((await handleSocialAction('publish', { provider: 'facebook', secret: ps, text: 'x', pictures: [] })) as any).kind, 'sign-in');
fb.fail.push({ status: 400, json: { error: { message: '(#4) Application request limit reached', code: 4 } } });
assert.deepEqual(pickKinds((await handleSocialAction('publish', { provider: 'facebook', secret: ps, text: 'x', pictures: [] })) as any), ['rate-limit', 600]);
fb.fail.push({ status: 400, json: { error: { message: 'Duplicate status message', code: 506 } } });
const dupe = (await handleSocialAction('publish', { provider: 'facebook', secret: ps, text: 'x', pictures: [] })) as any;
assert.equal(dupe.kind, 'rejected');
assert.match(dupe.message, /Duplicate status message/);
fb.counts['111_1'] = { likes: 12, shares: 3, comments: 4 };
const fm = (await handleSocialAction('metrics', { provider: 'facebook', secret: ps, ids: ['111_1', '111_9'] })) as any;
assert.equal(fm.followers, 4321);
assert.deepEqual(fm.stats, { '111_1': { likes: 12, reposts: 3, replies: 4 } });
// a Page whose token is for another Page is refused by Facebook itself
assert.equal(((await handleSocialAction('check', { provider: 'facebook', secret: { ...ps, pageId: '222' } })) as any).kind, 'sign-in');

await rejects('publish', { provider: 'twitter', text: 'hi' }, 400, /Mastodon, Bluesky, X, LinkedIn, Facebook Pages, Threads, Instagram, Telegram and Discord/);

for (const net of [xnet, li, fb]) await net.close();
console.log('oauth ok');
process.exit(0);

function pickKinds(o: any) {
  return [o.kind, o.retryAfter];
}

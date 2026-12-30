import assert from 'node:assert/strict';
// @ts-expect-error plain JavaScript
import { handleSocialAction, SocialError } from '../../../vite-plugins/social/relay.mjs';
import { DISCORD_ID, DISCORD_TOKEN, TELEGRAM_TOKEN, startDiscord, startInstagram, startTelegram, startThreads } from './_moreNetworks';

const th = await startThreads();
const tg = await startTelegram();
const dc = await startDiscord();
const ig = await startInstagram();
process.env.LIFEROS_SOCIAL_ALLOW_PRIVATE = '1';
process.env.LIFEROS_SOCIAL_ENDPOINTS = JSON.stringify({ threads: { api: th.url, auth: th.url }, telegram: { api: tg.url }, discord: { api: dc.url }, instagram: { api: ig.url, token: ig.url, auth: ig.url } });

const REDIRECT = 'http://localhost:5175/';
const png = { type: 'image/png', data: Buffer.from('not really a png').toString('base64'), alt: 'A cat' };
const act = (action: string, body: unknown) => handleSocialAction(action, body) as Promise<any>;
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

// ======================================== Telegram ========================================
const bot = { botToken: TELEGRAM_TOKEN, chatId: '@mychannel' };
const checked = await act('check', { provider: 'telegram', secret: bot });
assert.deepEqual([checked.ok, checked.handle, checked.name, checked.profileUrl, checked.limits.maxChars], [true, '@mychannel', 'My Channel', 'https://t.me/mychannel', 4096]);
assert.ok(!JSON.stringify(checked).includes(TELEGRAM_TOKEN), 'a check never answers with the token');
// a t.me link or a bare name is the same channel
assert.equal((await act('check', { provider: 'telegram', secret: { ...bot, chatId: 'https://t.me/mychannel' } })).handle, '@mychannel');
assert.equal((await act('check', { provider: 'telegram', secret: { ...bot, chatId: 'mychannel' } })).handle, '@mychannel');
// what can be wrong is said in words
tg.admin = false;
assert.match((await act('check', { provider: 'telegram', secret: bot })).message, /isn’t an admin of this channel with permission to post/);
tg.admin = true;
const nochat = await act('check', { provider: 'telegram', secret: { ...bot, chatId: '@nochat' } });
assert.equal(nochat.kind, 'rejected');
assert.match(nochat.message, /chat not found.*Check the channel’s name, and that the bot has been added to it/);
assert.equal((await act('check', { provider: 'telegram', secret: { botToken: 'not a token', chatId: '@mychannel' } })).kind, 'sign-in');
assert.equal((await act('check', { provider: 'telegram', secret: { botToken: '123456789:AAH-another_token_that_is_wrong_1', chatId: '@mychannel' } })).kind, 'sign-in', 'Telegram refuses a token it doesn’t know');

// a message: plain text, no markup, with a link back
const first = await act('publish', { provider: 'telegram', secret: bot, text: 'Hello *world* <b>not bold</b> https://example.com', pictures: [] });
assert.deepEqual(first.posted, { id: '1', url: 'https://t.me/mychannel/1' });
const sentText = tg.sent.filter((s) => s.method === 'sendMessage').at(-1)!;
assert.equal(sentText.fields.text, 'Hello *world* <b>not bold</b> https://example.com');
assert.equal(sentText.fields.parse_mode, undefined, 'nothing in a post is read as formatting');
// a thread: each message answers the one before
const second = await act('publish', { provider: 'telegram', secret: bot, text: 'And on', pictures: [], replyTo: { parent: first.posted, root: first.posted } });
assert.equal(second.ok, true);
assert.equal(tg.sent.filter((s) => s.method === 'sendMessage').at(-1)!.fields.reply_parameters.message_id, 1);
// a private channel by number has a members-only link
assert.equal((await act('publish', { provider: 'telegram', secret: { ...bot, chatId: '-1001234567890' }, text: 'Private', pictures: [] })).posted.url, 'https://t.me/c/1234567890/3');
// pictures: one is a photo with the words as its caption, several an album with the caption on the first
await act('publish', { provider: 'telegram', secret: bot, text: 'A photo', pictures: [png] });
const photo = tg.sent.at(-1)!;
assert.deepEqual([photo.method, photo.fields.caption, photo.fields.files], ['sendPhoto', 'A photo', 1]);
await act('publish', { provider: 'telegram', secret: bot, text: 'An album', pictures: [png, png, png] });
const album = tg.sent.at(-1)!;
assert.equal(album.method, 'sendMediaGroup');
assert.deepEqual(JSON.parse(album.fields.media).map((m: any) => m.caption), ['An album', undefined, undefined]);
assert.equal(album.fields.files, 3);
// words too long for a caption follow the picture as their own message, answering it
const long = 'x'.repeat(1100);
const withLong = await act('publish', { provider: 'telegram', secret: bot, text: long, pictures: [png] });
const before = tg.sent.slice(-2);
assert.deepEqual(before.map((s) => s.method), ['sendPhoto', 'sendMessage']);
assert.equal(before[0]!.fields.caption, undefined);
assert.equal(before[1]!.fields.text, long);
assert.equal(before[1]!.fields.reply_parameters.message_id, Number(withLong.posted.id), 'the words answer the picture');
// refusals
tg.fail.push({ status: 429, json: { ok: false, error_code: 429, description: 'Too Many Requests: retry after 17', parameters: { retry_after: 17 } } });
const slow = await act('publish', { provider: 'telegram', secret: bot, text: 'x', pictures: [] });
assert.deepEqual([slow.kind, slow.retryAfter], ['rate-limit', 17]);
tg.fail.push({ status: 403, json: { ok: false, error_code: 403, description: 'Forbidden: bot is not a member of the channel chat' } });
const forbidden = await act('publish', { provider: 'telegram', secret: bot, text: 'x', pictures: [] });
assert.equal(forbidden.kind, 'rejected');
assert.match(forbidden.message, /bot is not a member of the channel chat/);
tg.fail.push({ status: 502, json: { ok: false, error_code: 502, description: 'Bad Gateway' } });
assert.equal((await act('publish', { provider: 'telegram', secret: bot, text: 'x', pictures: [] })).kind, 'temporary');
// numbers: the channel's members; a bot can't see views
const tgm = await act('metrics', { provider: 'telegram', secret: bot, ids: ['1'] });
assert.deepEqual([tgm.followers, tgm.stats], [321, {}]);
// no polls, no documents
await rejects('publish', { provider: 'telegram', secret: bot, text: 'x', pictures: [], poll: { question: 'Q?', options: ['a', 'b'], days: 3 } }, 400, /Telegram doesn’t do polls/);
// Telegram has no sign-in window
await rejects('oauth-start', { provider: 'telegram', clientId: 'x', redirectUri: REDIRECT }, 400, /doesn’t sign in this way/);
await rejects('oauth-finish', { provider: 'discord', clientId: 'x', redirectUri: REDIRECT, code: 'x' }, 400, /doesn’t sign in this way/);

// ======================================== Discord ========================================
const hook = `https://discord.com/api/webhooks/${DISCORD_ID}/${DISCORD_TOKEN}`;
const hookHere = `${dc.url}/api/webhooks/${DISCORD_ID}/${DISCORD_TOKEN}`;
const webhook = { webhookUrl: hook };
const dcheck = await act('check', { provider: 'discord', secret: webhook });
assert.deepEqual([dcheck.ok, dcheck.handle, dcheck.name, dcheck.profileUrl, dcheck.picture, dcheck.limits.maxChars], [true, 'LiferOS', 'LiferOS', 'https://discord.com/channels/111/222', `https://cdn.discordapp.com/avatars/${DISCORD_ID}/av1.png`, 2000]);
assert.ok(!JSON.stringify(dcheck).includes(DISCORD_TOKEN), 'the webhook’s own token is never answered');
// a message: nobody is pinged
const said = await act('publish', { provider: 'discord', secret: webhook, text: 'Hello @everyone and @here', pictures: [] });
assert.deepEqual(said.posted, { id: '91', url: 'https://discord.com/channels/111/222/91' });
const msg = dc.messages.at(-1)!;
assert.equal(msg.query, '?wait=true', 'it asks for the message back, so there is an id to link to');
assert.deepEqual(msg.fields, { content: 'Hello @everyone and @here', allowed_mentions: { parse: [] } });
// pictures are attachments with their descriptions
await act('publish', { provider: 'discord', secret: webhook, text: 'With pictures', pictures: [png, png] });
const attached = dc.messages.at(-1)!;
assert.equal(attached.fields.files, 2);
const payload = JSON.parse(attached.fields.payload_json);
assert.deepEqual([payload.content, payload.allowed_mentions, payload.attachments.map((a: any) => a.description)], ['With pictures', { parse: [] }, ['A cat', 'A cat']]);
// refusals
dc.fail.push({ status: 429, json: { message: 'You are being rate limited.', retry_after: 2.4, global: false } });
const dslow = await act('publish', { provider: 'discord', secret: webhook, text: 'x', pictures: [] });
assert.deepEqual([dslow.kind, dslow.retryAfter], ['rate-limit', 3]);
dc.fail.push({ status: 400, json: { message: 'Invalid Form Body', code: 50035 } });
const bad = await act('publish', { provider: 'discord', secret: webhook, text: 'x', pictures: [] });
assert.deepEqual([bad.kind, /Invalid Form Body/.test(bad.message)], ['rejected', true]);
const gone = await act('publish', { provider: 'discord', secret: { webhookUrl: `https://discord.com/api/webhooks/${DISCORD_ID}/${'z'.repeat(40)}` }, text: 'x', pictures: [] });
assert.equal(gone.kind, 'sign-in');
assert.match(gone.message, /doesn’t exist any more/);
// only Discord's own address is ever called
const asked = dc.addresses.length;
for (const evil of ['https://evil.example/api/webhooks/' + DISCORD_ID + '/' + DISCORD_TOKEN, `https://discord.com.evil.example/api/webhooks/${DISCORD_ID}/${DISCORD_TOKEN}`, 'http://discord.com/not-a-webhook', 'not an address', `https://user:pw@discord.com/api/webhooks/${DISCORD_ID}/${DISCORD_TOKEN}`]) {
  const refusedHook = await act('publish', { provider: 'discord', secret: { webhookUrl: evil }, text: 'x', pictures: [] });
  assert.equal(refusedHook.kind, 'sign-in', evil);
}
assert.equal(dc.addresses.length, asked, 'nothing was asked of any other address');
// canary and ptb addresses are Discord's too
assert.equal((await act('check', { provider: 'discord', secret: { webhookUrl: hook.replace('discord.com', 'canary.discord.com') } })).ok, true);
assert.deepEqual((await act('metrics', { provider: 'discord', secret: webhook, ids: [] })).followers, null, 'a webhook can’t read numbers');
await rejects('publish', { provider: 'discord', secret: webhook, text: 'x', pictures: [], document: { type: 'application/pdf', data: png.data, title: 't' } }, 400, /Discord doesn’t do documents/);
assert.ok(hookHere.startsWith(dc.url), 'the stand-in is reached by the test’s own address');

// ======================================== Threads ========================================
const start = await act('oauth-start', { provider: 'threads', clientId: 'thid', redirectUri: REDIRECT });
const auth = new URL(start.url);
assert.equal(auth.origin + auth.pathname, `${th.url}/oauth/authorize`);
assert.deepEqual([auth.searchParams.get('client_id'), auth.searchParams.get('scope'), auth.searchParams.get('response_type'), auth.searchParams.get('redirect_uri')], ['thid', 'threads_basic,threads_content_publish', 'code', REDIRECT]);
assert.match(start.state, /^liferos-social\.threads\./);
const back = new URL((await fetch(start.url, { redirect: 'manual' })).headers.get('location')!);
assert.equal(back.searchParams.get('state'), start.state);
await rejects('oauth-finish', { provider: 'threads', clientId: 'thid', redirectUri: REDIRECT, code: 'thcode' }, 400, /Threads App Secret/);
await rejects('oauth-finish', { provider: 'threads', clientId: 'thid', clientSecret: 'wrong', redirectUri: REDIRECT, code: 'thcode' }, 400, /didn’t accept the sign-in: Matching code was not found/);
const account = (await act('oauth-finish', { provider: 'threads', clientId: 'thid', clientSecret: 'th-secret', redirectUri: REDIRECT, code: 'thcode' })).accounts[0];
assert.deepEqual([account.handle, account.name, account.profileUrl, account.limits], ['@ana_t', 'Ana T', 'https://www.threads.com/@ana_t', { maxChars: 500, maxImages: 0 }]);
assert.deepEqual([account.secret.accessToken, account.secret.userId, account.secret.username], ['thlong', '5551234', 'ana_t'], 'the short sign-in was made a long one');
assert.ok(account.secret.expiresAt > Date.now() + 59 * 86_400_000 && account.secret.issuedAt <= Date.now(), 'about 60 days, and when it was made');
const sec = account.secret;
// a post: the container, then the publish, then the link
const posted = await act('publish', { provider: 'threads', secret: sec, text: 'First thought #books', pictures: [] });
assert.deepEqual(posted.posted, { id: 'media1', url: 'https://www.threads.com/@ana_t/post/media1' });
assert.deepEqual([th.containers[0]!.media_type, th.containers[0]!.text, th.containers[0]!.reply_to_id], ['TEXT', 'First thought #books', undefined]);
assert.deepEqual(th.published[0], { id: 'media1', creation: 'container1' });
// a thread is replies
await act('publish', { provider: 'threads', secret: sec, text: 'And another', pictures: [], replyTo: { parent: posted.posted, root: posted.posted } });
assert.equal(th.containers[1]!.reply_to_id, 'media1');
// a container Threads is still preparing is waited for, one that fails is said
(th as any).containerStatus.push('IN_PROGRESS', 'FINISHED');
assert.equal((await act('publish', { provider: 'threads', secret: sec, text: 'Slow one', pictures: [] })).ok, true);
(th as any).containerStatus.push('ERROR');
const failed = await act('publish', { provider: 'threads', secret: sec, text: 'x', pictures: [] });
assert.equal(failed.kind, 'rejected');
// no pictures: refused, not left out of the post
await rejects('publish', { provider: 'threads', secret: sec, text: 'x', pictures: [png] }, 400, /only takes a picture from a public web address/);
await rejects('publish', { provider: 'threads', secret: sec, text: 'x', pictures: [], poll: { question: 'Q?', options: ['a', 'b'], days: 3 } }, 400, /Threads doesn’t do polls/);
// refusals
th.fail.push({ status: 400, json: { error: { message: 'The user has exceeded the rate limit', code: 4 } } });
assert.equal((await act('publish', { provider: 'threads', secret: sec, text: 'x', pictures: [] })).kind, 'rate-limit');
th.fail.push({ status: 400, json: { error: { message: 'Error validating access token', code: 190 } } });
assert.equal((await act('publish', { provider: 'threads', secret: sec, text: 'x', pictures: [] })).kind, 'sign-in');
// the sign-in renews itself: not on its first day, not while there is plenty left, and then once a month is left
const fresh = await act('publish', { provider: 'threads', secret: sec, text: 'No renewal yet', pictures: [] });
assert.equal(fresh.renewedSecret, undefined, 'a new sign-in is left alone');
assert.equal(th.refreshes, 0);
const old = { ...sec, issuedAt: Date.now() - 3 * 86_400_000 };
assert.equal((await act('publish', { provider: 'threads', secret: old, text: 'Still plenty left', pictures: [] })).renewedSecret, undefined, 'two months left: no renewal');
const running = { ...sec, issuedAt: Date.now() - 40 * 86_400_000, expiresAt: Date.now() + 10 * 86_400_000 };
const renewed = await act('publish', { provider: 'threads', secret: running, text: 'After renewing', pictures: [] });
assert.equal(renewed.ok, true, JSON.stringify(renewed));
assert.equal(renewed.renewedSecret.accessToken, 'thlong2', 'the new sign-in is handed back to be kept');
assert.ok(renewed.renewedSecret.expiresAt > Date.now() + 59 * 86_400_000 && renewed.renewedSecret.issuedAt >= Date.now() - 5000);
assert.equal(th.refreshes, 1);
// one that has run out can't be renewed
const ran = await act('publish', { provider: 'threads', secret: { ...sec, expiresAt: Date.now() - 1000 }, text: 'x', pictures: [] });
assert.equal(ran.kind, 'sign-in');
assert.match(ran.message, /has run out \(it lasts 60 days\)/);
// no numbers
const thm = await act('metrics', { provider: 'threads', secret: sec, ids: ['media1'] });
assert.deepEqual([thm.followers, thm.stats], [null, {}]);

// ======================================== Instagram ========================================
const istart = await act('oauth-start', { provider: 'instagram', clientId: 'igid', redirectUri: REDIRECT });
const iauth = new URL(istart.url);
assert.equal(iauth.origin + iauth.pathname, `${ig.url}/oauth/authorize`);
assert.deepEqual([iauth.searchParams.get('client_id'), iauth.searchParams.get('scope'), iauth.searchParams.get('response_type')], ['igid', 'instagram_business_basic,instagram_business_content_publish', 'code']);
assert.match(istart.state, /^liferos-social\.instagram\./);
await fetch(istart.url, { redirect: 'manual' });
await rejects('oauth-finish', { provider: 'instagram', clientId: 'igid', redirectUri: REDIRECT, code: 'igcode' }, 400, /Instagram App Secret/);
await rejects('oauth-finish', { provider: 'instagram', clientId: 'igid', clientSecret: 'wrong', redirectUri: REDIRECT, code: 'igcode' }, 400, /didn’t accept the sign-in: Matching code was not found.*added to your app/);
const igAccount = (await act('oauth-finish', { provider: 'instagram', clientId: 'igid', clientSecret: 'ig-secret', redirectUri: REDIRECT, code: 'igcode' })).accounts[0];
assert.deepEqual([igAccount.handle, igAccount.name, igAccount.profileUrl, igAccount.limits], ['@ana_ig', 'Ana IG', 'https://www.instagram.com/ana_ig/', { maxChars: 2200, maxImages: 10 }]);
assert.deepEqual([igAccount.secret.accessToken, igAccount.secret.userId], ['iglong', '17841400000'], 'the long sign-in, and the professional account’s own id (not the app-scoped one)');
// Meta's older answer, the sign-in itself rather than a list of one, works too
ig.listAnswer = false;
assert.equal((await act('oauth-finish', { provider: 'instagram', clientId: 'igid', clientSecret: 'ig-secret', redirectUri: REDIRECT, code: 'igcode' })).accounts[0].secret.accessToken, 'iglong');
ig.listAnswer = true;
const isec = igAccount.secret;
// a personal account is told how to switch
ig.accountType = 'PERSONAL';
const personal = await act('check', { provider: 'instagram', secret: isec });
assert.equal(personal.kind, 'rejected');
assert.match(personal.message, /personal one.*Switch to professional account/);
ig.accountType = 'MEDIA_CREATOR';
assert.equal((await act('check', { provider: 'instagram', secret: isec })).ok, true, 'a Creator account can post');
ig.accountType = 'BUSINESS';
// one picture
const one = await act('publish', { provider: 'instagram', secret: isec, text: 'A caption #books', pictures: [], pictureUrls: ['https://outbox.test/a.jpg'] });
assert.deepEqual(one.posted, { id: 'm1', url: 'https://www.instagram.com/p/m1/' });
assert.deepEqual([ig.containers[0]!.image_url, ig.containers[0]!.caption, ig.containers[0]!.is_carousel_item], ['https://outbox.test/a.jpg', 'A caption #books', undefined]);
assert.deepEqual(ig.published[0], { id: 'm1', creation: 'c1' });
// a picture with no caption is fine
await act('publish', { provider: 'instagram', secret: isec, text: '', pictures: [], pictureUrls: ['https://outbox.test/b.jpg'] });
assert.equal(ig.containers.at(-1)!.caption, undefined);
// a carousel: each picture an item, then one container holding them in order
const igBefore = ig.containers.length;
const carousel = await act('publish', { provider: 'instagram', secret: isec, text: 'Three pictures', pictures: [], pictureUrls: ['https://outbox.test/1.jpg', 'https://outbox.test/2.jpg', 'https://outbox.test/3.jpg'] });
assert.equal(carousel.ok, true);
const made = ig.containers.slice(igBefore);
assert.deepEqual(made.slice(0, 3).map((c) => [c.image_url, c.is_carousel_item]), [['https://outbox.test/1.jpg', 'true'], ['https://outbox.test/2.jpg', 'true'], ['https://outbox.test/3.jpg', 'true']]);
assert.deepEqual([made[3]!.media_type, made[3]!.children, made[3]!.caption], ['CAROUSEL', `c${igBefore + 1},c${igBefore + 2},c${igBefore + 3}`, 'Three pictures']);
// a container Instagram is still preparing is waited for; one that failed is said
ig.statuses.push('IN_PROGRESS', 'FINISHED');
assert.equal((await act('publish', { provider: 'instagram', secret: isec, text: 'Slow', pictures: [], pictureUrls: ['https://outbox.test/s.jpg'] })).ok, true);
ig.statuses.push('ERROR');
const igBad = await act('publish', { provider: 'instagram', secret: isec, text: 'x', pictures: [], pictureUrls: ['https://outbox.test/x.jpg'] });
assert.equal(igBad.kind, 'rejected');
assert.match(igBad.message, /couldn’t use the picture.*JPEG pictures between 4:5 and 1.91:1/);
// what the relay refuses before asking Instagram anything
const asks = ig.containers.length;
await rejects('publish', { provider: 'instagram', secret: isec, text: 'words only', pictures: [], pictureUrls: [] }, 400, /needs a picture: it can’t post words alone/);
await rejects('publish', { provider: 'instagram', secret: isec, text: 'x', pictures: [png], pictureUrls: [] }, 400, /needs a picture/);
await rejects('publish', { provider: 'instagram', secret: isec, text: 'x', pictures: [], pictureUrls: ['ftp://outbox.test/a.jpg'] }, 400, /secure \(https\)/);
await rejects('publish', { provider: 'instagram', secret: isec, text: 'x', pictures: [], pictureUrls: ['not an address'] }, 400, /isn’t a web address/);
await rejects('publish', { provider: 'instagram', secret: isec, text: 'x', pictures: [], pictureUrls: ['https://user:pw@outbox.test/a.jpg'] }, 400, /no name or password/);
await rejects('publish', { provider: 'instagram', secret: isec, text: 'x', pictures: [], pictureUrls: Array.from({ length: 11 }, (_, i) => `https://outbox.test/${i}.jpg`) }, 400, /10 pictures at most/);
await rejects('publish', { provider: 'telegram', secret: bot, text: 'x', pictures: [], pictureUrls: ['https://outbox.test/a.jpg'] }, 400, /Telegram doesn’t take pictures by address/);
await rejects('publish', { provider: 'mastodon', server: th.url, secret: {}, text: 'x', pictures: [], pictureUrls: ['https://outbox.test/a.jpg'] }, 400, /Mastodon doesn’t take pictures by address/);
assert.equal(ig.containers.length, asks, 'Instagram was asked nothing for any of those');
// refusals
ig.fail.push({ status: 400, json: { error: { message: 'Application request limit reached', code: 4 } } });
assert.equal((await act('publish', { provider: 'instagram', secret: isec, text: 'x', pictures: [], pictureUrls: ['https://outbox.test/r.jpg'] })).kind, 'rate-limit');
ig.fail.push({ status: 400, json: { error: { message: 'Invalid parameter', code: 100, error_user_msg: 'The image aspect ratio is not supported.' } } });
const ratio = await act('publish', { provider: 'instagram', secret: isec, text: 'x', pictures: [], pictureUrls: ['https://outbox.test/r.jpg'] });
assert.deepEqual([ratio.kind, /aspect ratio is not supported/.test(ratio.message)], ['rejected', true], 'Instagram’s own words for the person are shown');
ig.fail.push({ status: 400, json: { error: { message: 'Error validating access token', code: 190 } } });
assert.equal((await act('publish', { provider: 'instagram', secret: isec, text: 'x', pictures: [], pictureUrls: ['https://outbox.test/r.jpg'] })).kind, 'sign-in');
// the sign-in renews itself, like Threads'
assert.equal(ig.refreshes, 0);
const igRenewed = await act('publish', { provider: 'instagram', secret: { ...isec, issuedAt: Date.now() - 40 * 86_400_000, expiresAt: Date.now() + 10 * 86_400_000 }, text: 'After renewing', pictures: [], pictureUrls: ['https://outbox.test/n.jpg'] });
assert.equal(igRenewed.renewedSecret?.accessToken, 'iglong2');
assert.equal(ig.refreshes, 1);
const igRan = await act('publish', { provider: 'instagram', secret: { ...isec, expiresAt: Date.now() - 1000 }, text: 'x', pictures: [], pictureUrls: ['https://outbox.test/r.jpg'] });
assert.equal(igRan.kind, 'sign-in');
// numbers: followers, and the likes and comments of the posts LiferOS made
ig.likes.m1 = { like_count: 31, comments_count: 4 };
const igm = await act('metrics', { provider: 'instagram', secret: isec, ids: ['m1'] });
assert.deepEqual([igm.followers, igm.following, igm.posts, igm.stats.m1], [777, 12, 40, { likes: 31, reposts: 0, replies: 4 }]);
await rejects('publish', { provider: 'instagram', secret: isec, text: 'x', pictures: [], pictureUrls: ['https://outbox.test/a.jpg'], poll: { question: 'Q?', options: ['a', 'b'], days: 3 } }, 400, /Instagram doesn’t do polls/);

await th.close();
await ig.close();
await tg.close();
await dc.close();
console.log('newnetworks ok');
process.exit(0);

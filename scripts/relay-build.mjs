// Builds LiferCompanion, the Android app that was Relay (apps/relay), and puts it where LiferOS hands it to phones:
// ~/.liferos/relay/LiferOS-Relay.apk, with apk.json saying which version it is. Sets up the tools first
// when they aren't there (scripts/relay-setup.mjs). Every build is signed with this computer's own Relay
// key (made the first time, kept in the tools folder under relay-signing): phones only take an update
// signed with the same key, so keep a copy of that folder.
//
//   npm run relay:build

import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ANDROID_HOME, GRADLE_HOME, GRADLE_USER_HOME, JAVA_HOME, TOOLS, setUpRelayTools } from './relay-setup.mjs';
import { APK_FILE, RELAY_DIR } from '../vite-plugins/relay/server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = path.join(ROOT, 'apps', 'relay');
const BUILT_APK = path.join(PROJECT, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
const SIGNING = path.join(TOOLS, 'relay-signing');
const KEYSTORE = path.join(SIGNING, 'relay-release.p12');
const KEYSTORE_INFO = path.join(SIGNING, 'keystore.json');
export const BUILD_RESULT = path.join(RELAY_DIR, 'build.json');
const windows = process.platform === 'win32';

function say(text) {
  console.log(`[relay:build] ${text}`);
}

function result(json) {
  fs.mkdirSync(RELAY_DIR, { recursive: true });
  fs.writeFileSync(BUILD_RESULT, JSON.stringify({ ...json, at: new Date().toISOString() }));
}

/** This computer's Relay key: made once (a PKCS12 store with one key, its password beside it). */
function signingKey() {
  if (fs.existsSync(KEYSTORE) && fs.existsSync(KEYSTORE_INFO)) return JSON.parse(fs.readFileSync(KEYSTORE_INFO, 'utf8'));
  fs.mkdirSync(SIGNING, { recursive: true });
  const password = crypto.randomBytes(24).toString('base64url');
  const keytool = path.join(JAVA_HOME, 'bin', windows ? 'keytool.exe' : 'keytool');
  const made = spawnSync(
    keytool,
    ['-genkeypair', '-keystore', KEYSTORE, '-storetype', 'PKCS12', '-alias', 'relay', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '36500', '-storepass', password, '-keypass', password, '-dname', 'CN=LiferOS Relay, O=LiferOS'],
    { encoding: 'utf8', windowsHide: true },
  );
  if (made.status !== 0) throw new Error(`couldn’t make the Relay key: ${(made.stderr || made.stdout).trim().split(/\r?\n/).pop()}`);
  const info = { storePassword: password, keyAlias: 'relay', keyPassword: password };
  fs.writeFileSync(KEYSTORE_INFO, JSON.stringify(info));
  say(`Made this computer’s Relay key (${SIGNING}). Keep a copy: updates must be signed with it.`);
  return info;
}

export function gradle(args, env) {
  return new Promise((resolve, reject) => {
    const launcher = path.join(GRADLE_HOME, 'bin', windows ? 'gradle.bat' : 'gradle');
    // cmd runs the .bat (Node won't start one by itself); the project is the working folder, so no path with spaces is passed.
    const child = windows
      ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', launcher, ...args], { cwd: PROJECT, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      : spawn(launcher, args, { cwd: PROJECT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let tail = '';
    const take = (chunk) => {
      const text = chunk.toString();
      process.stdout.write(text);
      tail = (tail + text).slice(-6000);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) return resolve();
      // Why, in Gradle's own words: Kotlin's errors ("e: …"), or the lines under "What went wrong".
      const lines = tail.split(/\r?\n/).map((l) => l.trim());
      const kotlin = lines.filter((l) => l.startsWith('e: ')).slice(0, 3);
      const at = lines.findIndex((l) => l.includes('What went wrong'));
      const wrong = at === -1 ? [] : lines.slice(at + 1, at + 8).filter((l) => l.startsWith('>')).map((l) => l.replace(/^>\s*/, ''));
      const why = [...kotlin, ...wrong].join(' ').slice(0, 800);
      reject(new Error(why || `Gradle stopped (${code})`));
    });
  });
}

/** What Gradle runs with: the tools in their folder, and (for a build to hand out) this computer's key. */
export function toolEnv(signing = null) {
  return {
    ...process.env,
    JAVA_HOME,
    ANDROID_HOME,
    ANDROID_SDK_ROOT: ANDROID_HOME,
    ANDROID_USER_HOME: path.join(TOOLS, 'android-user-home'),
    GRADLE_USER_HOME,
    ...(signing
      ? { RELAY_KEYSTORE: KEYSTORE, RELAY_KEYSTORE_PASSWORD: signing.storePassword, RELAY_KEY_ALIAS: signing.keyAlias, RELAY_KEY_PASSWORD: signing.keyPassword }
      : {}),
    PATH: `${path.join(JAVA_HOME, 'bin')}${path.delimiter}${process.env.PATH ?? ''}`,
  };
}

export async function buildRelay() {
  result({ running: true });
  await setUpRelayTools();
  const signing = signingKey();
  // The version counts minutes since 2026, so each build is newer than the last (phones only update to a newer one).
  const versionCode = Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 60_000);
  const versionName = `1.0.${versionCode}`;
  const env = toolEnv(signing);
  say(`Building LiferCompanion ${versionName}…`);
  // No daemon: nothing stays running after the build.
  await gradle(['assembleRelease', '--no-daemon', '--console=plain', `-PrelayVersionCode=${versionCode}`, `-PrelayVersionName=${versionName}`], env);
  if (!fs.existsSync(BUILT_APK)) throw new Error('the build finished without an app');
  fs.mkdirSync(RELAY_DIR, { recursive: true });
  fs.copyFileSync(BUILT_APK, APK_FILE);
  const bytes = fs.readFileSync(APK_FILE);
  const info = { versionCode, versionName, builtAt: new Date().toISOString(), size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
  fs.writeFileSync(path.join(RELAY_DIR, 'apk.json'), JSON.stringify(info));
  result({ ok: true, versionName });
  say(`LiferCompanion ${versionName} is ready (${(bytes.length / 1024 / 1024).toFixed(1)} MB): phones download it from LiferOS.`);
  return info;
}

const samePath = (a, b) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  buildRelay().catch((error) => {
    result({ ok: false, problem: error.message });
    console.error(`[relay:build] ${error.message}`);
    process.exit(1);
  });
}

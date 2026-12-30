// Sets up what building the Relay Android app needs, in one folder of the user's own (no admin rights,
// no Android Studio): Java (Microsoft's OpenJDK 21), Android's command-line tools with the SDK parts the
// app needs, and Gradle, all under %LOCALAPPDATA%\LiferOS\android (another OS: ~/.liferos/android).
// Safe to run again: what's there is kept. Installing the SDK accepts Google's Android SDK licence.
// Remove that folder to remove all of it.
//
//   npm run relay:setup

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOLS = process.env.LIFEROS_ANDROID_TOOLS || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'LiferOS', 'android') : path.join(os.homedir(), '.liferos', 'android'));
export const JAVA_HOME = path.join(TOOLS, 'jdk');
export const ANDROID_HOME = path.join(TOOLS, 'sdk');
export const GRADLE_VERSION = '9.8.0';
export const GRADLE_HOME = path.join(TOOLS, `gradle-${GRADLE_VERSION}`);
export const GRADLE_USER_HOME = path.join(TOOLS, 'gradle-home');
// Compose builds against Android 17's SDK (37.2); the app itself still installs on Android 10 and later.
export const SDK_PACKAGES = ['platform-tools', 'platforms;android-37.2', 'build-tools;37.0.0'];

const windows = process.platform === 'win32';
const JDK_URL = windows ? 'https://aka.ms/download-jdk/microsoft-jdk-21-windows-x64.zip' : `https://aka.ms/download-jdk/microsoft-jdk-21-${process.platform === 'darwin' ? 'macos' : 'linux'}-${process.arch === 'arm64' ? 'aarch64' : 'x64'}.tar.gz`;
const CMDLINE_TOOLS = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];
const GRADLE_URL = `https://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip`;

function say(text) {
  console.log(`[relay:setup] ${text}`);
}

async function download(url, file) {
  say(`Downloading ${path.basename(file)}…`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`${url} answered ${response.status}`);
  const out = fs.createWriteStream(file);
  for await (const chunk of response.body) out.write(chunk);
  await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())));
}

/**
 * Unpacks a zip or tar.gz. On Windows with Windows' own tar (10 and later), which reads zips too; a
 * GNU tar first on the PATH (Git Bash's) reads "C:" as another computer and can't open zips.
 */
function unpack(archive, into) {
  fs.mkdirSync(into, { recursive: true });
  const tar = windows ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  const result = spawnSync(tar, ['-xf', archive, '-C', into], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`couldn't unpack ${path.basename(archive)}`);
}

/** The single folder an archive unpacked into. */
function onlyFolder(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory());
  if (entries.length !== 1) throw new Error(`expected one folder in ${dir}`);
  return path.join(dir, entries[0].name);
}

async function latestCommandLineTools() {
  const xml = await (await fetch('https://dl.google.com/android/repository/repository2-3.xml')).text();
  const block = /<remotePackage path="cmdline-tools;latest">([\s\S]*?)<\/remotePackage>/.exec(xml)?.[1] ?? '';
  const file = new RegExp(`commandlinetools-${CMDLINE_TOOLS}-\\d+_latest\\.zip`).exec(block)?.[0];
  if (!file) throw new Error('couldn’t find the Android command-line tools to download');
  return `https://dl.google.com/android/repository/${file}`;
}

async function setUpJava() {
  if (fs.existsSync(path.join(JAVA_HOME, 'bin', windows ? 'java.exe' : 'java'))) return say('Java is there.');
  const work = path.join(TOOLS, 'download-jdk');
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const archive = path.join(work, windows ? 'jdk.zip' : 'jdk.tar.gz');
  await download(JDK_URL, archive);
  unpack(archive, path.join(work, 'out'));
  let home = onlyFolder(path.join(work, 'out'));
  if (fs.existsSync(path.join(home, 'Contents', 'Home'))) home = path.join(home, 'Contents', 'Home');
  fs.renameSync(home, JAVA_HOME);
  fs.rmSync(work, { recursive: true, force: true });
  say('Java is set up.');
}

async function setUpAndroidTools() {
  const latest = path.join(ANDROID_HOME, 'cmdline-tools', 'latest');
  if (!fs.existsSync(path.join(latest, 'bin'))) {
    const work = path.join(TOOLS, 'download-cmdline-tools');
    fs.rmSync(work, { recursive: true, force: true });
    fs.mkdirSync(work, { recursive: true });
    const archive = path.join(work, 'cmdline-tools.zip');
    await download(await latestCommandLineTools(), archive);
    unpack(archive, path.join(work, 'out'));
    fs.mkdirSync(path.dirname(latest), { recursive: true });
    fs.renameSync(path.join(work, 'out', 'cmdline-tools'), latest);
    fs.rmSync(work, { recursive: true, force: true });
    say('Android’s command-line tools are set up.');
  } else say('Android’s command-line tools are there.');

  const sdkmanager = path.join(latest, 'bin', windows ? 'sdkmanager.bat' : 'sdkmanager');
  const env = { ...process.env, JAVA_HOME, ANDROID_HOME, ANDROID_SDK_ROOT: ANDROID_HOME };
  const run = (args, input) => {
    const result = spawnSync(sdkmanager, [`--sdk_root=${ANDROID_HOME}`, ...args], { env, input, encoding: 'utf8', shell: windows, maxBuffer: 64 * 1024 * 1024 });
    if (result.status !== 0) throw new Error(`sdkmanager ${args.join(' ')} stopped: ${(result.stderr || result.stdout || '').trim().split(/\r?\n/).slice(-3).join(' ')}`);
    return result.stdout;
  };
  const missing = SDK_PACKAGES.filter((p) => !fs.existsSync(path.join(ANDROID_HOME, ...p.split(';'))));
  if (missing.length === 0) return say('The Android SDK parts are there.');
  say('Accepting the Android SDK licence…');
  run(['--licenses'], 'y\n'.repeat(40));
  say(`Installing ${missing.join(', ')}…`);
  run(missing.map((p) => (windows ? `"${p}"` : p)));
  say('The Android SDK parts are installed.');
}

async function setUpGradle() {
  if (fs.existsSync(path.join(GRADLE_HOME, 'bin'))) return say('Gradle is there.');
  const work = path.join(TOOLS, 'download-gradle');
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const archive = path.join(work, 'gradle.zip');
  await download(GRADLE_URL, archive);
  unpack(archive, path.join(work, 'out'));
  fs.renameSync(onlyFolder(path.join(work, 'out')), GRADLE_HOME);
  fs.rmSync(work, { recursive: true, force: true });
  say('Gradle is set up.');
}

export async function setUpRelayTools() {
  fs.mkdirSync(TOOLS, { recursive: true });
  say(`Everything goes in ${TOOLS}`);
  await setUpJava();
  await setUpAndroidTools();
  await setUpGradle();
}

const samePath = (a, b) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  setUpRelayTools()
    .then(() => say('Ready: npm run relay:build builds the app.'))
    .catch((error) => {
      console.error(`[relay:setup] ${error.message}`);
      process.exit(1);
    });
}

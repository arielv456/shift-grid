#!/usr/bin/env node
// Runs the Firebase CLI with a JDK ≥ 21 on PATH (firebase-tools 15 needs it for the emulators).
// Order: JAVA_HOME if it is ≥ 21, then `/usr/libexec/java_home -v 21+` (macOS), then Homebrew's keg-only openjdk@21.
//   node scripts/run-emulators.mjs emulators:exec --only firestore,auth --project demo-shift-grid "vitest run --project emulator"
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const MIN_JAVA = 21;

// `java -version` prints to stderr.
function javaMajor(home) {
  const { stderr } = spawnSync(join(home, 'bin', 'java'), ['-version'], { encoding: 'utf8' });
  return Number(/version "(\d+)/.exec(stderr ?? '')?.[1] ?? 0);
}

function findJavaHome() {
  const candidates = [process.env.JAVA_HOME];
  try {
    candidates.push(
      execFileSync('/usr/libexec/java_home', ['-v', `${String(MIN_JAVA)}+`], {
        encoding: 'utf8',
      }).trim(),
    );
  } catch {
    // Not macOS or no matching JDK registered; try the next candidate.
  }
  candidates.push('/opt/homebrew/opt/openjdk@21', '/usr/local/opt/openjdk@21');
  return candidates.find(
    (home) => home && existsSync(join(home, 'bin', 'java')) && javaMajor(home) >= MIN_JAVA,
  );
}

const javaHome = findJavaHome();
if (!javaHome) {
  console.error(`No JDK ${String(MIN_JAVA)}+ found. Install one, e.g.: brew install openjdk@21`);
  process.exit(1);
}
const env = {
  ...process.env,
  JAVA_HOME: javaHome,
  PATH: `${join(javaHome, 'bin')}${delimiter}${process.env.PATH ?? ''}`,
};

// Against a real project (anything but demo-*), emulated functions reach real services. They must do so as
// the Firebase CLI login, never through a personal Application Default
// Credentials file, an exported token or a key file: the Admin SDK looks for ADC under HOME, so HOME points
// at an empty folder while the CLI still finds its own login through XDG_CONFIG_HOME.
const args = process.argv.slice(2);
const projectFlag = args.findIndex((arg) => arg === '--project' || arg === '-P');
const project = projectFlag === -1 ? '' : (args[projectFlag + 1] ?? '');
if (!project.startsWith('demo-')) {
  env.XDG_CONFIG_HOME = process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config');
  env.HOME = mkdtempSync(join(tmpdir(), 'shift-grid-no-adc-'));
  delete env.FIREBASE_TOKEN;
  delete env.GOOGLE_APPLICATION_CREDENTIALS;
}

const result = spawnSync('npx', ['firebase', ...process.argv.slice(2)], { stdio: 'inherit', env });
process.exit(result.status ?? 1);

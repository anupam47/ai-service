import { spawnSync } from 'node:child_process';
import readline from 'node:readline/promises';
import process from 'node:process';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    if (options.allowFailure) {
      return result;
    }
    throw new Error(`${command} ${args.join(' ')} failed with exit code ${String(result.status)}`);
  }

  return result;
}

function output(command, args) {
  const result = run(command, args, { capture: true });
  return result.stdout.trim();
}

function hasCommand(command) {
  const result = spawnSync('sh', ['-c', `command -v ${command}`], {
    encoding: 'utf8',
    stdio: 'ignore',
  });
  return result.status === 0;
}

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const message = args
  .filter((argument) => argument !== '--dry-run')
  .join(' ')
  .trim();

if (message.length < 10) {
  console.error('Provide a meaningful commit message of at least 10 characters.');
  console.error('Example: npm run release:dev -- "feat: implement interview foundation"');
  process.exit(2);
}

if (!hasCommand('git')) {
  console.error('Git is not available in PATH.');
  process.exit(1);
}
if (!hasCommand('gh')) {
  console.error('GitHub CLI (gh) is not available in PATH.');
  process.exit(1);
}

const auth = run('gh', ['auth', 'status'], { allowFailure: true });
if (auth.status !== 0) {
  console.error('GitHub CLI is not authenticated. Run: gh auth login');
  process.exit(1);
}

const gitRoot = output('git', ['rev-parse', '--show-toplevel']);
if (gitRoot !== process.cwd()) {
  console.error('Run this release script from the workspace repository root.');
  process.exit(1);
}

const branch = output('git', ['branch', '--show-current']);
if (branch !== 'develop') {
  console.error(`Current branch is "${branch}". Switch to develop before release.`);
  process.exit(1);
}

const remoteResult = run('git', ['remote', 'get-url', 'origin'], {
  allowFailure: true,
  capture: true,
});
if (remoteResult.status !== 0) {
  console.error('No origin remote is configured. Add the verified GitHub repository remote first.');
  console.error('Example: git remote add origin https://github.com/<owner>/ai-service.git');
  process.exit(1);
}
const remoteUrl = remoteResult.stdout.trim();

run('git', ['fetch', 'origin', '--prune']);
const repositoryJson = output('gh', ['repo', 'view', '--json', 'nameWithOwner,url']);
const repository = JSON.parse(repositoryJson);

const normalizeRemote = (value) =>
  value
    .trim()
    .replace(/^git@github\.com:/, 'github.com/')
    .replace(/^https:\/\/github\.com\//, 'github.com/')
    .replace(/\.git$/, '')
    .replace(/\/$/, '');

const normalizedRemote = normalizeRemote(remoteUrl);
const normalizedRepository = normalizeRemote(repository.url);
if (!normalizedRemote.endsWith(normalizedRepository)) {
  console.error(`Origin "${remoteUrl}" does not match GitHub repository "${repository.url}".`);
  process.exit(1);
}

const remoteDevelopExists = spawnSync(
  'git',
  ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/develop'],
  { stdio: 'ignore' },
);

if (remoteDevelopExists.status === 0) {
  const divergence = output('git', [
    'rev-list',
    '--left-right',
    '--count',
    'develop...origin/develop',
  ]).split(/\s+/);
  const ahead = Number(divergence[0] ?? 0);
  const behind = Number(divergence[1] ?? 0);
  if (ahead > 0 && behind > 0) {
    console.error('develop and origin/develop have diverged. Rebase or merge before releasing.');
    process.exit(1);
  }
  if (behind > 0) {
    console.error('develop is behind origin/develop. Pull the remote changes before releasing.');
    process.exit(1);
  }
}

const remoteMainExists = spawnSync(
  'git',
  ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main'],
  { stdio: 'ignore' },
);

if (remoteMainExists.status === 0) {
  const mainDivergence = output('git', [
    'rev-list',
    '--left-right',
    '--count',
    'develop...origin/main',
  ])
    .split(/\s+/)
    .map((value) => Number(value));
  const developOnly = mainDivergence[0] ?? 0;
  const mainOnly = mainDivergence[1] ?? 0;

  if (mainOnly > 0) {
    console.error(
      `develop is behind origin/main by ${mainOnly} commit(s), or the branches have diverged.`,
    );
    console.error(
      'Safely synchronize before releasing: git switch develop && git merge origin/main',
    );
    console.error(
      'Resolve conflicts manually, run validation, and push develop without rewriting history.',
    );
    process.exit(1);
  }

  if (developOnly === 0 && mainOnly === 0) {
    console.log('develop and origin/main are synchronized.');
  }
}

console.log('\nPending changes:');
run('git', ['status', '--short', '--branch']);

if (dryRun) {
  console.log('\nDry-run complete. No changes were staged, committed, pushed, or merged.');
  process.exit(0);
}

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});
const answer = (await rl.question('\nStage and release these changes? [y/N] '))
  .trim()
  .toLowerCase();
rl.close();
if (answer !== 'y' && answer !== 'yes') {
  console.log('Release cancelled. No changes were staged or modified.');
  process.exit(0);
}

const checks = [
  ['npm', ['run', 'format:check']],
  ['npm', ['run', 'lint']],
  ['npm', ['run', 'typecheck']],
  ['npm', ['test']],
  ['npm', ['run', 'build']],
];

for (const [command, arguments_] of checks) {
  console.log(`\nRunning ${command} ${arguments_.join(' ')}`);
  run(command, arguments_);
}

run('git', ['add', '-A']);

const stagedFiles = output('git', ['diff', '--cached', '--name-only']).split(/\n/).filter(Boolean);

const deniedPatterns = [
  /^\.env$/,
  /^\.env\./,
  /(^|\/)\.env$/,
  /(^|\/)\.env\./,
  /(^|\/)\.git\//,
  /(^|\/)node_modules\//,
  /(^|\/)dist\//,
  /\.pem$/i,
  /\.key$/i,
  /(^|\/)credentials[^/]*$/i,
];

const sensitiveFiles = stagedFiles.filter((file) =>
  deniedPatterns.some((pattern) => pattern.test(file)),
);
if (sensitiveFiles.length > 0) {
  console.error('Sensitive or generated files are staged. Unstage them before retrying.');
  console.error(sensitiveFiles.join('\n'));
  process.exit(1);
}

const stagedDiff = output('git', ['diff', '--cached', '--stat']);
console.log(`\nStaged changes:\n${stagedDiff}`);

const stagedChanges = output('git', ['diff', '--cached', '--name-only']);
if (stagedChanges) {
  run('git', ['commit', '-m', message]);
} else {
  console.log('No uncommitted changes; reusing the existing develop commit.');
}

run('git', ['push', 'origin', 'develop']);

const existingPr = output('gh', [
  'pr',
  'list',
  '--head',
  'develop',
  '--base',
  'main',
  '--state',
  'open',
  '--json',
  'url',
]);
const prs = JSON.parse(existingPr);

let prUrl;
if (prs.length > 0) {
  prUrl = prs[0].url;
  console.log(`Reusing existing pull request: ${prUrl}`);
} else {
  const title = message.length > 72 ? `${message.slice(0, 69)}...` : message;
  const body = [
    '## Release',
    '',
    `- Source: \`develop\``,
    `- Target: \`main\``,
    '',
    '## Verification',
    '',
    '- Formatting check passed',
    '- ESLint passed',
    '- Type checking passed',
    '- Automated tests passed',
    '- Production build passed',
  ].join('\n');

  prUrl = output('gh', [
    'pr',
    'create',
    '--base',
    'main',
    '--head',
    'develop',
    '--title',
    title,
    '--body',
    body,
  ]);
  console.log(`Created pull request: ${prUrl}`);
}

run('gh', ['pr', 'merge', prUrl, '--auto', '--merge']);

console.log('\nAuto-merge requested with merge-commit strategy.');
console.log(`Pull request: ${prUrl}`);
run('gh', ['pr', 'view', prUrl, '--json', 'state,mergeable,statusCheckRollup']);

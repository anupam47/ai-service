export function parseCommitList(output) {
  const [left = '0', right = '0'] = output.trim().split(/\s+/);
  return { left: Number(left), right: Number(right) };
}

export function compareCommitSha(actual, expected) {
  if (!actual || !expected) {
    return false;
  }
  return actual.toLowerCase().startsWith(expected.toLowerCase());
}

export function classifyPullRequest(pr) {
  if (pr?.state === 'MERGED') {
    return pr.mergeCommit?.oid ? 'merged' : 'merged_missing_commit';
  }
  if (pr?.state === 'CLOSED') {
    return 'closed';
  }
  if (pr?.mergeable === 'CONFLICTING') {
    return 'conflict';
  }
  return 'open';
}

export function classifyWorkflow(run) {
  if (!run?.status) {
    return 'pending';
  }
  if (run.status !== 'completed') {
    return 'pending';
  }
  if (run.conclusion === 'success') {
    return 'success';
  }
  if (
    run.conclusion === 'failure' ||
    run.conclusion === 'cancelled' ||
    run.conclusion === 'timed_out'
  ) {
    return 'failed';
  }
  return 'pending';
}

export function classifyDeployment(versionResponse, healthStatus, expectedCommit) {
  if (healthStatus !== 200) {
    return 'old_or_unhealthy';
  }
  if (!versionResponse || typeof versionResponse !== 'object') {
    return 'missing_metadata';
  }
  if (versionResponse.commit === null || versionResponse.commit === undefined) {
    return 'missing_metadata';
  }
  if (!compareCommitSha(versionResponse.commit, expectedCommit)) {
    return 'old_deployment';
  }
  return 'matched';
}

export function isFastForwardEligible(baseCommit, targetCommit, containsTarget) {
  return Boolean(baseCommit && targetCommit && containsTarget);
}

export function isPastDeadline(deadline, now = Date.now()) {
  return now >= deadline;
}

export function shouldResumeRelease(args) {
  return args.includes('--resume-pr');
}

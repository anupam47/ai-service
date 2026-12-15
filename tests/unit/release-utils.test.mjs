import { describe, expect, it } from 'vitest';
import {
  classifyDeployment,
  classifyPullRequest,
  classifyWorkflow,
  compareCommitSha,
  isFastForwardEligible,
  isPastDeadline,
  parseCommitList,
  shouldResumeRelease,
} from '../../scripts/release-utils.mjs';

describe('release utility logic', () => {
  it('parses commit divergence', () => {
    expect(parseCommitList('2 1')).toEqual({ left: 2, right: 1 });
  });

  it('compares abbreviated commit SHAs safely', () => {
    expect(compareCommitSha('499fcf55d53a', '499fcf55')).toBe(true);
    expect(compareCommitSha('6324e20', '499fcf55')).toBe(false);
  });

  it('detects failed and successful workflows', () => {
    expect(classifyWorkflow({ status: 'in_progress' })).toBe('pending');
    expect(classifyWorkflow({ status: 'completed', conclusion: 'success' })).toBe('success');
    expect(classifyWorkflow({ status: 'completed', conclusion: 'failure' })).toBe('failed');
  });

  it('detects PR closure, conflicts, and merges', () => {
    expect(classifyPullRequest({ state: 'CLOSED' })).toBe('closed');
    expect(classifyPullRequest({ mergeable: 'CONFLICTING' })).toBe('conflict');
    expect(classifyPullRequest({ state: 'MERGED', mergeCommit: { oid: '499fcf55' } })).toBe(
      'merged',
    );
  });

  it('detects old, missing, and matching deployments', () => {
    expect(classifyDeployment({ commit: '499fcf55' }, 200, '499fcf55')).toBe('matched');
    expect(classifyDeployment({ commit: '6324e20' }, 200, '499fcf55')).toBe('old_deployment');
    expect(classifyDeployment({ commit: null }, 200, '499fcf55')).toBe('missing_metadata');
    expect(classifyDeployment({ commit: '499fcf55' }, 503, '499fcf55')).toBe('old_or_unhealthy');
  });

  it('requires both commits for fast-forward eligibility', () => {
    expect(isFastForwardEligible('6324e20', '499fcf55', true)).toBe(true);
    expect(isFastForwardEligible('', '499fcf55', true)).toBe(false);
  });

  it('detects bounded polling timeout and resume mode', () => {
    expect(isPastDeadline(100, 100)).toBe(true);
    expect(isPastDeadline(101, 100)).toBe(false);
    expect(shouldResumeRelease(['--resume-pr', '12'])).toBe(true);
    expect(shouldResumeRelease(['--dry-run'])).toBe(false);
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { RepositoryWorkStatus } from '../assets/repository-work-status.js';

test('detects pull requests and issues separately', async () => {
  const calls = [];
  const api = {
    async get(path) {
      calls.push(path);
      return path.includes('/pulls') ? [{ number: 1 }] : [];
    },
    async request(path) {
      calls.push(path);
      return { data: [{ number: 2, title: 'Real issue' }], link: null };
    },
  };
  const inspector = new RepositoryWorkStatus(api, () => 1000);
  const result = await inspector.inspect({ id: 7, full_name: 'owner/repo' });
  assert.equal(result.hasPullRequests, true);
  assert.equal(result.hasIssues, true);
  assert.equal(calls.length, 2);
});

test('does not count pull requests as issues and caches successful results', async () => {
  let requests = 0;
  const api = {
    async get() {
      requests++;
      return [{ number: 1 }];
    },
    async request() {
      requests++;
      return {
        data: [{ number: 1, pull_request: { url: 'https://api.github.com/pulls/1' } }],
        link: null,
      };
    },
  };
  const inspector = new RepositoryWorkStatus(api, () => 1000);
  const repo = { id: 9, full_name: 'owner/repo' };
  const first = await inspector.inspect(repo);
  const second = await inspector.inspect(repo);
  assert.equal(first.hasPullRequests, true);
  assert.equal(first.hasIssues, false);
  assert.equal(second, first);
  assert.equal(requests, 2);
});

test('continues past pull requests until it finds a real issue', async () => {
  let issuePages = 0;
  const api = {
    async get() {
      return [];
    },
    async request(path) {
      issuePages++;
      if (path.endsWith('page=1'))
        return {
          data: Array.from({ length: 100 }, (_, i) => ({
            number: i + 1,
            pull_request: { url: 'https://api.github.com/pulls/' + (i + 1) },
          })),
          link: '<https://api.github.com/repos/owner/repo/issues?page=2>; rel="next"',
        };
      return { data: [{ number: 101, title: 'Issue' }], link: null };
    },
  };
  const inspector = new RepositoryWorkStatus(api);
  const result = await inspector.inspect({ id: 10, full_name: 'owner/repo' });
  assert.equal(result.hasIssues, true);
  assert.equal(issuePages, 2);
});

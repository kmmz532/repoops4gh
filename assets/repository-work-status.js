const cacheTtl = 10 * 60 * 1000;
const pageSize = 100;

export class RepositoryWorkStatus {
  constructor(api, now = Date.now) {
    this.api = api;
    this.now = now;
    this.cache = new Map();
  }

  async inspect(repo, { force = false } = {}) {
    const key = String(repo.id ?? repo.full_name);
    const cached = this.cache.get(key);
    if (!force && cached && this.now() - cached.checkedAt < cacheTtl) return cached;

    const base = '/repos/' + repo.full_name.split('/').map(encodeURIComponent).join('/');
    const [pulls, issues] = await Promise.all([
      this.api.get(base + '/pulls?state=all&per_page=1'),
      this.findIssue(base),
    ]);
    const value = {
      hasPullRequests: Array.isArray(pulls) && pulls.length > 0,
      hasIssues: issues,
      checkedAt: this.now(),
    };
    this.cache.set(key, value);
    return value;
  }

  async findIssue(base) {
    for (let page = 1; page <= 100; page++) {
      const { data, link } = await this.api.request(
        base + '/issues?state=all&per_page=' + pageSize + '&page=' + page,
      );
      if (!Array.isArray(data)) throw new Error('Unexpected issues response');
      if (data.some((item) => !item.pull_request)) return true;
      if (data.length < pageSize || (link && !link.includes('rel="next"'))) return false;
    }
    throw new Error('Issue scan exceeds 10,000 results');
  }

  async inspectMany(repos, { onProgress = () => {}, force = false, concurrency = 4 } = {}) {
    const results = new Map();
    const errors = [];
    let cursor = 0;
    let completed = 0;
    const worker = async () => {
      while (cursor < repos.length) {
        const repo = repos[cursor++];
        try {
          results.set(repo.id, await this.inspect(repo, { force }));
        } catch (error) {
          errors.push({ repo, error });
        }
        onProgress(++completed, repos.length);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(concurrency, repos.length) }, () => worker()),
    );
    return { results, errors };
  }
}

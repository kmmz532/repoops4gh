const $ = (id) => document.getElementById(id);
const make = (tag, text, attrs = {}) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'className') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else node.setAttribute(key, value);
  }
  return node;
};

export function initWorkItems() {
  let api = null;
  let repos = [];
  let login = '';
  let kind = 'pr';
  let state = 'open';
  let page = 1;
  const seenItems = new Set();
  let loading = false;
  let queryTimer;
  const pageSize = 50;

  const tabs = [...$('work-kind').querySelectorAll('button')];
  const list = $('work-results');
  const status = $('work-status');

  function setContext(nextApi, nextRepos, nextUser) {
    api = nextApi;
    repos = nextRepos || [];
    login = nextUser?.login || '';
    const select = $('work-repository');
    const current = select.value;
    select.replaceChildren(new Option('すべてのリポジトリ', ''));
    for (const repo of repos) {
      select.add(new Option(repo.full_name, repo.full_name));
    }
    if ([...select.options].some((option) => option.value === current)) select.value = current;
  }

  function queryStrings() {
    if (!login) throw new Error('ログイン中のGitHubアカウントを確認できません。');
    const related =
      kind === 'pr'
        ? [
            `is:pr involves:${login}`,
            `is:pr commenter:${login}`,
            `is:pr review-requested:${login}`,
          ]
        : [`is:issue involves:${login}`, `is:issue commenter:${login}`];
    const filters = [];
    if (state !== 'all') filters.push(state === 'merged' ? 'is:merged' : 'is:' + state);
    if (kind === 'pr' && $('work-draft').checked) filters.push('draft:true');
    if ($('work-repository').value) filters.push('repo:' + $('work-repository').value);
    const text = $('work-search').value.trim();
    if (text) filters.push(text);
    return related.map((query) => [query, ...filters].join(' '));
  }

  async function load({ append = false } = {}) {
    if (!api || loading) return;
    loading = true;
    $('work-load-more').disabled = true;
    $('work-search-button').disabled = true;
    status.textContent = 'GitHubから取得中…';
    if (!append) {
      page = 1;
      list.replaceChildren();
      seenItems.clear();
    }
    try {
      const results = await Promise.all(
        queryStrings().map((query) => {
          const q = encodeURIComponent(query);
          return api.get(
            '/search/issues?q=' +
              q +
              '&sort=updated&order=desc&per_page=' +
              pageSize +
              '&page=' +
              page,
          );
        }),
      );
      if (results.some((result) => !Array.isArray(result.items)))
        throw new Error('GitHubから予期しない応答が返された。');
      const items = new Map();
      for (const result of results) {
        for (const item of result.items) {
          const key = item.id || item.html_url;
          if (key && !seenItems.has(key)) items.set(key, item);
        }
      }
      const ordered = [...items.entries()].sort(
        (a, b) => Date.parse(b[1].updated_at || 0) - Date.parse(a[1].updated_at || 0),
      );
      for (const [key] of ordered) seenItems.add(key);
      renderItems(ordered.map(([, item]) => item));
      const shown = list.childElementCount;
      const hasMore = results.some(
        (result) => result.items.length === pageSize && page * pageSize < result.total_count,
      );
      status.textContent = '重複を除いて ' + shown + '件を表示';
      if (results.some((result) => result.incomplete_results))
        status.textContent += '（検索結果は一部のみ）';
      $('work-load-more').hidden = !hasMore || page >= 10;
      $('work-load-more').textContent = 'さらに読み込む';
      if (page >= 10 && hasMore)
        status.textContent += '。GitHub検索APIの上限により、ここから先は取得できません。';
    } catch (error) {
      status.textContent = '取得に失敗: ' + (error?.message || String(error));
      $('work-load-more').hidden = true;
    } finally {
      loading = false;
      $('work-load-more').disabled = false;
      $('work-search-button').disabled = false;
    }
  }

  function renderItems(items) {
    const fragment = document.createDocumentFragment();
    for (const item of items) {
      const article = make('article', undefined, { className: 'work-item' });
      const top = make('div', undefined, { className: 'work-item-top' });
      const repoName = (item.repository_url || '').replace('https://api.github.com/repos/', '');
      top.append(
        make('span', repoName || 'Repository', { className: 'work-repo' }),
        make(
          'span',
          item.state === 'open' ? 'Open' : item.pull_request?.merged_at ? 'Merged' : 'Closed',
          {
            className: 'work-state' + (item.state === 'open' ? ' is-open' : ''),
          },
        ),
      );
      if (kind === 'pr' && item.draft)
        top.append(make('span', 'Draft', { className: 'work-state' }));
      const link = make('a', '#' + item.number + ' ' + item.title, {
        href: item.html_url,
        target: '_blank',
        rel: 'noopener noreferrer',
        className: 'work-title',
      });
      const meta = make('div', undefined, { className: 'work-meta' });
      const author = item.user?.login ? '@' + item.user.login : '作成者不明';
      const updated = item.updated_at ? new Date(item.updated_at).toLocaleString() : '';
      meta.append(make('span', author), make('span', '更新 ' + updated));
      if (item.comments) meta.append(make('span', 'コメント ' + item.comments));
      const labels = make('div', undefined, { className: 'work-labels' });
      for (const label of (item.labels || []).slice(0, 6))
        labels.append(make('span', label.name || String(label), { className: 'work-label' }));
      article.append(top, link, meta);
      if (labels.childElementCount) article.append(labels);
      fragment.append(article);
    }
    list.append(fragment);
  }

  async function load({ append = false } = {}) {
    if (!api || loading) return;
    loading = true;
    $('work-load-more').disabled = true;
    $('work-search-button').disabled = true;
    status.textContent = 'GitHubから取得中…';
    if (!append) {
      page = 1;
      list.replaceChildren();
    }
    try {
      const q = encodeURIComponent(queryString());
      const result = await api.get(
        '/search/issues?q=' + q + '&sort=updated&order=desc&per_page=' + pageSize + '&page=' + page,
      );
      if (!Array.isArray(result.items)) throw new Error('GitHubから予期しない応答が返された。');
      total = result.total_count || 0;
      renderItems(result.items);
      const shown = list.childElementCount;
      status.textContent =
        total +
        '件中 ' +
        shown +
        '件を表示' +
        (result.incomplete_results ? '（検索結果は一部のみ）' : '');
      $('work-load-more').hidden = shown >= total || result.items.length < pageSize || page >= 10;
      $('work-load-more').textContent = 'さらに読み込む';
      if (page >= 10 && shown < total)
        status.textContent += '。GitHub検索APIの上限により、ここから先は取得できません。';
    } catch (error) {
      status.textContent = '取得に失敗: ' + (error?.message || String(error));
      $('work-load-more').hidden = true;
    } finally {
      loading = false;
      $('work-load-more').disabled = false;
      $('work-search-button').disabled = false;
    }
  }

  function chooseKind(next) {
    kind = next;
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.kind === kind));
    $('work-draft-field').hidden = kind !== 'pr';
    $('work-state').querySelector('[data-state="merged"]').hidden = kind !== 'pr';
    if (kind !== 'pr' && state === 'merged') {
      state = 'open';
      for (const button of $('work-state').querySelectorAll('button'))
        button.setAttribute('aria-pressed', String(button.dataset.state === state));
    }
    load();
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => chooseKind(tab.dataset.kind));
  });
  for (const button of $('work-state').querySelectorAll('button')) {
    button.addEventListener('click', () => {
      state = button.dataset.state;
      for (const other of $('work-state').querySelectorAll('button'))
        other.setAttribute('aria-pressed', String(other === button));
      load();
    });
  }
  $('work-search-button').addEventListener('click', () => load());
  $('work-search').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') load();
  });
  $('work-search').addEventListener('input', () => {
    clearTimeout(queryTimer);
    queryTimer = setTimeout(() => load(), 350);
  });
  $('work-repository').addEventListener('change', () => load());
  $('work-draft').addEventListener('change', () => load());
  $('work-load-more').addEventListener('click', () => {
    page++;
    load({ append: true });
  });

  return {
    setContext,
    show() {
      if (!api) {
        status.textContent = 'GitHubにログインしてから利用できます。';
        return;
      }
      load();
    },
    reset() {
      api = null;
      repos = [];
      list.replaceChildren();
      status.textContent = '';
      $('work-load-more').hidden = true;
    },
  };
}

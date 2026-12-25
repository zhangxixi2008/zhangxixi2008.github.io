(function () {
  'use strict';

  function countTags(index, filters) {
    const counts = new Uint32Array(index.tags.length);
    let articles = 0;
    for (const [year, tags, categories] of index.posts) {
      if (filters.year !== '' && year !== Number(filters.year)) continue;
      if (filters.category !== '' && !categories.includes(Number(filters.category))) continue;
      articles++;
      for (const id of tags) counts[id]++;
    }
    const keyword = filters.keyword.trim().toLocaleLowerCase();
    const matches = index.tags.map((tag, id) => ({ ...tag, id, count: counts[id] }))
      .filter(tag => tag.count > 0 && tag.name.toLocaleLowerCase().includes(keyword))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
    return { articles, matches };
  }

  function fontSize(count, max) {
    if (max <= 1) return 1.1;
    return 0.95 + 1.9 * Math.log(count) / Math.log(max);
  }

  function init() {
    const root = document.getElementById('blog-tag-cloud');
    const data = document.getElementById('btc-data');
    if (!root || !data || root.dataset.ready) return;

    try {
      const index = JSON.parse(data.textContent);
      const get = id => root.querySelector('#btc-' + id);
      const search = get('search');
      const category = get('category');
      const year = get('year');
      const limit = get('limit');
      const view = get('view');
      const results = get('results');
      const status = get('status');
      const empty = get('empty');

      function option(select, value, label) {
        const el = document.createElement('option');
        el.value = value;
        el.textContent = label;
        select.appendChild(el);
      }

      index.categories.map((cat, id) => ({ ...cat, id }))
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
        .forEach(cat => option(category, String(cat.id), cat.name));
      [...new Set(index.posts.map(post => post[0]).filter(Number.isInteger))]
        .sort((a, b) => b - a).forEach(y => option(year, String(y), String(y)));

      function render() {
        const { articles, matches } = countTags(index, {
          year: year.value, category: category.value, keyword: search.value
        });
        const visible = Number(limit.value) || matches.length;
        const shown = matches.slice(0, visible);
        const max = matches[0]?.count || 1;
        const fragment = document.createDocumentFragment();

        for (const tag of shown) {
          const link = document.createElement('a');
          link.className = 'btc-tag';
          link.href = tag.url;
          link.title = tag.name + ' · 筛选范围内 ' + tag.count + ' 篇（打开完整标签归档）';
          link.style.setProperty('--btc-size', fontSize(tag.count, max).toFixed(3) + 'rem');
          link.dataset.tone = String(5 - Math.min(5, Math.floor(Math.log2(tag.count))));
          const name = document.createElement('span');
          name.className = 'btc-name';
          name.textContent = tag.name;
          const number = document.createElement('span');
          number.className = 'btc-count';
          number.textContent = String(tag.count);
          link.append(name, number);
          fragment.appendChild(link);
        }
        results.dataset.view = view.value;
        results.replaceChildren(fragment);
        status.textContent = articles + ' 篇文章 · ' + matches.length + ' 个标签 · 显示 ' + shown.length + ' 个';
        empty.hidden = matches.length > 0;
      }

      for (const control of [category, year, limit, view]) control.addEventListener('change', render);
      search.addEventListener('input', render);
      get('reset').addEventListener('click', () => {
        search.value = category.value = year.value = '';
        limit.value = '100';
        view.value = 'cloud';
        render();
      });

      render();
      root.dataset.ready = 'true';
      document.getElementById('btc-fallback').hidden = true;
      root.hidden = false;
    } catch (error) {
      // Keep Butterfly's original links usable if data or client initialization fails.
      console.error('Tag cloud initialization failed', error);
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { countTags, fontSize };
  } else {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
    document.addEventListener('pjax:complete', init);
  }
}());

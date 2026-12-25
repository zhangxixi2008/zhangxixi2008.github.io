(function () {
  'use strict';

  const PAGE_SIZE = 30;
  const SORTS = ['date-desc', 'date-asc', 'title-asc', 'title-desc'];
  const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
  const normalize = value => String(value || '').trim().toLocaleLowerCase();
  const pathKey = value => {
    let path;
    try { path = new URL(value, 'https://category.invalid').pathname; } catch (_) { return ''; }
    try { path = decodeURI(path); } catch (_) { /* leave invalid encoding intact */ }
    return path.replace(/\/index\.html$/, '/').replace(/\/+$/, '') || '/';
  };

  function prepareIndex(index) {
    if (index.version !== 1 || !Array.isArray(index.categories) ||
        !Array.isArray(index.posts) || !Array.isArray(index.tags)) throw new Error('Invalid category index');
    const categories = index.categories.map((category, id) => ({ ...category, id, children: [] }));
    const paths = new Map(categories.map(category => [pathKey(category.url), category.id]));
    const roots = [];
    for (const cat of categories) {
      if (categories[cat.parent] && cat.parent !== cat.id) categories[cat.parent].children.push(cat.id);
      else roots.push(cat.id);
    }
    const sortIds = ids => ids.sort((a, b) => collator.compare(categories[a].name, categories[b].name));
    sortIds(roots);
    for (const cat of categories) sortIds(cat.children);
    function lineage(id) {
      const result = [];
      const seen = new Set();
      while (categories[id] && !seen.has(id)) {
        seen.add(id);
        result.unshift(id);
        id = categories[id].parent;
      }
      return result;
    }
    for (const cat of categories) cat.lineage = lineage(cat.id);
    const posts = index.posts.map(post => ({
      ...post,
      keyword: normalize(post.title),
      year: post.date.slice(0, 4),
      tagNames: post.tags.map(id => index.tags[id]).filter(name => typeof name === 'string'),
      pathNames: post.leaves.map(id => categories[id]?.lineage.map(i => categories[i].name).join(' / ')).filter(Boolean)
    }));
    return { ...index, categories, posts, paths, roots };
  }

  // Paths, not Hexo database IDs or display names, identify saved categories.
  function readState(index, url, saved = {}, restore = false) {
    url = new URL(url, 'https://category.invalid');
    const params = url.searchParams;
    const route = pathKey(url.pathname);
    const atRoot = route === pathKey(index.root);
    let cat = index.paths.get(route) ?? -1;
    let legacyPage = 1;
    if (!atRoot && cat === -1) {
      const suffix = '/' + String(index.paginationDir).replace(/^\/+|\/+$/g, '') + '/';
      const position = route.lastIndexOf(suffix);
      if (position >= 0 && /^\d+$/.test(route.slice(position + suffix.length))) {
        cat = index.paths.get(route.slice(0, position)) ?? -1;
        const previousPage = Number(route.slice(position + suffix.length));
        if (cat !== -1 && Number.isSafeInteger(previousPage) && previousPage > 0) {
          legacyPage = Math.floor((previousPage - 1) * index.legacyPageSize / PAGE_SIZE) + 1;
        }
      }
    }
    // Explicit root links (all=1 or any filters) never restore another category.
    if (atRoot && params.has('category')) cat = index.paths.get(pathKey(params.get('category'))) ?? -1;
    else if (atRoot && restore && !params.toString() && saved.category) cat = index.paths.get(pathKey(saved.category)) ?? -1;
    const sort = params.get('sort') || saved.sort;
    const year = params.get('year') || '';
    const tag = params.get('tag') || '';
    const page = Number(params.get('page') || legacyPage);
    return {
      cat,
      q: params.get('q') || '',
      year: /^\d{4}$/.test(year) ? year : '',
      tag: index.tags.includes(tag) ? tag : '',
      sort: SORTS.includes(sort) ? sort : 'date-desc',
      page: Number.isSafeInteger(page) && page > 0 ? page : 1
    };
  }

  function stateURL(index, state, origin) {
    const category = index.categories[state.cat];
    const url = new URL(category && category.hasArchive !== false ? category.url : index.root, origin);
    if (!category) url.searchParams.set('all', '1');
    else if (category.hasArchive === false) url.searchParams.set('category', category.url);
    if (state.q) url.searchParams.set('q', state.q);
    if (state.year) url.searchParams.set('year', state.year);
    if (state.tag) url.searchParams.set('tag', state.tag);
    url.searchParams.set('sort', state.sort);
    if (state.page > 1) url.searchParams.set('page', String(state.page));
    return url;
  }

  function selectPosts(index, state) {
    const keyword = normalize(state.q);
    const years = new Map();
    const tags = new Map();
    const matches = [];
    function inc(map, key) { if (key) map.set(key, (map.get(key) || 0) + 1); }
    for (const post of index.posts) {
      if (state.cat >= 0 && !post.categories.includes(state.cat)) continue;
      if (keyword && !post.keyword.includes(keyword)) continue;
      const yearMatch = !state.year || post.year === state.year;
      const tagMatch = !state.tag || post.tagNames.includes(state.tag);
      if (tagMatch) inc(years, post.year);
      if (yearMatch) for (const tag of post.tagNames) inc(tags, tag);
      if (yearMatch && tagMatch) matches.push(post);
    }
    // Keep the current facet selectable even when another filter makes it empty.
    if (state.year && !years.has(state.year)) years.set(state.year, 0);
    if (state.tag && !tags.has(state.tag)) tags.set(state.tag, 0);
    const direction = state.sort.endsWith('asc') ? 1 : -1;
    const byTitle = state.sort.startsWith('title');
    matches.sort((a, b) =>
      direction * (byTitle ? collator.compare(a.title, b.title) : a.time - b.time) ||
      collator.compare(a.title, b.title) || a.url.localeCompare(b.url));
    return { matches, years, tags };
  }

  function treeMatches(index, query) {
    const keyword = normalize(query);
    if (!keyword) return null;
    const matched = new Set(), visible = new Set(), opened = new Set();
    for (const cat of index.categories) {
      if (!normalize(cat.name).includes(keyword)) continue;
      matched.add(cat.id);
      for (const id of cat.lineage) visible.add(id);
      for (const id of cat.lineage.slice(0, -1)) opened.add(id);
    }
    return { matched, visible, opened };
  }

  function mount(root, index) {
    const $ = id => root.querySelector('#bcw-' + id);
    const storageKey = 'blog-category-workbench-v1:' + pathKey(index.root);
    function readSaved() {
      try { return JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; }
      catch (_) { return {}; }
    }
    const saved = readSaved();
    const expanded = new Set(Array.isArray(saved.expanded) ?
      saved.expanded.map(url => index.paths.get(pathKey(url))).filter(id => id !== undefined) : []);
    let state = readState(index, location.href, saved, true);
    let results = [];
    let searchTimer;
    let composing = false;
    let mobileOpen = false;
    // On an explicit deep link the selected node must be visible, even when
    // the previously saved tree had its ancestors collapsed.
    function revealSelection() {
      for (const id of index.categories[state.cat]?.lineage.slice(0, -1) || []) expanded.add(id);
    }
    if (!Array.isArray(saved.expanded) || saved.category !== (index.categories[state.cat]?.url || null)) revealSelection();

    function persist() {
      try {
        localStorage.setItem(storageKey, JSON.stringify({
          category: index.categories[state.cat]?.url || null, sort: state.sort,
          expanded: [...expanded].map(id => index.categories[id]?.url).filter(Boolean)
        }));
      } catch (_) { /* private browsing or storage disabled */ }
    }
    function node(tag, className, value) {
      const el = document.createElement(tag);
      if (className) el.className = className;
      if (value !== undefined) el.textContent = value;
      return el;
    }
    function action(label, fn, className) {
      const b = node('button', className, label);
      b.type = 'button';
      b.addEventListener('click', fn);
      return b;
    }
    function categoryLink(id, label, className) {
      const next = { cat: id, q: '', year: '', tag: '', sort: state.sort, page: 1 };
      const a = node('a', className, label);
      a.href = stateURL(index, next, location.origin).href;
      a.addEventListener('click', event => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        event.stopPropagation();
        chooseCategory(id);
      });
      return a;
    }
    function setMobile(open) {
      mobileOpen = open;
      root.classList.toggle('bcw-tree-open', open);
      $('mobile-toggle').setAttribute('aria-expanded', String(open));
      $('mobile-toggle').textContent = open ? '收起分类导航' : '分类导航';
    }
    function chooseCategory(id) {
      cancelQuery();
      state = { cat: id, q: '', year: '', tag: '', sort: state.sort, page: 1 };
      $('query').value = '';
      revealSelection();
      setMobile(false);
      render('push', true, true);
    }
    function renderTree() {
      const search = treeMatches(index, $('tree-search').value);
      const container = $('tree');
      const active = document.activeElement;
      const focusKey = container.contains(active) ? active.dataset.bcwFocus : null;
      const fragment = document.createDocumentFragment();
      const all = categoryLink(-1, '全部文章', 'bcw-tree-link bcw-all');
      all.dataset.bcwFocus = 'all';
      if (state.cat === -1) all.setAttribute('aria-current', 'page');
      all.append(node('span', 'bcw-count', index.posts.length));
      fragment.append(all);

      function branch(id, level) {
        const cat = index.categories[id];
        if (search && !search.visible.has(id)) return null;
        const children = search ? cat.children.filter(i => search.visible.has(i)) : cat.children;
        const open = search ? search.opened.has(id) : expanded.has(id);
        const wrapper = node('div', 'bcw-branch');
        const row = node('div', 'bcw-tree-row');
        row.style.setProperty('--bcw-depth', level);
        if (state.cat === id) row.classList.add('bcw-selected');
        if (children.length) {
          const toggle = action(open ? '▾' : '▸', () => {
            if (expanded.has(id)) expanded.delete(id); else expanded.add(id);
            persist();
            renderTree();
          }, 'bcw-tree-toggle');
          toggle.disabled = Boolean(search);
          toggle.setAttribute('aria-expanded', String(open));
          toggle.setAttribute('aria-label', (open ? '折叠 ' : '展开 ') + cat.name);
          toggle.dataset.bcwFocus = 'toggle-' + id;
          row.append(toggle);
        } else row.append(node('span', 'bcw-tree-spacer'));
        const link = categoryLink(id, cat.name, 'bcw-tree-link');
        link.dataset.bcwFocus = 'cat-' + id;
        link.title = cat.lineage.map(i => index.categories[i].name).join(' / ');
        if (state.cat === id) link.setAttribute('aria-current', 'page');
        if (search?.matched.has(id)) link.classList.add('bcw-tree-match');
        link.append(node('span', 'bcw-count', cat.count));
        row.append(link);
        wrapper.append(row);
        if (open) for (const child of children) {
          const childNode = branch(child, level + 1);
          if (childNode) wrapper.append(childNode);
        }
        return wrapper;
      }
      for (const id of index.roots) {
        const item = branch(id, 0);
        if (item) fragment.append(item);
      }
      if (search && !search.matched.size) fragment.append(node('p', 'bcw-muted bcw-no-category', '没有匹配的分类。'));
      container.replaceChildren(fragment);
      $('expand').disabled = $('collapse').disabled = Boolean(search);
      if (focusKey && !(mobileOpen === false && matchMedia('(max-width: 760px)').matches)) {
        const next = [...container.querySelectorAll('[data-bcw-focus]')].find(el => el.dataset.bcwFocus === focusKey);
        next?.focus({ preventScroll: true });
      }
    }
    function renderDetails() {
      const category = index.categories[state.cat];
      const path = $('breadcrumb');
      const fragment = document.createDocumentFragment();
      fragment.append(categoryLink(-1, '全部分类'));
      if (category) for (const id of category.lineage) {
        fragment.append(node('span', 'bcw-separator', '/'));
        if (id === state.cat) fragment.append(node('span', 'bcw-current', index.categories[id].name));
        else fragment.append(categoryLink(id, index.categories[id].name));
      }
      path.replaceChildren(fragment);
      $('title').textContent = category?.name || '全部文章';
      $('total').textContent = (category?.count ?? index.posts.length) + ' 篇文章';
      const children = $('children');
      const links = document.createDocumentFragment();
      for (const id of category?.children || index.roots) {
        const child = index.categories[id];
        const a = categoryLink(id, child.name, 'bcw-child');
        a.append(node('span', 'bcw-count', child.count));
        links.append(a);
      }
      children.replaceChildren(links);
      children.hidden = !children.childElementCount;
      document.title = (category?.name || 'Categories 专栏') + ' | ' + root.dataset.siteTitle;
      const banner = document.querySelector('#page-site-info #site-title');
      if (banner) banner.textContent = 'Categories 专栏';
    }
    function fillSelect(el, blank, map, selected, compare) {
      const fragment = document.createDocumentFragment();
      fragment.append(new Option(blank, ''));
      for (const [value, count] of [...map].sort(compare)) fragment.append(new Option(value + ' (' + count + ')', value));
      el.replaceChildren(fragment);
      el.value = selected;
    }
    function renderPosts() {
      const { matches, years, tags } = selectPosts(index, state);
      results = matches;
      const totalPages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
      state.page = Math.min(state.page, totalPages);
      fillSelect($('year'), '全部年份', years, state.year, (a, b) => b[0].localeCompare(a[0]));
      fillSelect($('tag'), '全部标签', tags, state.tag, (a, b) => b[1] - a[1] || collator.compare(a[0], b[0]));
      $('sort').value = state.sort;
      const start = (state.page - 1) * PAGE_SIZE;
      const shown = matches.slice(start, start + PAGE_SIZE);
      const fragment = document.createDocumentFragment();
      for (const post of shown) {
        const row = node('div', 'bcw-article');
        const a = node('a', 'bcw-article-title', post.title);
        a.href = post.url;
        const path = node('span', 'bcw-article-path', post.pathNames.join(' · ') || '未分类');
        const date = node('time', 'bcw-article-date', post.date || '—');
        if (post.date) date.dateTime = post.date;
        row.append(a, path, date);
        fragment.append(row);
      }
      $('results').replaceChildren(fragment);
      $('empty').hidden = shown.length > 0;
      $('random').disabled = matches.length === 0;
      $('status').textContent = matches.length ? '共 ' + matches.length + ' 篇 · ' + (start + 1) + '–' + (start + shown.length) : '共 0 篇';
      const pagination = $('pagination');
      const pages = document.createDocumentFragment();
      function go(page) {
        syncQuery();
        const num = Math.min(Math.max(1, page), Math.max(1, Math.ceil(results.length / PAGE_SIZE)));
        if (num === state.page) return;
        state.page = num;
        render('push');
        $('status').scrollIntoView({ block: 'nearest' });
      }
      if (totalPages > 1) {
        const prev = action('上一页', () => go(state.page - 1));
        prev.disabled = state.page === 1;
        pages.append(prev);
        const visible = [...new Set([1, state.page - 1, state.page, state.page + 1, totalPages])]
          .filter(page => page >= 1 && page <= totalPages).sort((a, b) => a - b);
        let previous = 0;
        for (const page of visible) {
          if (previous && page > previous + 1) pages.append(node('span', 'bcw-muted', '…'));
          const b = action(String(page), () => go(page));
          if (page === state.page) {
            b.setAttribute('aria-current', 'page');
            b.disabled = true;
          }
          pages.append(b);
          previous = page;
        }
        const next = action('下一页', () => go(state.page + 1));
        next.disabled = state.page === totalPages;
        pages.append(next);
      }
      pagination.replaceChildren(pages);
      pagination.hidden = totalPages === 1;
    }
    function writeHistory(mode) {
      const url = stateURL(index, state, location.origin);
      if (url.href !== location.href) history[mode + 'State'](history.state, '', url.href);
    }
    function render(mode, details = false, tree = false) {
      if (tree) renderTree();
      if (details) renderDetails();
      renderPosts();
      if (mode) writeHistory(mode);
      persist();
    }
    function cancelQuery() { clearTimeout(searchTimer); searchTimer = undefined; }
    function syncQuery() {
      cancelQuery();
      const q = $('query').value;
      if (q !== state.q) {
        state.q = q;
        state.page = 1;
        render('replace');
      }
    }
    function scheduleQuery() {
      cancelQuery();
      if (!composing) searchTimer = setTimeout(syncQuery, 100);
    }
    function updateControl(key, value) {
      syncQuery();
      state[key] = value;
      state.page = 1;
      render('push');
    }
    $('tree-search').addEventListener('input', renderTree);
    $('expand').addEventListener('click', () => {
      for (const cat of index.categories) if (cat.children.length) expanded.add(cat.id);
      persist(); renderTree();
    });
    $('collapse').addEventListener('click', () => { expanded.clear(); persist(); renderTree(); });
    $('mobile-toggle').addEventListener('click', () => setMobile(!mobileOpen));
    $('query').addEventListener('compositionstart', () => { composing = true; cancelQuery(); });
    $('query').addEventListener('compositionend', () => { composing = false; scheduleQuery(); });
    $('query').addEventListener('input', scheduleQuery);
    $('query').addEventListener('change', syncQuery);
    for (const key of ['year', 'tag', 'sort']) $(key).addEventListener('change', event => updateControl(key, event.target.value));
    $('reset').addEventListener('click', () => {
      cancelQuery();
      state.q = state.year = state.tag = $('query').value = '';
      state.sort = 'date-desc';
      state.page = 1;
      render('push');
    });
    $('random').addEventListener('click', () => {
      syncQuery();
      if (results.length) location.assign(results[Math.floor(Math.random() * results.length)].url);
    });
    $('copy').addEventListener('click', async () => {
      syncQuery();
      const link = stateURL(index, state, location.origin).href;
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(link);
        $('feedback').textContent = '链接已复制。';
      } catch (_) {
        const input = node('textarea');
        input.value = link;
        input.style.cssText = 'position:fixed;top:0;left:-9999px';
        document.body.append(input);
        input.select();
        let copied = false;
        try { copied = document.execCommand('copy'); } catch (_) { /* use manual copy */ }
        input.remove();
        $('copy').focus();
        if (copied) $('feedback').textContent = '链接已复制。';
        else {
          $('feedback').textContent = '无法自动复制，请手动复制。';
          window.prompt('复制当前分类链接', link);
        }
      }
    });
    function restoreLocation() {
      if (!root.isConnected) return;
      cancelQuery();
      composing = false;
      state = readState(index, location.href, {}, false);
      $('query').value = state.q;
      revealSelection();
      render(null, true, true);
    }
    window.addEventListener('popstate', restoreLocation);
    document.addEventListener('pjax:send', () => {
      cancelQuery();
      window.removeEventListener('popstate', restoreLocation);
    }, { once: true });

    $('query').value = state.q;
    render('replace', true, true);

  }

  async function init() {
    const root = document.getElementById('blog-category-workbench');
    if (!root || root.dataset.ready) return;
    root.dataset.ready = 'loading';
    try {
      const response = await fetch(root.dataset.index);
      if (!response.ok) throw new Error('Index fetch failed: ' + response.status);
      const index = prepareIndex(await response.json());
      if (!root.isConnected) return;
      mount(root, index);
      root.dataset.ready = 'true';
      root.hidden = false;
      const fallback = document.getElementById('bcw-fallback');
      if (fallback) fallback.hidden = true;
    } catch (error) {
      // Failed downloads / older browsers still have Butterfly's original archive.
      console.error('Category workbench initialization failed', error);
      delete root.dataset.ready;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { PAGE_SIZE, prepareIndex, readState, stateURL, selectPosts, treeMatches };
  } else {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
    document.addEventListener('pjax:complete', init);
  }
}());

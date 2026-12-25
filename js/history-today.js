(function () {
  'use strict';

  const pad = value => String(value).padStart(2, '0');
  const daysInMonth = month => new Date(Date.UTC(2000, month, 0)).getUTCDate();
  const dateKey = (month, day) => pad(month) + '-' + pad(day);

  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{2}-\d{2}$/.test(value)) return false;
    const [month, day] = value.split('-').map(Number);
    return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(month);
  }

  function today(now = new Date()) {
    return dateKey(now.getMonth() + 1, now.getDate());
  }

  function shiftDate(key, delta) {
    const [month, day] = key.split('-').map(Number);
    const date = new Date(Date.UTC(2000, month - 1, day + delta));
    return dateKey(date.getUTCMonth() + 1, date.getUTCDate());
  }

  function readDate(url, fallback) {
    const key = new URL(url).searchParams.get('date');
    return validDate(key) ? key : fallback;
  }

  function dateURL(url, key) {
    const result = new URL(url);
    result.searchParams.set('date', key);
    return result.href;
  }

  function historicalPosts(posts, year, category, catalog = new Map()) {
    return posts.filter(post => post.year < year && (!category ||
      post.categories.some(key => catalog.get(key)?.ancestors.includes(category))));
  }

  function groupByYear(posts) {
    const groups = new Map();
    for (const post of posts) {
      if (!groups.has(post.year)) groups.set(post.year, []);
      groups.get(post.year).push(post);
    }
    return [...groups].sort((a, b) => b[0] - a[0]);
  }

  // The data and page paths are derived from the actual script URL.
  function createLoader(scriptURL, fetcher = fetch) {
    const requests = new Map();
    function load(file) {
      const url = new URL('../data/history/' + file + '.json', scriptURL).href;
      if (!requests.has(file)) {
        requests.set(file, Promise.resolve().then(() => fetcher(url)).then(response => {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.json();
        }).catch(error => {
          requests.delete(file);
          throw error;
        }));
      }
      return requests.get(file);
    }
    return load;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { daysInMonth, dateKey, validDate, today, shiftDate, readDate, dateURL, historicalPosts, groupByYear, createLoader };
    return;
  }

  const scriptURL = document.currentScript.src;
  const load = createLoader(scriptURL);
  const pageURL = new URL('../history/', scriptURL).href;

  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }

  function link(post) {
    const a = element('a', 'history-post-link', post.title);
    a.href = post.url;
    return a;
  }

  function button(text, label) {
    const b = element('button', 'history-button', text);
    b.type = 'button';
    if (label) b.setAttribute('aria-label', label);
    return b;
  }

  function select(label) {
    const s = element('select', 'history-select');
    s.setAttribute('aria-label', label);
    return s;
  }

  function option(value, label) {
    const node = element('option', '', label);
    node.value = value;
    return node;
  }

  function dateLabel(key) {
    const [month, day] = key.split('-').map(Number);
    return month + ' 月 ' + day + ' 日';
  }

  function renderSidebar(root) {
    const now = new Date();
    const key = today(now);
    const date = element('div', 'history-sidebar-date', dateLabel(key));
    const rows = element('div', 'history-sidebar-list');
    const all = element('a', 'history-sidebar-link', '查看全部历史文章');
    // Use the implicit date, so revisiting the link on another day opens that day.
    all.href = pageURL;
    root.replaceChildren(date, rows, all);

    load(key).then(posts => {
      const matches = historicalPosts(posts, now.getFullYear(), '');
      if (!matches.length) {
        rows.append(element('div', 'history-muted', '往年的今天暂无文章'));
        return;
      }
      for (const [year, group] of groupByYear(matches.slice(0, 3))) {
        const heading = element('div', 'history-sidebar-year', year + ' 年 · ' + (now.getFullYear() - year) + ' 年前');
        rows.append(heading);
        for (const post of group) rows.append(link(post));
      }
      all.textContent = '查看全部 ' + matches.length + ' 篇';
    }).catch(() => {
      rows.append(element('div', 'history-muted', '历史文章暂时无法加载'));
    });
  }

  function renderPage(root) {
    const currentDate = () => today();
    const currentYear = () => new Date().getFullYear();
    let key = readDate(location.href, currentDate());
    let category = '';
    let catalog = new Map();
    let categoryReady = false;
    let posts = [];
    let ready = false;
    let request = 0;

    const toolbar = element('div', 'history-toolbar');
    const previous = button('‹', '前一天');
    const next = button('›', '后一天');
    const back = button('回到今天');
    const month = select('月份');
    const day = select('日期');
    for (let i = 1; i <= 12; i++) month.append(option(String(i), i + ' 月'));

    const dateControls = element('div', 'history-date-controls');
    dateControls.append(previous, month, day, next);
    toolbar.append(dateControls, back);

    const filter = element('div', 'history-filter');
    const categories = select('按分类筛选（包含后代分类）');
    categories.append(option('', '全部分类'));
    categories.disabled = true;
    const summary = element('div', 'history-summary');
    summary.setAttribute('role', 'status');
    filter.append(categories, summary);
    const list = element('div', 'history-list');
    root.replaceChildren(toolbar, filter, list);

    // Restore only the date from the URL; the category remains in place while browsing dates.
    const syncControls = () => {
      const [m, d] = key.split('-').map(Number);
      month.value = String(m);
      day.replaceChildren(...Array.from({ length: daysInMonth(m) }, (_, i) => option(String(i + 1), (i + 1) + ' 日')));
      day.value = String(d);
    };

    function renderPosts() {
      if (!ready) return;
      const year = currentYear();
      const matches = historicalPosts(posts, year, category, catalog);
      const groups = groupByYear(matches);
      summary.textContent = matches.length + ' 篇文章 · ' + groups.length + ' 个年份';
      list.replaceChildren();
      if (!matches.length) {
        list.append(element('p', 'history-status', category ? '此分类在所选日期没有历史文章' : '往年的这一天暂无文章'));
        return;
      }
      for (const [groupYear, items] of groups) {
        const section = element('section', 'history-year-group');
        const header = element('div', 'history-year-header');
        const title = element('h2', 'history-year-title', groupYear + ' 年');
        header.append(title, element('span', 'history-muted', (year - groupYear) + ' 年前'),
          element('span', 'history-year-count', items.length + ' 篇文章'));
        section.append(header);
        const frag = document.createDocumentFragment();
        for (const post of items) {
          const row = element('div', 'history-post');
          row.append(link(post));
          const paths = post.categories.map(cat => catalog.get(cat)?.names.join(' / ')).filter(Boolean);
          if (paths.length) row.append(element('div', 'history-post-path', paths.join(' · ')));
          frag.append(row);
        }
        section.append(frag);
        list.append(section);
      }
    }

    async function refresh() {
      const token = ++request;
      ready = false;
      summary.textContent = '';
      list.replaceChildren(element('p', 'history-status', '正在加载历史文章…'));
      try {
        const items = await load(key);
        // The catalog is tiny and is requested only on the full page.
        if (!categoryReady) {
          const data = await load('categories');
          if (token !== request) return;
          catalog = new Map(data.map(cat => [cat.key, cat]));
          const sorted = data.slice().sort((a, b) => a.names.join(' / ').localeCompare(b.names.join(' / '), 'zh-CN', { numeric: true }));
          categories.replaceChildren(option('', '全部分类'), ...sorted.map(cat => option(cat.key, cat.names.join(' / '))));
          categories.value = category;
          categories.disabled = false;
          categoryReady = true;
        }
        if (token !== request) return;
        posts = items;
        ready = true;
        renderPosts();
      } catch (_) {
        if (token !== request) return;
        const retry = button('重试');
        retry.addEventListener('click', refresh);
        const status = element('div', 'history-status', '历史文章暂时无法加载。');
        status.append(retry);
        list.replaceChildren(status);
      }
    }

    function navigate(nextKey) {
      if (!validDate(nextKey)) return;
      if (nextKey !== key || !new URL(location.href).searchParams.has('date')) {
        history.pushState(null, '', dateURL(location.href, nextKey));
      }
      key = nextKey;
      syncControls();
      refresh();
    }

    previous.addEventListener('click', () => navigate(shiftDate(key, -1)));
    next.addEventListener('click', () => navigate(shiftDate(key, 1)));
    back.addEventListener('click', () => navigate(currentDate()));
    month.addEventListener('change', () => navigate(dateKey(Number(month.value), Math.min(Number(day.value), daysInMonth(Number(month.value))))));
    day.addEventListener('change', () => navigate(dateKey(Number(month.value), Number(day.value))));
    categories.addEventListener('change', () => {
      category = categories.value;
      renderPosts();
    });
    window.addEventListener('popstate', () => {
      key = readDate(location.href, currentDate());
      syncControls();
      refresh();
    });

    const specified = new URL(location.href).searchParams.get('date');
    if (specified !== null && !validDate(specified)) history.replaceState(null, '', dateURL(location.href, key));
    syncControls();
    refresh();
  }

  function init() {
    const page = document.getElementById('blog-history-today');
    const sidebar = document.getElementById('blog-history-sidebar');
    if (page) renderPage(page);
    if (sidebar) renderSidebar(sidebar);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();

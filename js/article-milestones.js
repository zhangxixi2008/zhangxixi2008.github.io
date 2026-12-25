(function () {
  'use strict';

  const dataURL = new URL('../data/article-milestones.json', document.currentScript.src).href;
  const numberText = number => number.toLocaleString('zh-CN');

  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }

  function render(root, data) {
    const summary = element('div', 'milestones-summary');
    const total = element('div', 'milestones-total');
    total.append(element('strong', 'milestones-total-number', numberText(data.total)), element('span', '', '篇已发布文章'));
    const target = element('div', 'milestones-target');
    const targetLine = element('div', 'milestones-target-line');
    targetLine.append(
      element('strong', '', '下一里程碑 · ' + numberText(data.next) + ' 篇'),
      element('span', 'milestones-muted', '还差 ' + numberText(data.next - data.total) + ' 篇')
    );
    const previous = data.milestones[0]?.number || 0;
    const progress = element('progress', 'milestones-progress');
    progress.max = data.next - previous;
    progress.value = data.total - previous;
    progress.setAttribute('aria-label', '从上一个里程碑到下一个里程碑的进度');
    target.append(targetLine, progress);
    summary.append(total, target);
    root.replaceChildren(summary);

    const heading = element('h2', 'milestones-heading', '已达成的里程碑');
    root.append(heading);
    if (!data.milestones.length) {
      root.append(element('p', 'milestones-status', '还没有文章，第一篇文章就是新的里程碑。'));
      return;
    }

    const list = element('div', 'milestones-list');
    list.setAttribute('role', 'list');
    for (const milestone of data.milestones) {
      const row = element('div', 'milestones-row');
      row.setAttribute('role', 'listitem');
      const rank = element('div', 'milestones-rank', '第 ' + numberText(milestone.number) + ' 篇');
      const article = element('div', 'milestones-article');
      const link = element('a', 'milestones-link', milestone.title);
      link.href = milestone.url;
      const date = element('time', 'milestones-muted', milestone.date);
      date.dateTime = milestone.date;
      article.append(link, date);
      row.append(rank, article);
      list.append(row);
    }
    root.append(list);
  }

  async function load(root) {
    const loading = element('p', 'milestones-status', '正在加载文章里程碑…');
    loading.setAttribute('role', 'status');
    root.replaceChildren(loading);
    try {
      const response = await fetch(dataURL);
      if (!response.ok) throw new Error('HTTP ' + response.status);
      render(root, await response.json());
    } catch (_) {
      const error = element('div', 'milestones-status', '文章里程碑暂时无法加载。');
      error.setAttribute('role', 'status');
      const retry = element('button', 'milestones-retry', '重试');
      retry.type = 'button';
      retry.addEventListener('click', () => load(root));
      error.append(retry);
      root.replaceChildren(error);
    }
  }

  function init() {
    const root = document.getElementById('blog-article-milestones');
    if (root) load(root);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();

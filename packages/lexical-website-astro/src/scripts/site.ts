/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {CODE_ICONS, ICONS, SEARCH_ICONS} from '../lib/icons';
import {find, type Hit, load, mark} from './search';

const all = <E extends HTMLElement>(
  selector: string,
  root: ParentNode = document,
) => Array.from(root.querySelectorAll<E>(selector));
const one = <E extends HTMLElement>(
  selector: string,
  root: ParentNode = document,
) => root.querySelector<E>(selector);
const html = document.documentElement;

/** Storage can be off, and then the page just forgets. */
function remember(
  kind: 'localStorage' | 'sessionStorage',
  key: string,
  value: string,
) {
  try {
    window[kind].setItem(key, value);
  } catch {
    // Nothing to do.
  }
}

function recall(kind: 'localStorage' | 'sessionStorage', key: string) {
  try {
    return window[kind].getItem(key);
  } catch {
    return null;
  }
}

// Light and dark
const showTheme = () => {
  html.dataset.theme =
    recall('localStorage', 'theme') === 'dark' ? 'dark' : 'light';
};
// Another tab changed it.
window.addEventListener('storage', showTheme);
for (const button of all('.color-mode-toggle button')) {
  button.addEventListener('click', () => {
    const theme = html.dataset.theme === 'dark' ? 'light' : 'dark';
    html.dataset.theme = theme;
    remember('localStorage', 'theme', theme);
  });
}

// Sidebar categories: one is open at a time in each list.
const DURATION = 200;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
function setOpen(item: HTMLElement, open: boolean) {
  const list = one(':scope > .menu__list', item);
  if (
    !list ||
    item.classList.contains('menu__list-item--collapsed') === !open
  ) {
    return;
  }
  for (const control of all('[aria-expanded]', item.firstElementChild!)) {
    control.setAttribute('aria-expanded', String(open));
  }
  const resize = (from: number, to: number) =>
    list.animate(
      [
        {height: `${from}px`, overflow: 'hidden'},
        {height: `${to}px`, overflow: 'hidden'},
      ],
      {duration: reducedMotion.matches ? 0 : DURATION, easing: 'ease-in-out'},
    );
  if (open) {
    item.classList.remove('menu__list-item--collapsed');
    resize(0, list.scrollHeight);
  } else {
    resize(list.scrollHeight, 0).finished.then(() =>
      item.classList.add('menu__list-item--collapsed'),
    );
  }
}
document.addEventListener('click', event => {
  const control = (event.target as Element).closest(
    '.menu__link--sublist-caret, .menu__caret',
  );
  const item = control?.closest<HTMLElement>('.menu__list-item');
  if (!item) {
    return;
  }
  event.preventDefault();
  const open = item.classList.contains('menu__list-item--collapsed');
  for (const other of open
    ? all(':scope > .menu__list-item', item.parentElement!)
    : []) {
    if (other !== item) {
      setOpen(other, false);
    }
  }
  setOpen(item, open);
});

// The sidebar as a whole
const sidebar = one('.doc-sidebar');
if (sidebar) {
  const menu = one('.menu', sidebar)!;
  window.addEventListener('pagehide', () =>
    remember('sessionStorage', 'sidebar-scroll', String(menu.scrollTop)),
  );
  const hide = (hidden: boolean) => {
    html.classList.toggle('sidebar-hidden', hidden);
    remember('sessionStorage', 'sidebar-hidden', hidden ? '1' : '');
  };
  one('.collapse-sidebar', sidebar)!.addEventListener('click', () =>
    hide(true),
  );
  const expand = one('.expand-sidebar', sidebar)!;
  expand.addEventListener('click', () => hide(false));
  expand.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      hide(false);
    }
  });
}

// The menu of small screens
const navbar = one('.navbar')!;
const drawer = one('.navbar-sidebar', navbar)!;
const drawerItems = one('.navbar-sidebar__items', drawer)!;
const pageMenu = one('[data-page-menu]', drawer)!;
const toggle = one('.navbar__toggle', navbar)!;
function openDrawer(open: boolean) {
  if (open === navbar.classList.contains('navbar-sidebar--show')) {
    return;
  }
  if (open && sidebar && !pageMenu.hasChildNodes()) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'clean-btn navbar-sidebar__back';
    back.textContent = '← Back to main menu';
    back.addEventListener('click', () => showPageMenu(false));
    pageMenu.append(back, one('.menu > .menu__list', sidebar)!.cloneNode(true));
  }
  showPageMenu(open && sidebar !== null);
  navbar.classList.toggle('navbar-sidebar--show', open);
  drawer.inert = !open;
  toggle.setAttribute('aria-expanded', String(open));
  document.body.style.overflow = open ? 'hidden' : '';
}
function showPageMenu(show: boolean) {
  drawerItems.classList.toggle('navbar-sidebar__items--show-secondary', show);
  // Each moves out of view, but would still take the focus.
  one('.navbar-sidebar__item', drawerItems)!.inert = show;
  pageMenu.inert = !show;
}
toggle.addEventListener('click', () => openDrawer(true));
one('.navbar-sidebar__close', drawer)!.addEventListener('click', () =>
  openDrawer(false),
);
one('.navbar-sidebar__backdrop', navbar)!.addEventListener('click', () =>
  openDrawer(false),
);
drawer.addEventListener('click', event => {
  // A link to a part of this page loads nothing that would close it.
  if ((event.target as Element).closest('a:not([role=button])')) {
    openDrawer(false);
  }
});
drawer.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    openDrawer(false);
    toggle.focus();
  }
});
window
  .matchMedia('(min-width: 997px)')
  .addEventListener('change', () => openDrawer(false));

// Where the reader is
const links = all<HTMLAnchorElement>('.toc-desktop a');
const headings = links.map(link =>
  document.getElementById(decodeURIComponent(link.hash.slice(1))),
);
const backToTop = one('.back-to-top');
let lastScroll = window.scrollY;
function onScroll() {
  if (links.length > 0) {
    // The first heading under the header, if it is in the top half, or else
    // the one before it.
    const next = headings.findIndex(
      heading =>
        heading && heading.getBoundingClientRect().top >= navbar.offsetHeight,
    );
    const current =
      next < 0
        ? headings.length - 1
        : headings[next]!.getBoundingClientRect().bottom <
            window.innerHeight / 2
          ? next
          : next - 1;
    links.forEach((link, index) =>
      link.classList.toggle(
        'table-of-contents__link--active',
        index === current,
      ),
    );
  }
  backToTop?.classList.toggle(
    'show',
    window.scrollY > 300 && window.scrollY < lastScroll,
  );
  lastScroll = window.scrollY;
}
window.addEventListener('scroll', onScroll, {passive: true});
onScroll();
backToTop?.addEventListener('click', () =>
  window.scrollTo({behavior: 'smooth', top: 0}),
);

// Code blocks
function iconButton(label: string, icon: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'clean-btn';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = icon;
  return button;
}
function addCodeButtons(content: HTMLElement) {
  const pre = one('pre', content)!;
  const group = document.createElement('div');
  group.className = 'code-buttons';
  const wrap = iconButton('Toggle word wrap', CODE_ICONS.wrap);
  wrap.classList.add('wrap-button');
  wrap.setAttribute('aria-pressed', 'false');
  wrap.addEventListener('click', () =>
    wrap.setAttribute('aria-pressed', String(pre.classList.toggle('wrap'))),
  );
  new ResizeObserver(() => {
    wrap.hidden =
      pre.scrollWidth <= pre.clientWidth && !pre.classList.contains('wrap');
  }).observe(pre);
  group.append(wrap);
  const copy = iconButton('Copy code to clipboard', CODE_ICONS.copy);
  copy.addEventListener('click', async () => {
    await navigator.clipboard.writeText(pre.textContent.replace(/\n$/, ''));
    copy.innerHTML = CODE_ICONS.done;
    copy.classList.add('copied');
    copy.setAttribute('aria-label', 'Copied');
    setTimeout(() => {
      copy.innerHTML = CODE_ICONS.copy;
      copy.classList.remove('copied');
      copy.setAttribute('aria-label', 'Copy code to clipboard');
    }, 1000);
  });
  group.append(copy);
  content.append(group);
}
const codeSeen = new IntersectionObserver(entries => {
  for (const {isIntersecting, target} of entries) {
    if (isIntersecting) {
      codeSeen.unobserve(target);
      addCodeButtons(target as HTMLElement);
    }
  }
});
all('.code-block-content').forEach(content => codeSeen.observe(content));

// Tabs
for (const container of all('.tabs-container')) {
  const tabs = all(':scope > [role=tablist] > [role=tab]', container);
  const panels = all(':scope > div > [role=tabpanel]', container);
  const select = (index: number) => {
    tabs.forEach((tab, n) => {
      tab.classList.toggle('tabs__item--active', n === index);
      tab.setAttribute('aria-selected', String(n === index));
      tab.tabIndex = n === index ? 0 : -1;
      panels[n].hidden = n !== index;
    });
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(index));
    tab.addEventListener('keydown', event => {
      const step = {ArrowLeft: -1, ArrowRight: 1}[event.key];
      if (step) {
        tabs.at((index + step) % tabs.length)!.focus();
      } else if (event.key === 'Enter') {
        select(index);
      }
    });
  });
}

// Copy page
for (const root of all('.copy-page')) {
  const button = one('button', root)!;
  const menu = one('[role=menu]', root)!;
  const copy = one('[role=menuitem]', menu)!;
  const label = one('b', copy)!;
  const show = (open: boolean) => {
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  button.addEventListener('click', () => show(menu.hidden === true));
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      show(false);
      button.focus();
    }
  });
  document.addEventListener('mousedown', event => {
    if (!root.contains(event.target as Node)) {
      show(false);
    }
  });
  copy.addEventListener('click', async () => {
    let done = 'Copied!';
    try {
      const text = fetch(root.dataset.markdown!).then(response => {
        if (!response.ok) {
          throw new Error(response.statusText);
        }
        return response.text();
      });
      if ('ClipboardItem' in window) {
        // The promise goes in the item: Safari copies only while it still
        // counts as the click, not after a wait for the text.
        const blob = text.then(
          markdown => new Blob([markdown], {type: 'text/plain'}),
        );
        // Chrome never answers when the text fails, so wait for that too.
        await Promise.all([
          text,
          navigator.clipboard.write([new ClipboardItem({'text/plain': blob})]),
        ]);
      } else {
        await navigator.clipboard.writeText(await text);
      }
    } catch {
      done = 'Could not copy';
    }
    label.setAttribute('role', 'status');
    label.textContent = done;
    one('svg', copy)!.outerHTML = done === 'Copied!' ? ICONS.check : ICONS.copy;
    setTimeout(() => {
      label.removeAttribute('role');
      label.textContent = 'Copy as Markdown';
      one('svg', copy)!.outerHTML = ICONS.copy;
    }, 2000);
  });
}

// Search
const input = one<HTMLInputElement>('.navbar__search-input')!;
const results = one('#search-results')!;
const LIMIT = 8;
function hit(
  query: string,
  title: string,
  path: string,
  url: string,
  icons: string,
) {
  const link = document.createElement('a');
  link.className = 'search-hit';
  link.href = url;
  link.role = 'option';
  link.tabIndex = -1;
  link.innerHTML = `${icons}<span><b>${mark(title, query)}</b>${path && `<small>${mark(path, query)}</small>`}</span>${SEARCH_ICONS.action}`;
  return link;
}
const hitsOf = (query: string, {headings: inner, section, title, url}: Hit) => [
  hit(
    query,
    title,
    section.startsWith('Docs') ? '' : section,
    url,
    SEARCH_ICONS.page,
  ),
  ...inner.map((heading, n) =>
    hit(
      query,
      heading.title,
      title,
      heading.url,
      SEARCH_ICONS.tree(n === inner.length - 1) + SEARCH_ICONS.heading,
    ),
  ),
];
const showResults = (show: boolean) => {
  results.hidden = !show;
  input.setAttribute('aria-expanded', String(show));
};
function choose(index: number) {
  all('.search-hit', results).forEach((link, n) => {
    link.setAttribute('aria-selected', String(n === index));
    link.id = `search-hit-${n}`;
  });
  input.setAttribute('aria-activedescendant', `search-hit-${index}`);
}
// What the results are for, and whether Enter was pressed before they came.
let shown = '';
let isEntered = false;
function follow(link: HTMLAnchorElement | undefined) {
  isEntered = false;
  link?.click();
}
async function search() {
  const query = input.value.trim();
  if (!query) {
    showResults(false);
    return;
  }
  const found = await find(query, LIMIT).catch(() => 'failed' as const);
  if (!found || query !== input.value.trim()) {
    return;
  }
  if (found === 'failed' || found.hits.length === 0) {
    results.replaceChildren(
      Object.assign(document.createElement('div'), {
        className: 'search-empty',
        textContent:
          found === 'failed' ? 'The search could not load.' : 'No results',
      }),
    );
  } else {
    const more = document.createElement('a');
    more.className = 'search-all';
    more.href = `/search?q=${encodeURIComponent(query)}`;
    more.textContent = 'See all results';
    results.replaceChildren(
      ...found.hits.flatMap(item => hitsOf(query, item)).slice(0, LIMIT),
      more,
    );
    choose(0);
  }
  shown = query;
  showResults(document.activeElement === input);
  if (isEntered) {
    follow(all<HTMLAnchorElement>('.search-hit', results)[0]);
  }
}
input.addEventListener('focus', () => {
  load().catch(() => {});
  search();
});
input.addEventListener('input', () => {
  isEntered = false;
  search();
});
results.addEventListener('click', event => {
  // A result on this page loads nothing that would close them.
  if ((event.target as Element).closest('a')) {
    showResults(false);
  }
});
input.addEventListener('keydown', event => {
  const options = all<HTMLAnchorElement>('.search-hit', results);
  const index = options.findIndex(
    option => option.getAttribute('aria-selected') === 'true',
  );
  const step = {ArrowDown: 1, ArrowUp: -1}[event.key];
  if (step && options.length > 0) {
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    choose(next);
    options[next].scrollIntoView({block: 'nearest'});
  } else if (
    event.key === 'Enter' &&
    (results.hidden || input.value.trim() !== shown)
  ) {
    isEntered = true;
    search();
  } else if (event.key === 'Enter') {
    follow(options[index]);
  } else if (event.key === 'Escape') {
    isEntered = false;
    showResults(false);
    input.blur();
  }
});
for (const type of ['mousedown', 'focusin']) {
  document.addEventListener(type, event => {
    if (!input.parentElement!.contains(event.target as Node)) {
      showResults(false);
    }
  });
}
window.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
    event.preventDefault();
    input.focus();
    input.select();
  }
});

// A page that Back brings back is as it was: other pages may have changed what
// all of them share, and what was open over it is in the way.
window.addEventListener('pageshow', ({persisted}) => {
  if (persisted) {
    showTheme();
    html.classList.toggle(
      'sidebar-hidden',
      Boolean(recall('sessionStorage', 'sidebar-hidden')),
    );
    openDrawer(false);
    showResults(false);
  }
});

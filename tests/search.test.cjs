const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function eventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, listener) { listeners.set(type, listener); },
    removeEventListener(type) { listeners.delete(type); },
    dispatch(type, event = {}) { listeners.get(type)?.call(this, event); },
  };
}

function setup(script, enginePromise, url = 'https://example.test/search/') {
  const elements = new Map();
  const timers = new Map();
  let location = new URL(url);
  let timerId = 0;
  let resultClicks = 0;

  function element(id) {
    if (!elements.has(id)) {
      const classes = new Set();
      elements.set(id, {
        ...eventTarget(),
        value: '',
        innerHTML: '',
        classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
        focus() {},
        select() {},
        setAttribute() {},
        removeAttribute() {},
        querySelector() {
          return this.innerHTML.includes('navbar-search-result-item') ? { click() { resultClicks++; } } : null;
        },
      });
    }
    return elements.get(id);
  }

  const document = {
    ...eventTarget(),
    getElementById: element,
    querySelector: () => null,
    createElement: () => ({ get innerHTML() { return this.textContent; } }),
  };
  const window = {
    ...eventTarget(),
    location: {
      get href() { return location.href; },
      set href(value) { location = new URL(value, location); },
      get search() { return location.search; },
      toString() { return location.href; },
    },
    history: { replaceState(_state, _title, url) { location = url; } },
    searchConfig: { errorIndexLoad: 'Load failed', loadingText: 'Searching' },
    searchProviderConfig: { searchPageURL: '/search/' },
    BeautifulHugoSearch: { getEngine: () => enginePromise },
  };
  runInNewContext(readFileSync(join(__dirname, '../assets/js', script), 'utf8'), {
    window, document, URL, URLSearchParams,
    DOMParser: class { parseFromString(text) { return { body: { textContent: text } }; } },
    console: { error() {} },
    setTimeout(fn) { timers.set(++timerId, fn); return timerId; },
    clearTimeout(id) { timers.delete(id); },
  });
  document.dispatch('DOMContentLoaded');
  return {
    window, element,
    runTimers() {
      const callbacks = [...timers.values()];
      timers.clear();
      callbacks.forEach(fn => fn());
    },
    resultClicks: () => resultClicks,
  };
}

const settle = () => new Promise(resolve => setImmediate(resolve));
const hit = { title: 'Matching page', url: '/match/' };

for (const outcome of ['success', 'failure']) {
  test('clearing a page query discards late engine ' + outcome, async () => {
    const loading = deferred();
    const { window, element, runTimers } = setup('search.js', loading.promise);
    const input = element('searchInput');
    input.value = 'old query';
    input.dispatch('keypress', { key: 'Enter' });
    input.value = '';
    input.dispatch('input');
    runTimers();

    const queries = [];
    if (outcome === 'success') {
      loading.resolve({ search: async query => { queries.push(query); return { total: 1, results: [hit] }; } });
    } else {
      loading.reject(new Error('Load failed'));
    }
    await settle();

    assert.equal(window.location.search, '');
    assert.equal(element('resultsContainer').innerHTML, '');
    assert.deepEqual(queries, []);
  });
}

test('a new page query clears pagination until its results arrive', async () => {
  const next = deferred();
  const offsets = [];
  const engine = { search(query, { offset }) {
    offsets.push(offset);
    return query === 'many' ? Promise.resolve({ total: 11, results: [hit] }) : next.promise;
  } };
  const { element, runTimers } = setup('search.js', Promise.resolve(engine));
  const input = element('searchInput');
  const pager = element('search-pagination');
  input.value = 'many';
  input.dispatch('keypress', { key: 'Enter' });
  await settle();
  assert.match(pager.innerHTML, /data-page="2"/);

  input.value = 'one';
  input.dispatch('input');
  assert.equal(pager.innerHTML, '');
  runTimers();
  assert.equal(pager.innerHTML, '');

  next.resolve({ total: 1, results: [hit] });
  await settle();
  assert.match(element('resultsContainer').innerHTML, /Matching page/);
  assert.deepEqual(offsets, [0, 0]);
});

test('a page loaded from the URL searches its requested page once', async () => {
  const loading = deferred();
  const calls = [];
  const { element } = setup('search.js', loading.promise, 'https://example.test/search/?q=many&page=2');
  assert.equal(element('searchInput').value, 'many');
  loading.resolve({ async search(query, { offset }) {
    calls.push([query, offset]);
    return { total: 11, results: [hit] };
  } });
  await settle();
  assert.deepEqual(calls, [['many', 10]]);
  assert.match(element('search-pagination').innerHTML, /data-page="1"/);
});

for (const action of ['close', 'edit']) {
  test('navbar search discards a response after ' + action, async () => {
    const pending = deferred();
    const engine = { search: () => pending.promise };
    const { window, element, runTimers, resultClicks } = setup('search-nav.js', Promise.resolve(engine));
    const toggle = element('search-toggle');
    const input = element('navbar-search-input');
    toggle.dispatch('click');
    await settle();
    input.value = 'old';
    input.dispatch('input');
    runTimers();

    if (action === 'close') element('navbar-search-close').dispatch('click');
    else {
      input.value = 'new';
      input.dispatch('input');
    }
    pending.resolve({ total: 1, results: [hit] });
    await settle();
    assert.equal(element('navbar-search-results').innerHTML, '');

    if (action === 'close') {
      toggle.dispatch('click');
      input.value = 'new';
      input.dispatch('input');
    }
    input.dispatch('keydown', { key: 'Enter', preventDefault() {} });
    assert.equal(resultClicks(), 0);
    assert.equal(window.location.href, 'https://example.test/search/?q=new');
  });
}

test('closing the navbar cancels a search waiting for the engine', async () => {
  const loading = deferred();
  const { element, runTimers } = setup('search-nav.js', loading.promise);
  element('search-toggle').dispatch('click');
  const input = element('navbar-search-input');
  input.value = 'old';
  input.dispatch('input');
  runTimers();
  element('navbar-search-close').dispatch('click');

  const queries = [];
  loading.resolve({ async search(query) { queries.push(query); return { total: 1, results: [hit] }; } });
  await settle();
  assert.deepEqual(queries, []);
});

const resultsPerPage = 10;
let searchEngine = null;
let searchSeq = 0;

// Utility: escape HTML to prevent XSS
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Utility: decode HTML entities (e.g. from indexed content) before re-escaping
function decodeHtml(text) {
  if (!text) return '';
  return new DOMParser().parseFromString(text, 'text/html').body.textContent || '';
}

// Utility: update URL without reloading. Use push=true only for explicit
// page changes; typing keeps replaceState so it does not spam history.
function updateUrl(query, page, push) {
  const newUrl = new URL(window.location);
  if (query) {
    newUrl.searchParams.set('q', query);
  } else {
    newUrl.searchParams.delete('q');
  }

  if (page && page > 1) {
    newUrl.searchParams.set('page', page);
  } else {
    newUrl.searchParams.delete('page');
  }
  if (push) {
    window.history.pushState({}, '', newUrl);
  } else {
    window.history.replaceState({}, '', newUrl);
  }
}

async function initSearch() {
  const params = new URLSearchParams(window.location.search);
  const query = params.get('q');
  const input = document.getElementById('searchInput');
  if (query && input) {
    input.value = query;
    window.doSearch(parseInt(params.get('page'), 10) || 1);
    return;
  }

  const seq = searchSeq;
  try {
    searchEngine = await window.BeautifulHugoSearch.getEngine();
  } catch (e) {
    if (seq !== searchSeq) return;
    console.error('Failed to load search engine:', e);
    showLoadError();
  }
}

function showLoadError() {
  const container = document.getElementById('resultsContainer');
  if (container) {
    container.innerHTML = '<div class="no-results">' + (window.searchConfig ? window.searchConfig.errorIndexLoad : '') + '</div>';
  }
}

// Search engines return Promise<{ total, results }> and page through the
// results with limit/offset, so the theme only fetches the page shown.
window.doSearch = async function(page, push) {
  page = page || 1;
  const input = document.getElementById('searchInput');
  if (!input) return;
  const query = input.value.trim();

  const container = document.getElementById('resultsContainer');
  const paginationContainer = document.getElementById('search-pagination');
  const seq = ++searchSeq;
  if (paginationContainer) paginationContainer.innerHTML = '';

  if (!query) {
    updateUrl('', 1, push);
    if (container) container.innerHTML = '';
    return;
  }

  updateUrl(query, page, push);

  if (container) {
    container.innerHTML = '<div class="results-info">' + (window.searchConfig ? window.searchConfig.loadingText : '') + '</div>';
  }

  if (!searchEngine) {
    try {
      searchEngine = await window.BeautifulHugoSearch.getEngine();
    } catch (e) {
      if (seq !== searchSeq) return;
      console.error('Failed to load search engine:', e);
      showLoadError();
      return;
    }
  }

  if (seq !== searchSeq) return;
  try {
    const response = await searchEngine.search(query, {
      limit: resultsPerPage,
      offset: (page - 1) * resultsPerPage
    });
    if (seq !== searchSeq) return;
    renderResults(query, page, (response && response.results) || [], (response && response.total) || 0);
  } catch (e) {
    console.error('Search failed:', e);
    if (seq === searchSeq && container) {
      container.innerHTML = '<div class="no-results">' + (window.searchConfig ? window.searchConfig.errorIndexLoad : '') + '</div>';
    }
  }
};

function renderResults(query, page, results, totalResults) {
  const container = document.getElementById('resultsContainer');
  const paginationContainer = document.getElementById('search-pagination');
  if (!container) return;

  if (totalResults === 0) {
    const noResultsText = window.searchConfig ? window.searchConfig.noResultsText : '';
    container.innerHTML = '<div class="no-results">' + noResultsText + '<strong>' + escapeHtml(query) + '</strong></div>';
    if (paginationContainer) paginationContainer.innerHTML = '';
    return;
  }

  const resultText = totalResults > 1
    ? (window.searchConfig ? window.searchConfig.resultPlural : '')
    : (window.searchConfig ? window.searchConfig.resultSingular : '');
  let html = '<div class="results-info"> ' + totalResults + ' ' + resultText + '<strong>' + escapeHtml(query) + '</strong></div>';

    results.forEach(function(data) {
      html += '<div class="result">';
      html += '<a class="result-title" href="' + escapeHtml(data.url) + '">' +
      escapeHtml(decodeHtml(data.title) || (window.searchConfig ? window.searchConfig.untitledText : '')) + '</a>';
    if (data.excerpt) {
      html += '<div class="result-excerpt">' + escapeHtml(decodeHtml(data.excerpt)) + '</div>';
    }
    html += '</div>';
  });

  container.innerHTML = html;

  if (paginationContainer) {
    paginationContainer.innerHTML = renderPagination(page, totalResults);
  }
}

function renderPagination(currentPage, totalResults) {
  if (totalResults <= resultsPerPage) return '';

  const totalPages = Math.ceil(totalResults / resultsPerPage);
  let html = '<ul class="post-pager">';

  if (currentPage > 1) {
    const prevText = window.searchConfig ? window.searchConfig.prevText : '';
    html += '<li class="pager-prev">';
    html += '<button type="button" data-page="' + (currentPage - 1) + '">&larr; ' + prevText + '</button>';
    html += '</li>';
  }

  if (currentPage < totalPages) {
    const nextText = window.searchConfig ? window.searchConfig.nextText : '';
    html += '<li class="pager-next">';
    html += '<button type="button" data-page="' + (currentPage + 1) + '">' + nextText + ' &rarr;</button>';
    html += '</li>';
  }

  html += '</ul>';
  return html;
}

// Initialize on load
document.addEventListener('DOMContentLoaded', () => {
    initSearch();

    const searchInput = document.getElementById('searchInput');
    const paginationContainer = document.getElementById('search-pagination');
    let debounceTimer;

    if (searchInput) {
      searchInput.addEventListener('input', function() {
        clearTimeout(debounceTimer);
        if (!searchInput.value.trim()) {
          window.doSearch();
          return;
        }
        searchSeq++;
        if (paginationContainer) paginationContainer.innerHTML = '';
        debounceTimer = setTimeout(function() { window.doSearch(); }, 200);
      });
      searchInput.addEventListener('keypress', function(e) {
        if (e.key === 'Enter') {
          clearTimeout(debounceTimer);
          window.doSearch();
        }
      });
    }

    if (paginationContainer) {
      paginationContainer.addEventListener('click', function(e) {
        const button = e.target.closest('[data-page]');
        if (!button) return;
        window.doSearch(Number(button.dataset.page), true);
      });
    }

    window.addEventListener('popstate', function() {
      clearTimeout(debounceTimer);
      const params = new URLSearchParams(window.location.search);
      const query = params.get('q');
      const input = document.getElementById('searchInput');

      if (!query) {
        searchSeq++;
        if (input) input.value = '';
        const container = document.getElementById('resultsContainer');
        if (container) container.innerHTML = '';
        const pager = document.getElementById('search-pagination');
        if (pager) pager.innerHTML = '';
        return;
      }

      if (input) input.value = query;

      window.doSearch(parseInt(params.get('page'), 10) || 1);
    });
});

(function () {
  'use strict';

  // --- fuse provider ---
  // Downloads the JSON index built by layouts/_partials/search_index.json.html
  // and wraps Fuse.js in the engine interface shared with js/search-hugo.js:
  //   getEngine() -> Promise<engine>
  //   engine.search(query, { limit, offset }) -> Promise<{ total, results }>
  //   engine.lucky(query) -> Promise<hit | null>
  // Hits are { title, url, excerpt } objects.

  var cachedEnginePromise = null;

  function fetchSearchIndex(url) {
    return fetch(url)
      .then(function (response) {
        if (!response.ok) {
          throw new Error('Network response was not ok: ' + response.status + ' ' + response.statusText);
        }

        return response.text();
      })
      .then(function (text) {
        try {
          return JSON.parse(text);
        } catch (parseError) {
          console.error('JSON parse error. Content start:', text.substring(0, 100));
          throw parseError;
        }
      });
  }

  function createFuseEngine(searchIndex) {
    var fuse = new Fuse(searchIndex, {
      // Weights are relative: headings outrank the body text.
      keys: [
        { name: 'title', weight: 0.4 },
        { name: 'headings', weight: 0.3 },
        { name: 'excerpt', weight: 0.2 },
        { name: 'content', weight: 0.1 }
      ],
      threshold: 0.3,
      includeScore: true,
      ignoreLocation: true,
      isCaseSensitive: false
    });

    return {
      search: function (query, options) {
        options = options || {};
        var hits = fuse.search(query).map(function (result) {
          return result.item;
        });
        var offset = options.offset || 0;
        var results = options.limit
          ? hits.slice(offset, offset + options.limit)
          : hits.slice(offset);
        return Promise.resolve({ total: hits.length, results: results });
      },
      lucky: function (query) {
        var results = fuse.search(query, { limit: 1 });
        return Promise.resolve(results.length > 0 ? results[0].item : null);
      }
    };
  }

  // --- BeautifulHugoSearch global ---

  function getProviderConfig() {
    return window.searchProviderConfig || {};
  }

  window.BeautifulHugoSearch = {
    getEngine: function () {
      if (!cachedEnginePromise) {
        var config = getProviderConfig();
        cachedEnginePromise = fetchSearchIndex(config.searchIndexURL)
          .then(createFuseEngine);
      }

      return cachedEnginePromise;
    }
  };
})();

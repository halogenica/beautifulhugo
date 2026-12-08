(function () {
  'use strict';

  // --- hugo provider ---
  // Loads the ES module that Hugo 0.172.0+ embeds for the site
  // (site.SearchClient; nav-search.html or search.html passes its URL in
  // searchProviderConfig) and adapts it to the engine interface shared with
  // js/search-fuse.js:
  //   getEngine() -> Promise<engine>
  //   engine.search(query, { limit, offset }) -> Promise<{ total, results }>
  //   engine.lucky(query) -> Promise<hit | null>
  // Hits are { title, url, excerpt } objects. The module is imported lazily,
  // so visitors download it (and the index chunks it fetches) only when they
  // actually search. See https://gohugo.io/methods/site/searchclient/.

  var cachedEnginePromise = null;

  function importClient() {
    var config = window.searchProviderConfig || {};
    if (!config.searchClientURL) {
      return Promise.reject(new Error('searchProviderConfig.searchClientURL is not set'));
    }
    return import(config.searchClientURL);
  }

  function toHit(result) {
    return {
      title: result.title,
      url: result.url,
      excerpt: result.snippet || ''
    };
  }

  window.BeautifulHugoSearch = {
    getEngine: function () {
      if (!cachedEnginePromise) {
        cachedEnginePromise = importClient()
          .then(function (module) {
            var client = module.createSearch();
            return client.init().then(function () {
              return client;
            });
          })
          .then(function (client) {
            return {
              search: function (query, options) {
                options = options || {};
                return client.search(query, {
                  limit: options.limit,
                  offset: options.offset || 0
                }).then(function (response) {
                  var results = (response && response.results) || [];
                  return {
                    total: response ? response.total : 0,
                    results: results.map(toHit)
                  };
                });
              },
              lucky: function (query) {
                return client.search(query, { limit: 1 }).then(function (response) {
                  var results = (response && response.results) || [];
                  return results.length > 0 ? toHit(results[0]) : null;
                });
              }
            };
          });
      }

      return cachedEnginePromise;
    }
  };
})();

/**
 * Injects a lightweight runtime compatibility bridge into `srcDoc` iframe HTML so
 * generated websites work reliably across Safari/iOS WebKit and Chromium previews:
 * - Resolves root-relative `/s/...` and `/uploads/...` URLs in `fetch`, `Request`, and `XHR`
 *   against the parent app origin (fixing WebKit's `about:srcdoc` "The string did not match
 *   the expected pattern." error on search/form/AI requests).
 * - Safely guards `history.pushState` / `replaceState` inside `about:srcdoc`.
 */
export function buildPreviewSrcDoc(rawHtml: string): string {
  const bridgeScript = `<script data-domaincraft-preview-bridge>
(function () {
  if (typeof window === 'undefined' || !window.location || window.location.protocol !== 'about:') {
    return;
  }

  var parentOrigin = '';
  try {
    if (window.location.origin && window.location.origin !== 'null') {
      parentOrigin = window.location.origin;
    } else if (window.parent && window.parent.location && window.parent.location.origin && window.parent.location.origin !== 'null') {
      parentOrigin = window.parent.location.origin;
    }
  } catch (e) {}

  if (!parentOrigin && document.referrer) {
    try {
      parentOrigin = new URL(document.referrer).origin;
    } catch (e) {}
  }

  function normalizeUrl(raw) {
    if (typeof raw !== 'string') return raw;
    var trimmed = raw.trim();
    if (!trimmed) return trimmed;
    if (/^(data:|blob:|mailto:|tel:|javascript:|#)/i.test(trimmed)) {
      return trimmed;
    }

    var resolved = trimmed;
    if (parentOrigin) {
      if (trimmed.indexOf('//') === 0) {
        resolved = (parentOrigin.indexOf('https:') === 0 ? 'https:' : 'http:') + trimmed;
      } else if (trimmed.charAt(0) === '/') {
        resolved = parentOrigin + trimmed;
      } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
        resolved = parentOrigin + '/' + trimmed.replace(/^\\.\\/+/, '');
      }
    }

    try {
      return new URL(resolved).toString();
    } catch (e) {
      try {
        return encodeURI(resolved);
      } catch (e2) {
        return resolved;
      }
    }
  }

  if (typeof window.fetch === 'function') {
    var nativeFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      try {
        if (typeof input === 'string') {
          return nativeFetch(normalizeUrl(input), init);
        }
        if (input instanceof URL) {
          return nativeFetch(normalizeUrl(input.toString()), init);
        }
        if (typeof Request !== 'undefined' && input instanceof Request) {
          var nextUrl = normalizeUrl(input.url);
          if (nextUrl !== input.url) {
            return nativeFetch(new Request(nextUrl, input), init);
          }
        }
      } catch (e) {}
      return nativeFetch(input, init);
    };
  }

  if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype && XMLHttpRequest.prototype.open) {
    var nativeXhrOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      var args = Array.prototype.slice.call(arguments);
      if (typeof url === 'string') {
        args[1] = normalizeUrl(url);
      }
      return nativeXhrOpen.apply(this, args);
    };
  }

  if (window.history) {
    var origPush = window.history.pushState ? window.history.pushState.bind(window.history) : null;
    var origReplace = window.history.replaceState ? window.history.replaceState.bind(window.history) : null;
    if (origPush) {
      window.history.pushState = function () {
        try { return origPush.apply(window.history, arguments); } catch (e) {}
      };
    }
    if (origReplace) {
      window.history.replaceState = function () {
        try { return origReplace.apply(window.history, arguments); } catch (e) {}
      };
    }
  }

  function fixMediaElements() {
    if (!parentOrigin) return;
    var nodes = document.querySelectorAll('img[src^="/"], video[src^="/"], audio[src^="/"], source[src^="/"]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var src = el.getAttribute('src');
      if (src && src.charAt(0) === '/' && src.charAt(1) !== '/') {
        el.setAttribute('src', parentOrigin + src);
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fixMediaElements);
  } else {
    fixMediaElements();
  }
})();
</script>`;

  if (/<head[^>]*>/i.test(rawHtml)) {
    return rawHtml.replace(/<head[^>]*>/i, (match) => `${match}\n${bridgeScript}`);
  }
  if (/<html[^>]*>/i.test(rawHtml)) {
    return rawHtml.replace(/<html[^>]*>/i, (match) => `${match}\n<head>${bridgeScript}</head>`);
  }
  return `${bridgeScript}\n${rawHtml}`;
}

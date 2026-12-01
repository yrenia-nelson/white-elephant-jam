// The colour theme: System (the default, follows the device), Light or Dark, remembered per browser.
// Loaded from <head> so the page is painted in the right theme from the start (a plain file, not
// inline: the CSP allows 'self' scripts only). The app changes it through window.wejTheme
// (src/theme.ts) and hears about changes through a "themechange" event on document.
//
// It sets <html data-theme="light|dark"> (the CSS keys off it) and keeps the color-scheme meta tag
// in step, so the browser's own first paint matches too. While the page is dark it adds
// <meta name="darkreader-lock">, which asks the Dark Reader extension to leave the page alone ("Disabling
// Dark Reader on your site" in darkreader/darkreader CONTRIBUTING.md). Dark Reader also turns itself
// off on its own when the root's computed color-scheme is "dark", but only for sites the user hasn't
// switched it on for by hand. In light, Dark Reader still works for anyone who wants it.
(function () {
    var KEY = 'theme';
    var root = document.documentElement;
    var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    var schemeMeta = document.querySelector('meta[name="color-scheme"]');
    // The phone's browser bar colour: one tag per system setting; a picked theme overrides both.
    var barMetas = document.querySelectorAll('meta[name="theme-color"]');
    var BAR = { light: '#ffffff', dark: '#15171c' };
    var lock = document.createElement('meta');
    lock.name = 'darkreader-lock';

    var read = function () {
        try {
            var v = localStorage.getItem(KEY);
            return v === 'light' || v === 'dark' ? v : 'system';
        } catch (e) {
            return 'system';
        }
    };
    var pref = read();

    var apply = function () {
        var dark = pref === 'dark' || (pref === 'system' && !!media && media.matches);
        root.setAttribute('data-theme', dark ? 'dark' : 'light');
        root.setAttribute('data-theme-pref', pref);
        if (schemeMeta) schemeMeta.setAttribute('content', pref === 'system' ? 'light dark' : pref);
        for (var i = 0; i < barMetas.length; i++) {
            var own = (barMetas[i].getAttribute('media') || '').indexOf('dark') >= 0 ? BAR.dark : BAR.light;
            barMetas[i].setAttribute('content', pref === 'system' ? own : BAR[pref]);
        }
        if (dark) document.head.appendChild(lock);
        else lock.remove();
        document.dispatchEvent(new Event('themechange'));
    };

    window.wejTheme = {
        get: function () { return pref; },
        set: function (next) {
            pref = next === 'light' || next === 'dark' ? next : 'system';
            try {
                if (pref === 'system') localStorage.removeItem(KEY);
                else localStorage.setItem(KEY, pref);
            } catch (e) { /* private mode: this tab only */ }
            apply();
        },
    };

    apply();
    if (media && media.addEventListener) media.addEventListener('change', function () { if (pref === 'system') apply(); });
    // Another tab changed it.
    window.addEventListener('storage', function (e) {
        if (e.key === KEY) { pref = read(); apply(); }
    });
})();

// While the system is in dark mode the site is already dark, so ask the Dark Reader extension to
// leave it alone. Its own detector (it sees the root's color-scheme: dark) only runs when the user
// hasn't switched Dark Reader on for this site by hand; this lock covers that case too. See "Disabling
// Dark Reader on your site" in darkreader/darkreader CONTRIBUTING.md. Only in dark: in light, Dark
// Reader still works for anyone who wants it. A plain file, not inline: the CSP allows 'self' scripts only.
(function () {
    if (!window.matchMedia) return;
    var dark = window.matchMedia('(prefers-color-scheme: dark)');
    var lock = document.createElement('meta');
    lock.name = 'darkreader-lock';
    var sync = function () {
        if (dark.matches) document.head.appendChild(lock);
        else lock.remove();
    };
    sync();
    if (dark.addEventListener) dark.addEventListener('change', sync);
})();

/**
 * The colour theme the player picked: System (the default, follows the device), Light or Dark.
 * public/theme.js owns it (it runs before the first paint); this is the app's typed handle on it.
 */
export type ThemePref = 'system' | 'light' | 'dark';

declare global {
    interface Window {
        wejTheme?: { get(): ThemePref; set(pref: ThemePref): void };
    }
}

export const THEME_PREFS: readonly ThemePref[] = ['system', 'light', 'dark'];

export const getThemePref = (): ThemePref => window.wejTheme?.get() ?? 'system';

export const setThemePref = (pref: ThemePref) => window.wejTheme?.set(pref);

/** Whether the page is dark right now (Dark picked, or System on a device in dark mode). */
export const isDarkTheme = () => document.documentElement.dataset.theme === 'dark';

export const subscribeTheme = (onChange: () => void) => {
    document.addEventListener('themechange', onChange);
    return () => document.removeEventListener('themechange', onChange);
};

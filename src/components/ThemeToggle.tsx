import { useSyncExternalStore } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { motion } from 'framer-motion';
import { THEME_PREFS, getThemePref, setThemePref, subscribeTheme, type ThemePref } from '../theme';

const LOOK: Record<ThemePref, { Icon: typeof Sun; name: string }> = {
    system: { Icon: Monitor, name: 'System' },
    light: { Icon: Sun, name: 'Light' },
    dark: { Icon: Moon, name: 'Dark' },
};

/**
 * The colour theme button: each press moves on to the next of System (follows the device; the
 * default), Light and Dark, remembered per browser. Sits beside the sound button.
 */
export const ThemeToggle = ({ className = "", quiet = false }: { className?: string; quiet?: boolean }) => {
    const pref = useSyncExternalStore(subscribeTheme, getThemePref, () => 'system' as const);
    const next = THEME_PREFS[(THEME_PREFS.indexOf(pref) + 1) % THEME_PREFS.length];
    const { Icon, name } = LOOK[pref];
    return (
        <motion.button
            type="button"
            data-testid="theme-toggle"
            data-theme-pref={pref}
            whileTap={{ scale: 0.85 }}
            onClick={() => setThemePref(next)}
            aria-label={`Theme: ${name}. Switch to ${LOOK[next].name}`}
            title={`Theme: ${name}${pref === 'system' ? ' (follows your device)' : ''}`}
            className={`inline-flex items-center justify-center w-9 h-9 rounded-xl text-gray-600 ${quiet ? "hover:bg-gray-100" : "border border-gray-200 bg-paper hover:bg-gray-50"} ${className}`}
        >
            <Icon className="w-4 h-4" aria-hidden />
        </motion.button>
    );
};

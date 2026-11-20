import { useSyncExternalStore } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { motion } from 'framer-motion';
import { isMuted, setMuted, subscribeMuted } from './sfx';

/** Speaker button that mutes/unmutes all game sounds (remembered per browser). */
export const SoundToggle = ({ className = "", quiet = false }: { className?: string; quiet?: boolean }) => {
    const muted = useSyncExternalStore(subscribeMuted, isMuted, () => false);
    return (
        <motion.button
            type="button"
            data-testid="sound-toggle"
            whileTap={{ scale: 0.85 }}
            onClick={() => setMuted(!muted)}
            aria-pressed={!muted}
            aria-label={muted ? "Unmute sounds" : "Mute sounds"}
            title={muted ? "Sound off" : "Sound on"}
            className={`inline-flex items-center justify-center w-9 h-9 rounded-xl text-gray-600 ${quiet ? "hover:bg-gray-100" : "border border-gray-200 bg-white hover:bg-gray-50"} ${className}`}
        >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-festive-green" />}
        </motion.button>
    );
};

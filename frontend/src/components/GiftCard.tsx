import { Gift as GiftIcon, Sparkles, Snowflake } from 'lucide-react';
import { Gift } from '../types';
import { motion } from 'framer-motion';

interface GiftCardProps {
    gift: Gift;
    onClick: () => void;
    canInteract: boolean;
    actionLabel: string;
}

export const GiftCard: React.FC<GiftCardProps> = ({ gift, onClick, canInteract, actionLabel }) => {
    const isUnwrapped = gift.isUnwrapped;

    return (
        <motion.div
            layout
            layoutId={gift.id}
            whileHover={canInteract ? { scale: 1.05, rotate: 1 } : {}}
            whileTap={canInteract ? { scale: 0.95 } : {}}
            className={`relative w-48 h-64 rounded-2xl shadow-lg border-2 transition-all overflow-hidden flex flex-col items-center justify-center text-center p-4 ${canInteract
                ? "cursor-pointer border-festive-gold bg-white shadow-festive-gold/20"
                : "border-gray-100 bg-gray-50 opacity-90"
                }`}
            onClick={() => canInteract && onClick()}
        >
            {isUnwrapped ? (
                <div className="flex flex-col items-center gap-3">
                    <div className="w-16 h-16 bg-festive-red/10 rounded-full flex items-center justify-center text-festive-red">
                        <Sparkles className="w-8 h-8" />
                    </div>
                    <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Opened Gift</p>
                        <h4 className="font-display font-bold text-base text-gray-800 leading-tight px-2">
                            {gift.description}
                        </h4>
                    </div>
                    <div className={`mt-2 px-3 py-1 rounded-full text-[10px] font-bold ${gift.stealsLeft > 0 ? "bg-festive-gold/10 text-festive-gold" : "bg-red-100 text-red-500"}`}>
                        {gift.stealsLeft > 0 ? `${gift.stealsLeft} steals left` : "Frozen! ❄️"}
                    </div>
                </div>
            ) : (
                <div className="flex flex-col items-center gap-4">
                    <motion.div
                        animate={{ rotate: [0, -5, 5, 0] }}
                        transition={{ repeat: Infinity, duration: 3 }}
                        className="text-festive-red"
                    >
                        <GiftIcon className="w-20 h-20 drop-shadow-md" />
                    </motion.div>
                    <div className="space-y-1">
                        <p className="font-display font-black text-2xl text-festive-red/20 tracking-taller">? ? ?</p>
                        <p className="text-[10px] uppercase font-bold text-gray-300 tracking-widest">Wrapped</p>
                    </div>
                </div>
            )}

            {canInteract && (
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="absolute inset-x-0 bottom-0 bg-festive-gold text-white font-bold text-xs py-2 uppercase tracking-widest"
                >
                    {actionLabel}
                </motion.div>
            )}

            {!isUnwrapped && (
                <div className="absolute top-2 right-2 text-festive-gold/20">
                    <Snowflake className="w-5 h-5" />
                </div>
            )}
        </motion.div>
    );
};

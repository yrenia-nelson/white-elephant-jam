import { Gift as GiftIcon, Sparkles } from 'lucide-react';
import { Gift } from '../../shared/protocol';
import { motion } from 'framer-motion';

interface GiftCardProps {
    gift: Gift;
    onClick: () => void;
    canInteract: boolean;
    actionLabel: string;
    disabledLabel?: string;
    disabledAriaLabel?: string;
}

export const GiftCard: React.FC<GiftCardProps> = ({ gift, onClick, canInteract, actionLabel, disabledLabel, disabledAriaLabel }) => {
    const isUnwrapped = gift.isUnwrapped;
    const inactiveLabel = (disabledLabel || "").trim() || "Not available";
    const aria = canInteract ? actionLabel : ((disabledAriaLabel || "").trim() || inactiveLabel);

    return (
        <motion.button
            type="button"
            layout
            layoutId={gift.id}
            whileHover={canInteract ? { scale: 1.05, rotate: 1 } : {}}
            whileTap={canInteract ? { scale: 0.95 } : {}}
            disabled={!canInteract}
            aria-label={aria}
            className={`relative w-full max-w-[11rem] sm:max-w-none h-56 sm:w-48 sm:h-64 rounded-2xl shadow-lg border-2 transition-all overflow-hidden flex flex-col items-center justify-center text-center p-4 ${canInteract
                ? "cursor-pointer border-festive-gold bg-white shadow-festive-gold/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-festive-gold focus-visible:ring-offset-2"
                : "cursor-not-allowed border-gray-100 bg-gray-50 opacity-90"
                }`}
            onClick={onClick}
        >
            {isUnwrapped ? (
                <div className="flex flex-col items-center gap-3">
                    <div className="w-16 h-16 bg-festive-red/10 rounded-full flex items-center justify-center text-festive-red">
                        <Sparkles className="w-8 h-8" />
                    </div>
                    <div>
                        <p className="text-[10px] font-bold text-gray-600 uppercase tracking-widest mb-1">Opened Gift</p>
                        <h4 className="font-display font-bold text-base text-gray-800 leading-tight px-2 break-words overflow-hidden [display:-webkit-box] [-webkit-line-clamp:4] [-webkit-box-orient:vertical]">
                            {gift.description}
                        </h4>
                    </div>
                    <div className={`mt-2 px-3 py-1 rounded-full text-[10px] font-bold ${gift.stealsLeft > 0 ? "bg-festive-gold/10 text-festive-gold" : "bg-red-100 text-red-500"}`}>
                        {gift.stealsLeft > 0 ? `${gift.stealsLeft} steals left` : "Locked"}
                    </div>
                </div>
            ) : (
                <div className="flex flex-col items-center gap-4">
                    <div className="text-festive-red">
                        <GiftIcon className="w-20 h-20 drop-shadow-md" />
                    </div>
                    <div className="space-y-1">
                        <p className="font-display font-black text-2xl text-festive-red/50 tracking-taller">? ? ?</p>
                        <p className="text-[10px] uppercase font-bold text-gray-500 tracking-widest">Wrapped</p>
                    </div>
                </div>
            )}

            {(canInteract || disabledLabel) && (
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`absolute inset-x-0 bottom-0 font-bold text-xs py-2 ${canInteract
                        ? "bg-festive-gold text-white"
                        : "bg-gray-200 text-gray-700"
                        }`}
                >
                    {canInteract ? actionLabel : inactiveLabel}
                </motion.div>
            )}
        </motion.button>
    );
};

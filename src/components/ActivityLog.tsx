import { AnimatePresence, motion } from "framer-motion";
import { GameEvent } from "../../shared/protocol";

interface ActivityLogProps {
    events: GameEvent[];
    title?: string;
    maxItems?: number;
    compact?: boolean;
    variant?: "card" | "bare";
    hideTitle?: boolean;
}

export const ActivityLog: React.FC<ActivityLogProps> = ({
    events,
    title = "Activity Log",
    maxItems = 40,
    compact = false,
    variant = "card",
    hideTitle = false,
}) => {
    const recentEvents = events.slice(-maxItems).reverse();

    const content = (
        <>
            {!hideTitle && (
                <h4 className="font-black text-lg mb-4 border-b pb-3 text-festive-red">{title}</h4>
            )}
            {recentEvents.length === 0 ? (
                <p className="text-sm text-gray-400">No activity yet.</p>
	            ) : (
	                <div className={`space-y-2 overflow-y-auto pr-1 ${compact ? "max-h-56" : "max-h-80"}`}>
                    <AnimatePresence initial={false}>
                        {recentEvents.map((event) => (
                            <motion.div
                                key={event.id}
                                layout
                                initial={{ opacity: 0, x: -24, height: 0 }}
                                animate={{ opacity: 1, x: 0, height: "auto" }}
                                exit={{ opacity: 0, height: 0 }}
                                transition={{ type: "spring", stiffness: 300, damping: 26 }}
                                className="rounded-xl border border-gray-100 bg-white p-3 overflow-hidden"
                            >
                                <p className="text-xs text-gray-500 mb-1">
                                    {new Date(event.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                                </p>
                                <p className="text-sm font-medium text-gray-700">{event.message}</p>
                            </motion.div>
                        ))}
                    </AnimatePresence>
                </div>
	            )}
	        </>
	    );

    if (variant === "bare") {
        return <div>{content}</div>;
    }

    return <div className="card-festive">{content}</div>;
};

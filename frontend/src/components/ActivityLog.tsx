import { GameEvent } from "../types";

interface ActivityLogProps {
    events: GameEvent[];
    title?: string;
    maxItems?: number;
    compact?: boolean;
}

export const ActivityLog: React.FC<ActivityLogProps> = ({
    events,
    title = "Activity Log",
    maxItems = 40,
    compact = false
}) => {
    const recentEvents = events.slice(-maxItems).reverse();

    return (
        <div className="card-festive">
            <h4 className="font-black text-lg mb-4 border-b pb-3 text-festive-red">{title}</h4>
            {recentEvents.length === 0 ? (
                <p className="text-sm text-gray-400">No activity yet.</p>
            ) : (
                <div className={`space-y-2 overflow-y-auto pr-1 ${compact ? "max-h-56" : "max-h-80"}`}>
                    {recentEvents.map((event) => (
                        <div key={event.id} className="rounded-xl border border-gray-100 bg-white p-3">
                            <p className="text-xs text-gray-500 mb-1">
                                {new Date(event.timestamp).toLocaleTimeString()}
                            </p>
                            <p className="text-sm font-medium text-gray-700">{event.message}</p>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

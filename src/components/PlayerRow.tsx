import type { Player } from '../../shared/protocol';

type Props = {
    player: Player | undefined;
    position: number;
    isActive: boolean;
    isMe: boolean;
    isOnline: boolean;
    canManage: boolean;
    /** May get other players' personal links (the host, or a co-host the host picked). */
    canLink: boolean;
    actionsDisabled: boolean;
    /** Desktop rows grow a little when it's their turn. */
    growWhenActive?: boolean;
    /** Opens a player's personal link (their own, or anyone's for hosts). */
    onSeatLink: (playerId: string) => void;
    onSetAutoPlay: (playerId: string, enabled: boolean) => void;
};

const smallButton = (disabled: boolean, tone: "red" | "sky") =>
    `text-[10px] px-2 py-1 rounded-lg border font-bold whitespace-nowrap ${disabled
        ? "border-gray-200 text-gray-400 bg-gray-100 cursor-not-allowed"
        : tone === "red"
            ? "border-festive-red/30 text-festive-red hover:bg-festive-red/10"
            : "border-sky-300 text-sky-800 hover:bg-sky-50"
    }`;

/** One row of the in-game "Player Rotation" list. */
export const PlayerRow = ({ player, position, isActive, isMe, isOnline, canManage, canLink, actionsDisabled, growWhenActive, onSeatLink, onSetAutoPlay }: Props) => {
    if (!player) return null;
    const isHuman = !player.isBot;
    return (
        <div
            data-testid="player-row"
            data-player-name={player.name}
            className={`flex items-center gap-3 p-3 rounded-xl border transition-all ${isActive
                ? `bg-festive-gold/5 border-festive-gold shadow-sm ${growWhenActive ? "scale-105" : ""}`
                : "border-transparent text-gray-400"
                }`}
        >
            <div className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center font-bold text-xs ring-2 ring-offset-2 ${isActive ? "bg-festive-gold text-white ring-festive-gold animate-pulse" : "bg-gray-100 text-gray-400 ring-transparent"
                }`}>
                {position}
            </div>
            <div className="flex-1 min-w-0">
                <span className={`font-bold block min-w-0 truncate ${isActive ? "text-gray-800" : ""}`}>
                    {player.name} {isMe && <span className="text-[10px] text-festive-red ml-1">(YOU)</span>}
                </span>
                <div className="flex flex-wrap items-center gap-x-2">
                    {player.isBot ? (
                        <p className="text-[10px] font-bold uppercase text-amber-900">Bot</p>
                    ) : (
                        <p className={`text-[10px] font-bold uppercase ${isOnline ? "text-festive-green" : "text-gray-400"}`}>
                            {isOnline ? "Online" : player.invited ? "Not joined yet" : "Offline"}
                        </p>
                    )}
                    {player.autoPlay && (
                        <p className="text-[10px] font-bold uppercase text-sky-700">Away</p>
                    )}
                </div>
            </div>
            <div className="flex flex-col items-end gap-1">
                {isHuman && isMe && (
                    <button
                        type="button"
                        onClick={() => onSetAutoPlay(player.id, !player.autoPlay)}
                        disabled={actionsDisabled}
                        title={player.autoPlay ? undefined : "Have to leave? The other players will vote on your moves until you're back."}
                        className={smallButton(actionsDisabled, "sky")}
                    >
                        {player.autoPlay ? "I'm back" : "Step away"}
                    </button>
                )}
                {isHuman && !isMe && canManage && (
                    <button
                        type="button"
                        data-testid="toggle-autoplay"
                        onClick={() => onSetAutoPlay(player.id, !player.autoPlay)}
                        disabled={actionsDisabled}
                        className={smallButton(actionsDisabled, "sky")}
                    >
                        {player.autoPlay ? "Mark back" : "Mark away"}
                    </button>
                )}
                {isHuman && (isMe || (canLink && !player.isAdmin)) && (
                    <button
                        type="button"
                        data-testid="seat-link"
                        onClick={() => onSeatLink(player.id)}
                        disabled={actionsDisabled}
                        title={isMe ? "Open the game as you on another device" : `A link that signs in as ${player.name} on any device`}
                        className={smallButton(actionsDisabled, "red")}
                    >
                        {isMe ? "My link" : "Link"}
                    </button>
                )}
            </div>
        </div>
    );
};

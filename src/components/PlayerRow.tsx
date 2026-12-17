import { PlayerMenu } from './PlayerMenu';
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
    /** Tighter row with the buttons side by side (the desktop rail). */
    dense?: boolean;
    /** Opens a player's personal link (their own, or anyone's for hosts). */
    onSeatLink: (playerId: string) => void;
    onSetAutoPlay: (playerId: string, enabled: boolean) => void;
    /** Changes a player's name (their own, or anyone's but the host's for hosts who may get links). */
    onRename: (player: Player, isMe: boolean) => void;
    /** Opens the picker for your own figure's look. */
    onChangeLook?: () => void;
};

/** One row of the in-game "Player Rotation" list. */
export const PlayerRow = ({ player, position, isActive, isMe, isOnline, canManage, canLink, actionsDisabled, dense = false, onSeatLink, onSetAutoPlay, onRename, onChangeLook }: Props) => {
    if (!player) return null;
    const isHuman = !player.isBot;
    return (
        <div
            data-testid="player-row"
            data-player-name={player.name}
            className={`flex items-center rounded-xl transition-all ${dense ? "gap-2 px-2 py-1.5" : "gap-3 p-3"} ${isActive
                ? "bg-festive-gold/10"
                : "text-gray-500"
                }`}
        >
            <div className={`${dense ? "w-7 h-7 ring-offset-1" : "w-8 h-8 ring-offset-2"} shrink-0 rounded-full flex items-center justify-center font-bold text-sm ring-2 ${isActive ? "bg-festive-gold text-gray-900 ring-festive-gold animate-pulse" : "bg-gray-100 text-gray-500 ring-transparent"
                }`}>
                {position}
            </div>
            <div className="flex-1 min-w-0">
                <span className={`font-bold block min-w-0 truncate ${isActive ? "text-gray-800" : ""}`}>
                    {player.name} {isMe && <span className="text-xs text-festive-red ml-1">(You)</span>}
                    {isActive && <span className="sr-only">, current turn</span>}
                </span>
                {/* Only what needs attention gets words: being online is the norm. */}
                {(player.isBot || player.autoPlay || !isOnline) && (
                    <p className="text-xs font-bold uppercase">
                        {player.isBot ? <span className="text-amber-900">Bot</span>
                            : player.autoPlay ? <span className="text-sky-700">Away</span>
                            : <span className="text-gray-500">{player.invited ? "Not joined yet" : "Offline"}</span>}
                    </p>
                )}
            </div>
            <PlayerMenu
                name={player.name}
                disabled={actionsDisabled}
                items={!isHuman ? [] : [
                    ...(isMe ? [{ label: player.autoPlay ? "I'm back" : "Step away", onSelect: () => onSetAutoPlay(player.id, !player.autoPlay) }] : []),
                    ...(!isMe && canManage ? [{ label: player.autoPlay ? "Mark back" : "Mark away", testId: "toggle-autoplay", onSelect: () => onSetAutoPlay(player.id, !player.autoPlay) }] : []),
                    ...(isMe || (canLink && !player.isAdmin) ? [{ label: isMe ? "My personal link" : "Personal link", testId: "seat-link", onSelect: () => onSeatLink(player.id) }] : []),
                    ...(isMe || (canLink && !player.isAdmin) ? [{ label: isMe ? "Change my name" : "Change name", testId: "rename", onSelect: () => onRename(player, isMe) }] : []),
                    ...(isMe && onChangeLook && !player.hostOnly ? [{ label: "Change my look", testId: "change-look", onSelect: onChangeLook }] : []),
                ]}
            />
        </div>
    );
};

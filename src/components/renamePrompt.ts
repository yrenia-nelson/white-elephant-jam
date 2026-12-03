import { MAX_PLAYER_NAME_LEN, sanitizePlayerName } from '../../shared/text';
import type { GameAction } from '../context/GameContext';

/** Asks for a new name and sends it (the server checks it's free). Their own, or a host fixing someone's. */
export function askToRename(sendAction: (action: GameAction) => void, player: { id: string; name: string }, isMe: boolean) {
    const typed = window.prompt(isMe ? "Your new name:" : `New name for ${player.name}:`, player.name);
    if (typed === null) return;
    const name = sanitizePlayerName(typed.slice(0, MAX_PLAYER_NAME_LEN * 2));
    if (!name || name === player.name) return;
    sendAction({ type: "RENAME", targetPlayerId: player.id, name });
}

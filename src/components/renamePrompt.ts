import { MAX_PLAYER_NAME_LEN, sanitizePlayerName } from '../../shared/text';
import type { GameAction } from '../context/GameContext';
import { askText } from './confirm';

/** Asks for a new name and sends it (the server checks it's free). Their own, or a host fixing someone's. */
export async function askToRename(sendAction: (action: GameAction) => void, player: { id: string; name: string }, isMe: boolean) {
    const typed = await askText({
        title: isMe ? "Change your name" : `Change ${player.name}'s name`,
        label: isMe ? "Your new name" : `New name for ${player.name}`,
        initial: player.name,
        maxLength: MAX_PLAYER_NAME_LEN,
        confirmLabel: "Change name",
    });
    if (typed === null) return;
    const name = sanitizePlayerName(typed.slice(0, MAX_PLAYER_NAME_LEN * 2));
    if (!name || name === player.name) return;
    sendAction({ type: "RENAME", targetPlayerId: player.id, name });
}

import { checkBackupFile, type BackupSummary } from '../../shared/backup';

const STATUS_WORDS: Record<string, string> = { LOBBY: "in the lobby", PLAYING: "being played", FINAL_STEAL: "on its final turn", ENDED: "over" };

/** "Ann's game, 6 players, 6 gifts, over, saved Dec 18" */
export function describeBackup(s: BackupSummary): string {
    const when = s.exportedAt ? new Date(s.exportedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "an unknown time";
    return `${s.hostName ? `${s.hostName}'s game` : "A game"}: ${s.players} player${s.players === 1 ? "" : "s"}, ${s.gifts} gift${s.gifts === 1 ? "" : "s"}, ${STATUS_WORDS[s.status] ?? "unknown"}. Saved ${when}.`;
}

/** Reads a chosen file and checks it's a backup we can restore. */
export async function readBackupFile(file: File): Promise<ReturnType<typeof checkBackupFile>> {
    let text: string;
    try {
        text = await file.text();
    } catch {
        return { ok: false, error: "That file could not be read. Try again." };
    }
    return checkBackupFile(text);
}

/** What a backup holds, said wherever a host can make one. */
export const BACKUP_PRIVACY_NOTE = "The file holds the whole game: every player, every gift (including what's inside the wrapped ones), who brought each gift, the settings and the activity log. Keep it private: it gives away the wrapped gifts. It holds no delivery addresses (players enter them again after a restore) and no personal links, so nobody can sign in with it.";

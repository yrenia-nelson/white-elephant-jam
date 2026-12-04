import { useRef, useState } from 'react';
import { askConfirm } from './confirm';
import { ArchiveRestore, Download } from 'lucide-react';
import type { GameState } from '../../shared/protocol';
import { useGame } from '../context/GameContext';
import { BACKUP_PRIVACY_NOTE, describeBackup, readBackupFile } from './backupFile';

/**
 * Host tools for backups: download one, or restore one over this game (after a clear warning) or
 * into a new game. Only the host and co-hosts they chose see it, and not in a practice game.
 */
export const BackupTools = ({ gameState, disabled, compact = false }: { gameState: GameState; disabled: boolean; compact?: boolean }) => {
    const { requestBackup, backupSavedAt, restoreBackup, restoreIntoNewGame, leaveGame, playerId } = useGame();
    const fileRef = useRef<HTMLInputElement>(null);
    const [target, setTarget] = useState<"this" | "new">("this");
    const [error, setError] = useState<string | null>(null);
    const [askedAt, setAskedAt] = useState<number | null>(null);
    const me = gameState.players.find(p => p.id === playerId);
    if (!me || gameState.demoMode || !(me.isAdmin || (me.isCoAdmin && !me.isStandIn))) return null;
    const saved = askedAt !== null && backupSavedAt !== null && backupSavedAt >= askedAt;

    const pick = (where: "this" | "new") => {
        setError(null);
        setTarget(where);
        fileRef.current?.click();
    };
    const onFile = async (file: File | undefined) => {
        if (fileRef.current) fileRef.current.value = "";
        if (!file) return;
        const checked = await readBackupFile(file);
        if (!checked.ok) {
            setError(checked.error);
            return;
        }
        const about = describeBackup(checked.summary);
        if (target === "this") {
            const ok = await askConfirm({ title: "Replace this whole game with the backup?", danger: true, confirmLabel: "Replace this game", message: `${about}\n\nEverything in this game now is lost: players, gifts and moves. Everyone else is signed out and every personal link stops working. Players join again with their name, or with a new personal link from you. Co-hosts have to be chosen again, and players enter their delivery addresses again (backups never hold them).` });
            if (ok) restoreBackup(checked.backup);
        } else {
            const ok = await askConfirm({ title: "Start a new game from the backup?", message: `${about}\n\nYou are its host. This game stays as it is; you can come back to it with its invite link.`, confirmLabel: "Start it" });
            if (!ok) return;
            leaveGame();
            void restoreIntoNewGame(me.name, checked.backup);
        }
    };

    const button = `inline-flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-lg border ${disabled
        ? "border-gray-200 text-gray-400 bg-gray-100 cursor-not-allowed"
        : "border-gray-200 text-gray-700 bg-paper hover:bg-gray-50"}`;
    return (
        <div data-testid="backup-tools" className={`w-full text-left ${compact ? "" : "rounded-xl border border-gray-200 bg-paper px-3 py-2"}`}>
            <p className="text-xs font-bold text-gray-600 mb-1">Backup</p>
            <div className="flex flex-wrap gap-2">
                <button type="button" data-testid="backup-download" className={button} disabled={disabled}
                    onClick={() => { setError(null); setAskedAt(Date.now()); requestBackup(); }}>
                    <Download className="w-3.5 h-3.5" aria-hidden />
                    {saved ? "Downloaded" : "Download backup"}
                </button>
                {me.isAdmin && (
                    <button type="button" data-testid="backup-restore-here" className={button} disabled={disabled} onClick={() => pick("this")}>
                        <ArchiveRestore className="w-3.5 h-3.5" aria-hidden />
                        Restore into this game
                    </button>
                )}
                <button type="button" data-testid="backup-restore-new" className={button} disabled={disabled} onClick={() => pick("new")}>
                    <ArchiveRestore className="w-3.5 h-3.5" aria-hidden />
                    Restore into a new game
                </button>
            </div>
            <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" data-testid="backup-file"
                onChange={e => void onFile(e.target.files?.[0])} />
            <p data-testid="backup-privacy" className="mt-1.5 text-[11px] leading-snug text-gray-500">{BACKUP_PRIVACY_NOTE}</p>
            {error && <p role="alert" data-testid="backup-error" className="mt-1 text-xs font-semibold text-red-700">{error}</p>}
        </div>
    );
};

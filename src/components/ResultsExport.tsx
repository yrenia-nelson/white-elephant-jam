import { useState } from 'react';
import { Download } from 'lucide-react';
import type { GameState } from '../../shared/protocol';
import { resultsCsv, resultsFileName } from './resultsCsv';

/** "Download results" on the end screen, for every player (and a host who only hosted). */
export const ResultsExport = ({ gameState, playerId }: { gameState: GameState; playerId: string | null }) => {
    const [saved, setSaved] = useState(false);
    const brought = (gameState.delivery?.send ?? []).some(s => s.to);
    const download = () => {
        const blob = new Blob([resultsCsv(gameState, playerId)], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = resultsFileName(new URLSearchParams(window.location.search).get('game'));
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
        setSaved(true);
    };
    return (
        <div data-testid="results-export" className="mt-10 mx-auto max-w-xl flex flex-col items-center gap-2">
            <button type="button" data-testid="results-download" onClick={download} className="btn-secondary">
                <Download className="w-5 h-5" aria-hidden />
                {saved ? 'Downloaded' : 'Download results'}
            </button>
            <p data-testid="results-export-note" className="text-xs text-gray-600 leading-snug">
                A spreadsheet (CSV) of who took home what, who brought it, how often it was stolen, and its shop link.
                {brought ? " It also has the address for the gift you're sending, so keep it to yourself." : ''}
            </p>
        </div>
    );
};

import type { GameState } from '../../shared/protocol';
import { endAwards } from './awards';

export const EndAwards = ({ gameState, playerId }: { gameState: GameState; playerId: string | null }) => {
    const { awards, summary } = endAwards(gameState, playerId);
    return (
        <section data-testid="end-awards" className="mb-8 mx-auto max-w-xl">
            {awards.length > 0 && (
                <ul className={`grid grid-cols-1 ${awards.length === 4 ? "sm:grid-cols-2" : "sm:grid-cols-3"} gap-3 mb-3`}>
                    {awards.map(a => (
                        <li key={a.key} data-testid={`award-${a.key}`} className="rounded-2xl border border-gray-200 bg-paper px-3 py-3 text-center">
                            <div className="text-2xl" aria-hidden>{a.emoji}</div>
                            <p className="text-xs font-bold uppercase tracking-widest text-festive-red-dark mt-1">{a.title}</p>
                            <p className="font-display font-black text-gray-900 leading-tight mt-0.5 [overflow-wrap:anywhere]">{a.who}</p>
                            <p className="text-sm text-gray-600 mt-0.5">{a.detail}</p>
                        </li>
                    ))}
                </ul>
            )}
            <p data-testid="end-summary" className="text-sm text-gray-600 font-semibold">{summary}</p>
        </section>
    );
};

import { useEffect, useId, useRef } from 'react';
import { DEFAULT_ROOM, ROOM_STYLES, type GameState, type RoomStyle } from '../../shared/protocol';
import type { GameAction } from '../context/GameContext';
import { isDarkTheme, subscribeTheme } from '../theme';
import { drawRug } from './rug';

const names: Record<RoomStyle, string> = {
    classic: 'Classic', winter: 'Winter', hearthside: 'Hearthside', midnight: 'Midnight',
};

/** A swatch of the real rug, without loading the 3D renderer in the lobby. */
function RoomSample({ style }: { style: RoomStyle }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const ctx = ref.current?.getContext('2d');
        if (!ctx) return;
        const paint = () => {
            const dark = isDarkTheme();
            ctx.setTransform(30, 0, 0, 30, 0, 0);
            if (style === 'classic') {
                ctx.fillStyle = dark ? '#26331f' : '#b4cda6';
                ctx.fillRect(0, 0, 8, 4);
                ctx.fillStyle = dark ? '#334530' : '#cfe0c3';
                ctx.fillRect(0.3, 0.3, 7.4, 3.4);
            } else {
                drawRug(ctx, style, 8, 4, dark);
            }
        };
        paint();
        return subscribeTheme(paint);
    }, [style]);
    return <canvas ref={ref} aria-hidden width={240} height={120} className="w-full rounded-md" />;
}

export function RoomPicker({ gameState, disabled, sendAction }: {
    gameState: GameState; disabled: boolean; sendAction: (action: GameAction) => void;
}) {
    const name = useId();
    return (
        <fieldset disabled={disabled} className="w-full min-w-0 text-sm font-bold text-gray-700">
            <legend className="mx-auto mb-1">Table background for everyone</legend>
            <div className="mx-auto grid max-w-60 grid-cols-2 gap-2">
                {ROOM_STYLES.map(style => (
                    <label key={style} className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-gray-200 p-1 has-checked:border-festive-green has-checked:bg-green-50 has-checked:text-green-800 has-disabled:opacity-60">
                        <RoomSample style={style} />
                        <span className="inline-flex items-center gap-1 max-[350px]:text-[13px]">
                            <input type="radio" name={name} value={style} className="accent-festive-green"
                                checked={(gameState.roomStyle ?? DEFAULT_ROOM) === style}
                                onChange={() => sendAction({ type: 'SET_ROOM_STYLE', style })} />
                            {names[style]}
                        </span>
                    </label>
                ))}
            </div>
        </fieldset>
    );
}

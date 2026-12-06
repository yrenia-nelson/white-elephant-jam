import { shopHref } from '../../shared/product';
import { useState } from 'react';
import { CheckCircle2, ExternalLink, Truck } from 'lucide-react';
import type { Gift, GameState } from '../../shared/protocol';
import type { GameAction } from '../context/GameContext';
import { displayGiftText, MAX_DELIVERY_LEN, sanitizeDelivery } from '../../shared/text';
import { giftEmoji } from './giftLook';
import { ProductPhoto } from './ProductLink';

/** A gift's picture: the shop's photo when there is one, else its icon. */
export const GiftThumb = ({ gift, className = 'w-12 h-12' }: { gift: Gift; className?: string }) => {
    const emoji = <span className={`${className} shrink-0 rounded-full bg-festive-green/10 flex items-center justify-center text-2xl`} aria-hidden>{giftEmoji(gift)}</span>;
    if (!gift.photo) return emoji;
    return <ProductPhoto photo={gift.photo} alt="" className={`${className} shrink-0 rounded-xl object-contain bg-white border border-gray-200`} fallback={emoji} />;
};

export const ShopLink = ({ gift, label = 'See it in the shop' }: { gift: Gift; label?: string }) => gift.link ? (
    <a href={shopHref(gift.link)} target="_blank" rel="noopener noreferrer" data-testid="shop-link" className="inline-flex items-center gap-1 text-sm font-bold text-sky-700 underline underline-offset-2 hover:text-sky-900">
        {label} <ExternalLink className="w-3 h-3" aria-hidden />
    </a>
) : null;

/** Where a player's winnings should go. Private: only the person sending them their gift sees it. */
export const DeliveryEditor = ({ saved, label, hint, sendAction, disabled }: {
    saved: string; label: string; hint: string; sendAction: (a: GameAction) => void; disabled: boolean;
}) => {
    const [text, setText] = useState(saved);
    const [synced, setSynced] = useState(saved);
    if (synced !== saved) {
        setSynced(saved);
        setText(saved);
    }
    const clean = sanitizeDelivery(text);
    const changed = clean !== saved;
    return (
        <div className="space-y-1.5 text-left">
            <label htmlFor="delivery-input" className="block text-sm font-bold text-gray-800">{label}</label>
            <textarea
                id="delivery-input"
                data-testid="delivery-input"
                rows={3}
                maxLength={MAX_DELIVERY_LEN + 20}
                className="input-field text-sm leading-snug resize-y"
                placeholder={"Jamie Lee\n12 Oak St, Apt 4\nSpringfield, IL 62701"}
                value={text}
                disabled={disabled}
                data-unsaved={changed ? 'true' : undefined}
                onChange={e => setText(e.target.value)}
            />
            <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-gray-600">
                    {hint}
                    {changed && !disabled && <>
                        {" "}
                        <button type="button" data-testid="delivery-undo" onClick={() => setText(saved)} className="py-2 -my-2 font-bold text-gray-700 underline underline-offset-2 hover:text-festive-red">
                            Undo changes
                        </button>
                    </>}
                </p>
                <button
                    type="button"
                    data-testid="delivery-save"
                    disabled={disabled || !changed}
                    onClick={() => sendAction({ type: 'SET_DELIVERY', text: clean })}
                    className="btn-secondary !py-1.5 !px-3 text-base shrink-0 disabled:opacity-50"
                >
                    {changed ? 'Save' : saved ? 'Saved' : 'Save'}
                </button>
            </div>
        </div>
    );
};

/**
 * After the game, the part that matters in real life: what you're taking home and who sends it,
 * and where to send the gift you brought.
 */
export const EndDelivery = ({ gameState, playerId, sendAction, disabled }: {
    gameState: GameState; playerId: string | null; sendAction: (a: GameAction) => void; disabled: boolean;
}) => {
    const delivery = gameState.delivery;
    if (!playerId || !delivery) return null;
    const nameOf = (id: string | null) => gameState.players.find(p => p.id === id)?.name ?? null;
    const won = delivery.receive ? gameState.gifts.find(g => g.id === delivery.receive!.giftId) : undefined;
    const giver = won?.submittedById ?? null;
    const giverName = giver && giver !== playerId ? nameOf(giver) ?? 'The person who brought it' : null;

    return (
        <section data-testid="end-delivery" className="mb-8 mx-auto max-w-xl space-y-4 text-left">
            {won && (
                <div data-testid="my-end-gift" className="rounded-2xl border-2 border-festive-gold bg-festive-gold/10 px-5 py-4 space-y-3">
                    <p className="text-sm font-bold uppercase tracking-widest text-festive-red-dark">You're taking home</p>
                    <div className="flex items-center gap-4">
                        <GiftThumb gift={won} className="w-20 h-20" />
                        <div className="min-w-0">
                            <p className="font-display font-black text-2xl text-gray-900 leading-tight break-words [overflow-wrap:anywhere]">{displayGiftText(won.description)}</p>
                            <ShopLink gift={won} />
                        </div>
                    </div>
                    <p data-testid="end-receive-status" className="text-sm text-gray-800">
                        {giver === playerId ? "It's the one you brought, so it's already yours. Nothing to send."
                            : !giver ? 'Nobody brought this one by name. Ask your host how you will get it.'
                                : delivery.receive!.sent ? <><CheckCircle2 className="inline w-4 h-4 text-festive-green -mt-0.5" aria-hidden /> {giverName} has sent it.</>
                                    : <>{giverName} brought it, and will send it to you.</>}
                    </p>
                    {giverName && (
                        <DeliveryEditor
                            saved={delivery.mine}
                            label={`Where should ${giverName} send it?`}
                            hint={`Only ${giverName} sees this.`}
                            sendAction={sendAction}
                            disabled={disabled}
                        />
                    )}
                </div>
            )}

            {delivery.send.map(s => {
                const gift = gameState.gifts.find(g => g.id === s.giftId);
                if (!gift) return null;
                const toName = s.toPlayerId ? nameOf(s.toPlayerId) ?? 'The winner' : null;
                return (
                    <div key={s.giftId} data-testid="end-send" className="rounded-2xl border border-gray-200 bg-paper px-5 py-4 space-y-3">
                        <p className="text-sm font-bold uppercase tracking-widest text-gray-600 flex items-center gap-1.5"><Truck className="w-4 h-4" aria-hidden /> The gift you brought</p>
                        <div className="flex items-center gap-4">
                            <GiftThumb gift={gift} className="w-14 h-14" />
                            <div className="min-w-0">
                                <p className="font-bold text-gray-900 [overflow-wrap:anywhere]">{displayGiftText(gift.description)}</p>
                                <p className="text-sm text-gray-700">{toName ? `${toName} took it home.` : 'Nobody took it home.'}</p>
                                <ShopLink gift={gift} label="Open the shop page to buy it" />
                            </div>
                        </div>
                        {toName && (s.to
                            ? <div>
                                <p className="text-sm font-bold text-gray-800">Send it to</p>
                                <p data-testid="end-send-to" className="mt-1 whitespace-pre-line rounded-xl bg-gray-50 border border-gray-200 px-3 py-2 text-sm text-gray-900 [overflow-wrap:anywhere]">{s.to}</p>
                            </div>
                            : <p data-testid="end-send-to" className="text-sm text-gray-700">{toName} hasn't said where to send it yet. It shows up here when they do.</p>)}
                        {toName && (
                            <button
                                type="button"
                                data-testid="mark-sent"
                                aria-pressed={s.sent}
                                disabled={disabled}
                                onClick={() => sendAction({ type: 'MARK_SENT', giftId: s.giftId, sent: !s.sent })}
                                className={`w-full rounded-xl px-3 py-2 text-base font-bold border ${s.sent ? 'bg-festive-green/10 border-festive-green/40 text-festive-green' : 'bg-paper border-gray-300 text-gray-800 hover:bg-gray-50'} disabled:opacity-50`}
                            >
                                {s.sent ? `Sent. ${toName} can see it's on its way. (Tap to undo)` : "I've sent it"}
                            </button>
                        )}
                    </div>
                );
            })}
        </section>
    );
};

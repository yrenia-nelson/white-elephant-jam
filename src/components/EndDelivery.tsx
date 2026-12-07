import { shopHref } from '../../shared/product';
import { CheckCircle2, ExternalLink, MailCheck, Send, Truck } from 'lucide-react';
import type { Gift, GameState } from '../../shared/protocol';
import type { GameAction } from '../context/GameContext';
import { displayGiftText } from '../../shared/text';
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

/**
 * After the game, the giver and the winner of a gift can each let the other know, in one tap: the giver
 * that they have it and will get in touch, the winner that they can't wait for it. No addresses are
 * asked for or kept: the two of them sort that out. `heard`: the other one has let you know.
 */
export const LetKnow = ({ giftId, other, told, heard, heardLine, tells, toldLine, sendAction, disabled }: {
    giftId: string; other: string; told: boolean; heard: boolean;
    /** What they let you know, and what yours tells them; what the button says once it's sent. */
    heardLine: string; tells: string; toldLine: string;
    sendAction: (a: GameAction) => void; disabled: boolean;
}) => (
    <div className="space-y-2" data-testid="let-know">
        {heard && (
            <p data-testid="let-know-heard" className="flex items-start gap-2 rounded-xl bg-festive-green/10 border border-festive-green/30 px-3 py-2 text-sm font-semibold text-gray-900">
                <span aria-hidden className="text-lg leading-none">💌</span> <span>{heardLine}</span>
            </p>
        )}
        <button
            type="button"
            data-testid="let-know-button"
            aria-pressed={told}
            disabled={disabled || told}
            onClick={() => sendAction({ type: 'LET_KNOW', giftId })}
            className={`w-full inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-base font-bold border ${told ? 'bg-festive-green/10 border-festive-green/40 text-festive-green' : 'btn-primary !rounded-xl'} disabled:cursor-default`}
        >
            {told ? <><MailCheck className="w-4 h-4" aria-hidden /> {toldLine}</> : <><Send className="w-4 h-4" aria-hidden /> Let {other} know</>}
        </button>
        {!told && <p className="text-sm text-gray-600">{tells}</p>}
    </div>
);

/**
 * After the game, the part that matters in real life: what you're taking home and who sends it,
 * and who took home the gift you brought. Each of you can let the other know, and the giver marks it sent.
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
                        <LetKnow
                            giftId={won.id}
                            other={giverName}
                            told={delivery.receive!.told}
                            heard={delivery.receive!.heard}
                            heardLine={`${giverName} let you know: they have your gift and will get in touch to get it to you.`}
                            tells={`Tells ${giverName} you can't wait for it, so they get in touch with you about getting it to you.`}
                            toldLine={`${giverName} knows you're waiting to hear from them`}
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
                        {toName && s.toPlayerId && (
                            <LetKnow
                                giftId={s.giftId}
                                other={toName}
                                told={s.told}
                                heard={s.heard}
                                heardLine={`${toName} let you know: they can't wait for it. Get in touch with them to sort out getting it to them.`}
                                tells={`Tells ${toName} you have their gift and will get in touch to get it to them.`}
                                toldLine={`${toName} knows you'll be in touch`}
                                sendAction={sendAction}
                                disabled={disabled}
                            />
                        )}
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

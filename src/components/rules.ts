import { STEALS_PER_GIFT } from '../../shared/protocol';

/**
 * The rules of a round, shown in the "How it works" dialog (with the game's own steal limit) and on
 * the How to Play page (no game: the default, and that the host can change it).
 */
/**
 * `boomerang`: this game plays boomerang mode (its way back replaces the last word). `noOwnGift`: this
 * game's own-gift rule (GameLogic.noOwnGift); none: the general rule, and that the host can pick.
 */
export const rulesFor = (stealsPerGift?: number, boomerang = false, noOwnGift?: boolean): Array<[string, string]> => [
    ["Bring a gift", "Everyone adds one gift to the pile. What's inside stays secret until someone opens it."],
    ["Take turns", "Turns go in a random order. On your turn, open a wrapped gift or steal one that's already open."],
    ["Robbed? You go next", "If someone steals your gift, you play again right away. Open a new gift, or steal a different gift. You cannot steal your gift straight back."],
    ["Locked gifts", stealsPerGift === undefined
        ? `After ${STEALS_PER_GIFT} steals, a gift locks. It stays with the player who has it. The host can pick a different number before the game starts.`
        : `After ${stealsPerGift} steal${stealsPerGift === 1 ? "" : "s"}, a gift locks. It stays with the player who has it.`],
    boomerang
        ? ["Boomerang", "After everyone's turn, play comes back the other way, and everyone gets one more move: Steal or Keep. Whoever you rob gets your gift and moves next (that's their move, so their own turn is skipped), and can't steal theirs straight back. Freezes carry over: a gift that's been fought over stays close to locked. Player 1 has the final word: their steal ends the game, with no answer."]
        : ["Last word", "After every player plays once, the first player can swap their gift for any unlocked gift, or keep it. Then the game ends."],
    ["Your own gift", noOwnGift === undefined
        ? "A swap never hands you back the gift you brought. The host can also rule that nobody opens, steals or swaps for their own gift."
        : noOwnGift
            ? "Nobody opens, steals or swaps for the gift they brought, unless it's the only move left."
            : "You may open or take back the gift you brought, but a swap never hands it back to you."],
];

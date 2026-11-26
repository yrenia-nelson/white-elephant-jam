import { STEALS_PER_GIFT } from '../../shared/protocol';

/** The rules of a round, shown in the "How it works" dialog and on the How to Play page. */
export const RULES: Array<[string, string]> = [
    ["Bring a gift", "Everyone adds one gift to the pile. What's inside stays secret until someone opens it."],
    ["Take turns", "Turns go in a random order. On your turn, open a wrapped gift or steal one that's already open."],
    ["Robbed? You go next", "If someone steals your gift, you play again right away. Open a new gift, or steal a different gift. You cannot steal your gift straight back."],
    ["Locked gifts", `After ${STEALS_PER_GIFT} steals, a gift locks. It stays with the player who has it.`],
    ["Last word", "After every player plays once, the first player can swap their gift for any unlocked gift, or keep it. Then the game ends."],
];

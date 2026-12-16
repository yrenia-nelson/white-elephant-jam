import type { Gift } from '../../../shared/protocol';
/** The film's game is set to three steals a gift (its pickle locks on the third), whatever new games start with. */
const FILM_STEALS = 3;
import type { EmoteKind } from '../table3d/emotes';
import { PLAIN_FLAIR, type StealFlair } from '../../../shared/stealFlair';

/**
 * "White Elephant Jam Gifter Orientation": a short, deadpan instructional film that teaches the rules
 * with the real table and the real players acting them out. The joke is the tone: it is hosted by
 * the facility's orientation unit, a calm, polite and gently passive-aggressive machine. The rules
 * themselves are exactly the game's.
 *
 * The film is a list of chapters. Each has its captions and its beats: moves on the table (open,
 * steal, whose turn) and emotes, at times in ms from the chapter's start. Every caption is a line
 * the narrator says (pre-rendered clips, see narration.ts), so a caption's slot must fit its clip.
 */

export const CAST = [
    { id: 'a', name: 'Gifter A' },
    { id: 'b', name: 'Gifter B' },
    { id: 'c', name: 'Gifter C' },
    { id: 'd', name: 'Gifter D' },
] as const;
export type CastId = (typeof CAST)[number]['id'];

/** The gifts on the pile, and what's in them: real products (the same ones as the demo), with the shop's photo. */
const amazonPhoto = (id: string) => `https://m.media-amazon.com/images/I/${id}`;
export const PROPS: Array<{ id: string; from: CastId; emoji: string; what: string; photo: string; wrap: NonNullable<Gift['wrap']> }> = [
    { id: 'g1', from: 'c', emoji: '😂', what: 'A Yodeling Pickle', photo: amazonPhoto('71pXbbhMzCL._AC_SL1500_.jpg'), wrap: { size: 'shoebox', shape: 'tube', weight: 'light', sound: 'thud' } },
    { id: 'g2', from: 'b', emoji: '🪴', what: 'A Bob Ross Chia Pet', photo: amazonPhoto('81NQMackslL._AC_SL1500_.jpg'), wrap: { size: 'shoebox', shape: 'sack' } },
    { id: 'g3', from: 'a', emoji: '🍳', what: 'A cast iron skillet', photo: amazonPhoto('71iH2iNxTZL._AC_SL1500_.jpg'), wrap: { size: 'shoebox', shape: 'flat', weight: 'heavy', sound: 'thud' } },
    { id: 'g4', from: 'd', emoji: '🧱', what: 'A LEGO sunflower bouquet', photo: amazonPhoto('81PF+AqeRdL._AC_SL1500_.jpg'), wrap: { size: 'big', shape: 'box', weight: 'medium', sound: 'rattle' } },
];

/** Gifter A hosts the film's game (and plays too). */
export const HOST = 'a';

export type Move =
    | { kind: 'reset' } // back to an empty table (after the opening's quick look at a whole game)
    | { kind: 'join'; who: CastId } // a player joins the lobby with the invite link
    | { kind: 'gift'; who: CastId } // they add their gift (in the lobby, before the start)
    | { kind: 'ready'; who: CastId } // they press I'm ready once their gift is in (the host too: the game starts once everyone is)
    | { kind: 'pile' } // the host starts: the gifts land on the table
    | { kind: 'turn'; who: CastId }
    | { kind: 'keep'; who: CastId }
    | { kind: 'open'; who: CastId; gift: string }
    // `look`: how it plays (stealFlair.ts), set by hand here so the film shows a few of them, the same each time.
    | { kind: 'steal'; who: CastId; gift: string; look?: Partial<StealFlair> }
    // Boomerang mode's way back: a steal that hands the robbed one the thief's own gift; they go next
    // (not straight back for it). No locked gifts either way.
    | { kind: 'swap'; who: CastId; gift: string; look?: Partial<StealFlair> };

/** A film steal's look: its own (`look`), on today's plain one. */
export const filmFlair = (m: { look?: Partial<StealFlair> }): StealFlair => ({ ...PLAIN_FLAIR, ...m.look });

export type Beat = {
    at: number;
    move?: Move;
    emote?: { who: CastId | 'others'; kind: EmoteKind; toward?: CastId; except?: CastId[] };
    /** A player picks up a wrapped gift and shakes it: it hops, and they're told how it feels (only they are, in the game). */
    shake?: { who: CastId; gift: string; feel: string };
    /** Boomerang mode turns play round: the boomerang flies round the table, and the Boomerang! banner shows. */
    fling?: true;
};

export type Chapter = {
    title: string;
    /** A title card instead of the table (the opening and the end). */
    card?: { kicker?: string; title: string; body?: string };
    /** The lobby screen instead of the table: players join and add their gifts before the start. */
    lobby?: true;
    /**
     * What the narrator says, shown as it's said (over the title card, too). `say` is the same words
     * with voice tags (<short pause>, <sigh>), and `note` the director's note for how to say it.
     */
    captions: Array<{ at: number; text: string; say?: string; note?: string }>;
    beats: Beat[];
    ms: number;
};

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const STEAL_WORD = NUMBER_WORDS[FILM_STEALS] ?? String(FILM_STEALS);

export const CHAPTERS: Chapter[] = [
    {
        title: 'Welcome',
        card: { title: 'White Elephant Jam Gifter Orientation' },
        captions: [
        ],
        beats: [],
        ms: 5200,
    },
    {
        title: 'What is it?',
        captions: [
            { at: 600, text: 'Okay, gifters! Welcome to White Elephant Jam. First, what is a white elephant gift exchange?', say: 'Okay, gifters! Welcome to White Elephant Jam. <short pause> First, what is a white elephant gift exchange?', note: 'bright and welcoming' },
            { at: 8219, text: 'It is a party game. Everyone brings one wrapped gift, and everyone goes home with one.', note: 'friendly and clear' },
            { at: 14302, text: 'On your turn, you open a gift, or steal one that is already open. Politely.', say: 'On your turn, you open a gift, or steal one that is already open. <short pause> Politely.', note: 'clear, then a tiny correction' },
            { at: 20998, text: 'Good gifts get stolen. Silly gifts get laughs. Both are the point.', say: 'Good gifts get stolen. Silly gifts get laughs. <short pause> Both are the point.', note: 'warm, a little knowing' },
            { at: 26607, text: 'Here, you play it online, with friends anywhere. Let us start at the beginning.', say: 'Here, you play it online, with friends anywhere. <short pause> Let us start at the beginning.', note: 'friendly, wrapping up' },
        ],
        beats: [
            { at: 0, move: { kind: 'join', who: 'a' } },
            { at: 0, move: { kind: 'join', who: 'b' } },
            { at: 0, move: { kind: 'join', who: 'c' } },
            { at: 0, move: { kind: 'join', who: 'd' } },
            { at: 0, move: { kind: 'gift', who: 'a' } },
            { at: 0, move: { kind: 'gift', who: 'b' } },
            { at: 0, move: { kind: 'gift', who: 'c' } },
            { at: 0, move: { kind: 'gift', who: 'd' } },
            { at: 0, move: { kind: 'ready', who: 'b' } },
            { at: 0, move: { kind: 'ready', who: 'c' } },
            { at: 0, move: { kind: 'ready', who: 'd' } },
            { at: 0, move: { kind: 'ready', who: 'a' } },
            { at: 0, move: { kind: 'pile' } },
            { at: 9419, move: { kind: 'turn', who: 'a' } },
            { at: 9919, move: { kind: 'open', who: 'a', gift: 'g2' } },
            { at: 12519, emote: { who: 'a', kind: 'cheer' } },
            { at: 12519, emote: { who: 'others', kind: 'clap', toward: 'a', except: ['a'] } },
            { at: 14902, move: { kind: 'turn', who: 'b' } },
            { at: 15302, move: { kind: 'steal', who: 'b', gift: 'g2', look: { getaway: 'sprint' } } },
            { at: 21198, move: { kind: 'turn', who: 'a' } },
            { at: 21498, move: { kind: 'open', who: 'a', gift: 'g4' } },
            { at: 24098, emote: { who: 'a', kind: 'cheer' } },
            { at: 24098, emote: { who: 'others', kind: 'clap', toward: 'a', except: ['a'] } },
        ],
        ms: 32823,
    },
    {
        title: 'The lobby',
        lobby: true,
        captions: [
            { at: 700, text: 'You might be the host, who makes the game. Or you were invited in. Hosts can play too, or just run things.', say: 'You might be the host, who makes the game. <short pause> Or you were invited in. Hosts can play too, or just run things.', note: 'friendly and clear' },
            { at: 8116, text: 'The host sends the invite link, and everyone joins with it. No sign-up. Just type your name. Your real one, ideally.', say: 'The host sends the invite link, and everyone joins with it. No sign-up. Just type your name. <short pause> Your real one, ideally.', note: 'helpful, deadpan on the last bit' },
            { at: 16199, text: 'Everyone adds their gift. The easy way is to paste its Amazon link. White Elephant Jam fills in the photo, the name, and how big and heavy it is.', note: 'clear and friendly, a little proud of the trick' },
            { at: 26215, text: 'The link is optional. You can change the name, and pick its size, shape, weight, and how it sounds when shaken. Or skip the link and just type what it is.', say: 'The link is optional. You can change the name, and pick its size, shape, weight, and how it sounds when shaken. <short pause> Or skip the link and just type what it is.', note: 'reassuring and clear' },
            { at: 36831, text: 'Nobody else can see your gift until it is opened.', note: 'clear, a little conspiratorial' },
            { at: 40447, text: 'Once your gift is in, press I\'m ready. The host too. When everyone is ready, the game starts by itself.', note: 'clear and friendly' },
            { at: 47663, text: 'Two gifters is enough to start, so a few of you can try it out first. But a party needs, well, a party.', say: 'Two gifters is enough to start, so a few of you can try it out first. <short pause> But a party needs, well, a party.', note: 'matter-of-fact, dry punchline' },
        ],
        beats: [
            { at: 0, move: { kind: 'reset' } },
            { at: 0, move: { kind: 'join', who: 'a' } },
            { at: 9916, move: { kind: 'join', who: 'b' } },
            { at: 11116, move: { kind: 'join', who: 'c' } },
            { at: 12316, move: { kind: 'join', who: 'd' } },
            { at: 17599, move: { kind: 'gift', who: 'c' } },
            { at: 18799, move: { kind: 'gift', who: 'b' } },
            { at: 39431, move: { kind: 'gift', who: 'a' } },
            { at: 40947, move: { kind: 'gift', who: 'd' } },
            { at: 42047, move: { kind: 'ready', who: 'c' } },
            { at: 43347, move: { kind: 'ready', who: 'b' } },
            { at: 44747, move: { kind: 'ready', who: 'd' } },
            { at: 51063, move: { kind: 'ready', who: 'a' } },
        ],
        ms: 56153,
    },
    {
        title: 'The pile',
        captions: [
            { at: 900, text: 'Here is the gift pile. Each of you knows exactly one of these: your own. Hover over any gift, or tap it, to see its size and shape.', say: 'Here is the gift pile. Each of you knows exactly one of these: your own. <short pause> Hover over any gift, or tap it, to see its size and shape.', note: 'brisk and helpful' },
        ],
        beats: [
            { at: 0, move: { kind: 'pile' } },
            { at: 0, emote: { who: 'others', kind: 'bounce' } },
            { at: 10009, emote: { who: 'b', kind: 'lookAround' } },
            { at: 10409, emote: { who: 'd', kind: 'stretch' } },
        ],
        ms: 11609,
    },
    {
        title: 'Taking turns',
        captions: [
            { at: 0, text: 'Gifters take turns, in a random order. The computer picks it, so nobody can blame the host. You can still try.', say: 'Gifters take turns, in a random order. The computer picks it, so nobody can blame the host. <short pause> You can still try.', note: 'even and fair, dry on the last bit' },
            { at: 8583, text: 'It is Gifter A\'s turn. Whoever is up gets a gold name tag, so everyone knows who to watch.', note: 'clear and helpful' },
        ],
        beats: [
            { at: 7883, move: { kind: 'turn', who: 'a' } },
        ],
        ms: 15686,
    },
    {
        title: 'Shaking gifts',
        captions: [
            { at: 300, text: 'Before you choose, size up the pile. Everyone can see how big each gift is, and its shape.', note: 'clear and curious' },
            { at: 6650, text: 'On your turn, and only on your turn, pick one up and shake it. This is the good part.', say: 'On your turn, and only on your turn, pick one up and shake it. <short pause> This is the good part.', note: 'warm, a little excited' },
            { at: 15997, text: 'Only you feel how heavy it is, and hear what is inside. Everyone else just sees it wobble.', note: 'clear, a little conspiratorial' },
            { at: 26061, text: 'A rattle could be LEGO. It could also be four hundred loose screws. Choose wisely.', say: 'A rattle could be LEGO. <short pause> It could also be four hundred loose screws. <short pause> Choose wisely.', note: 'dry' },
        ],
        beats: [
            { at: 0, emote: { who: 'a', kind: 'think' } },
            { at: 12597, shake: { who: 'a', gift: 'g4', feel: 'It rattles: lots of little pieces.' } },
            { at: 22661, shake: { who: 'a', gift: 'g1', feel: 'Something slides, then thuds.' } },
        ],
        ms: 33140,
    },
    {
        title: 'Opening a gift',
        captions: [
            { at: 300, text: 'When you have decided, open it. No take-backs.', say: 'When you have decided, open it. <short pause> No take-backs.', note: 'brisk and clear' },
            { at: 6641, text: 'Gifter A unwrapped a Yodeling Pickle. A genuine Yodeling Pickle. Someone chose this. On purpose.', say: 'Gifter A unwrapped a Yodeling Pickle. <short pause> A genuine Yodeling Pickle. <short pause> Someone chose this. <short pause> On purpose.', note: 'announcing it brightly, then dry' },
        ],
        beats: [
            { at: 4441, move: { kind: 'open', who: 'a', gift: 'g1' } },
            { at: 10591, emote: { who: 'a', kind: 'cheer' } },
            { at: 15796, emote: { who: 'others', kind: 'clap', toward: 'a', except: ['a'] } },
        ],
        ms: 17596,
    },
    {
        title: 'Stealing',
        captions: [
            { at: 200, text: 'Gifter B may open a wrapped gift, or steal one that is already open. Even from a friend. Especially from a friend.', say: 'Gifter B may open a wrapped gift, or steal one that is already open. Even from a friend. <short pause> Especially from a friend.', note: 'clear, then a quiet aside on the last bit' },
            { at: 10150, text: 'No hesitation at all. Interesting.', say: 'No hesitation at all. <short pause> Interesting.', note: 'mildly impressed, dry' },
            { at: 13209, text: 'Gifter A, the Yodeling Pickle is still yodeling. Just not for you.', say: 'Gifter A, the Yodeling Pickle is still yodeling. <short pause> Just not for you.', note: 'kind, softly sympathetic' },
        ],
        beats: [
            { at: 0, move: { kind: 'turn', who: 'b' } },
            { at: 8350, move: { kind: 'steal', who: 'b', gift: 'g1', look: { getaway: 'moonwalk', reaction: 'fist', crowd: 'popcorn' } } },
        ],
        ms: 18836,
    },
    {
        title: 'If you are robbed',
        captions: [
            { at: 200, text: 'If your gift is stolen, you play again right away. Open a gift, or steal a different one. You can be sad later.', say: 'If your gift is stolen, you play again right away. Open a gift, or steal a different one. <short pause> You can be sad later.', note: 'clear and kind, brisk on the last bit' },
            { at: 7950, text: 'Just not the gift that was taken from you. You cannot steal it straight back. No instant revenge.', say: 'Just not the gift that was taken from you. You cannot steal it straight back. <short pause> No instant revenge.', note: 'clear, then dry' },
            { at: 17166, text: 'Gifter A unwrapped a Bob Ross Chia Pet. Bob Ross, as a Chia Pet. Add water, and grow a happy little afro.', say: 'Gifter A unwrapped a Bob Ross Chia Pet. <short pause> Bob Ross, as a Chia Pet. <short pause> Add water, and grow a happy little afro.', note: 'announcing it, then warm and a little dreamy' },
        ],
        beats: [
            { at: 0, move: { kind: 'turn', who: 'a' } },
            { at: 7950, emote: { who: 'a', kind: 'gasp', toward: 'b' } },
            { at: 14966, move: { kind: 'open', who: 'a', gift: 'g2' } },
            { at: 21116, emote: { who: 'a', kind: 'cheer' } },
        ],
        ms: 27008,
    },
    {
        title: 'Locked gifts',
        captions: [
            { at: 2500, text: 'The Yodeling Pickle is on the move again. At this point it is less a gift and more a tour.', say: 'The Yodeling Pickle is on the move again. <short pause> At this point it is less a gift and more a tour.', note: 'amused' },
            { at: 9185, text: 'See the ring around each opened gift? It counts the steals it has left, like lives in a video game. The host picks how many each gift gets. The Yodeling Pickle is down to its last one.', say: 'See the ring around each opened gift? It counts the steals it has left, like lives in a video game. The host picks how many each gift gets. <short pause> The Yodeling Pickle is down to its last one.', note: 'clear and helpful, then a little ominous' },
            { at: 24601, text: 'Gifter B unwrapped a cast iron skillet. A cast iron skillet is the kind you whack a burglar with. Gifter B, please do not use it on Gifter C.', say: 'Gifter B unwrapped a cast iron skillet. <short pause> A cast iron skillet is the kind you whack a burglar with. <short pause> Gifter B, please do not use it on Gifter C.', note: 'announcing it, then a dry aside, then a quick polite warning' },
            { at: 36851, text: `After ${STEAL_WORD} steals, a gift is locked, and it stays with whoever has it. The Yodeling Pickle has found its forever home with Gifter D.`, say: `After ${STEAL_WORD} steals, a gift is locked, and it stays with whoever has it. <short pause> The Yodeling Pickle has found its forever home with Gifter D.`, note: 'clear, then warm' },
            { at: 49401, text: 'Gifter C unwrapped a LEGO sunflower bouquet. Good news: a LEGO sunflower bouquet never needs watering.', say: 'Gifter C unwrapped a LEGO sunflower bouquet. <short pause> Good news: a LEGO sunflower bouquet never needs watering.', note: 'announcing it, then dry' },
        ],
        beats: [
            { at: 0, move: { kind: 'turn', who: 'c' } },
            { at: 700, move: { kind: 'steal', who: 'c', gift: 'g1', look: { getaway: 'skid', reaction: 'chase', crowd: 'photo', heat: 1 } } },
            { at: 21901, move: { kind: 'turn', who: 'b' } },
            { at: 22401, move: { kind: 'open', who: 'b', gift: 'g3' } },
            { at: 28551, emote: { who: 'b', kind: 'cheer' } },
            { at: 34451, move: { kind: 'turn', who: 'd' } },
            { at: 35051, move: { kind: 'steal', who: 'd', gift: 'g1', look: { reaction: 'knees', crowd: 'slowclap', heat: 2, dance: true, kickers: ['hot', 'locks'] } } },
            { at: 46701, move: { kind: 'turn', who: 'c' } },
            { at: 47201, move: { kind: 'open', who: 'c', gift: 'g4' } },
            { at: 53351, emote: { who: 'c', kind: 'cheer' } },
        ],
        ms: 57301,
    },
    {
        title: 'The end',
        captions: [
            { at: 200, text: 'When everyone has played, the first gifter may make one last swap with any unlocked gift. Then the game ends.', note: 'clear and procedural' },
            { at: 8054, text: 'Not the Yodeling Pickle, Gifter A. It is locked. Let it go.', say: 'Not the Yodeling Pickle, Gifter A. It is locked. <short pause> Let it go.', note: 'gentle, patient' },
            { at: 14118, text: 'That is the game. You keep what you hold. Yes, even the cast iron, Gifter B.', say: 'That is the game. You keep what you hold. <short pause> Yes, even the cast iron, Gifter B.', note: 'warm, then dry, the last bit to Gifter B' },
            { at: 21297, text: 'Then everyone finds out who brought what. Or the host can show it as each gift is opened. Either way, act surprised.', say: 'Then everyone finds out who brought what. Or the host can show it as each gift is opened. <short pause> Either way, act surprised.', note: 'warm, then dry' },
        ],
        beats: [
            { at: 0, move: { kind: 'turn', who: 'a' } },
            { at: 8054, emote: { who: 'a', kind: 'think' } },
            { at: 14118, move: { kind: 'keep', who: 'a' } },
            { at: 14118, emote: { who: 'others', kind: 'cheer' } },
            { at: 17318, emote: { who: 'b', kind: 'lookAround' } },
        ],
        ms: 30280,
    },
    {
        title: 'Boomerang mode',
        captions: [
            { at: 300, text: "Want a longer game? The host can turn on boomerang mode. After everyone's turn, play comes back the other way, and everyone gets one more move.", say: "Want a longer game? <short pause> The host can turn on boomerang mode. After everyone's turn, play comes back the other way, <short pause> and everyone gets one more move.", note: 'bright, letting them in on a fun option' },
            { at: 9900, text: 'The first pass is a mystery; the way back is a market. Early pickers finally get a real choice.', say: 'The first pass is a mystery; <short pause> the way back is a market. <short pause> Early pickers finally get a real choice.', note: 'a neat little turn of phrase, then warm' },
            { at: 17000, text: "Freezes carry over: a gift that's been fought over stays close to locked. The Yodeling Pickle is locked, so Gifter D keeps it.", say: "Freezes carry over: a gift that's been fought over stays close to locked. <short pause> The Yodeling Pickle is locked, so Gifter D keeps it.", note: 'clear, then a fond shrug' },
            { at: 26000, text: 'Your one move: steal any open gift that is not locked, and they get yours. Or keep yours. Gifter C steals Bob Ross, and Gifter A gets the LEGO sunflowers.', say: 'Your one move: steal any open gift that is not locked, and they get yours. <short pause> Or keep yours. <short pause> Gifter C steals Bob Ross, <short pause> and Gifter A gets the LEGO sunflowers.', note: 'clear and procedural, then amused' },
            { at: 39000, text: 'Robbed? You go next, just not straight back to Bob Ross. Gifter A steals the skillet, and Gifter B gets the sunflowers.', say: 'Robbed? You go next, <short pause> just not straight back to Bob Ross. <short pause> Gifter A steals the skillet, <short pause> and Gifter B gets the sunflowers.', note: 'brisk, then enjoying the chain' },
            { at: 50000, text: 'Gifter B keeps flowers that never need watering. Answering a steal is your move, so that was B\'s turn.', say: 'Gifter B keeps flowers that never need watering. <short pause> Answering a steal is your move, <short pause> so that was B\'s turn.', note: 'dry, then clear' },
            { at: 57500, text: 'Player 1 has the final word: a steal now ends the game. Gifter A keeps the skillet, and the game ends.', say: 'Player 1 has the final word: <short pause> a steal now ends the game. <short pause> Gifter A keeps the skillet, <short pause> and the game ends.', note: 'clear, then warm and final' },
        ],
        beats: [
            { at: 0, fling: true },
            { at: 1200, emote: { who: 'others', kind: 'cheer' } },
            // The locked pickle skips D automatically. Only show D's reaction.
            { at: 19500, emote: { who: 'd', kind: 'think' } },
            { at: 26000, move: { kind: 'turn', who: 'c' } },
            { at: 28000, move: { kind: 'swap', who: 'c', gift: 'g2', look: { getaway: 'sprint', reaction: 'faint', arcs: true } } },
            // A was robbed, so A goes next (out of turn).
            { at: 39000, move: { kind: 'turn', who: 'a' } },
            { at: 40500, emote: { who: 'a', kind: 'think' } },
            { at: 43000, move: { kind: 'swap', who: 'a', gift: 'g3', look: { getaway: 'skid', reaction: 'cling', crowd: 'popcorn', arcs: true } } },
            // B was robbed and keeps: that was B's move, so B's own turn is skipped.
            { at: 50000, move: { kind: 'turn', who: 'b' } },
            { at: 52500, move: { kind: 'keep', who: 'b' } },
            // A answered a steal too, but the last word is still A's.
            { at: 57500, move: { kind: 'turn', who: 'a' } },
            { at: 59500, emote: { who: 'a', kind: 'think' } },
            { at: 63000, move: { kind: 'keep', who: 'a' } },
            { at: 65000, emote: { who: 'others', kind: 'cheer' } },
        ],
        ms: 67000,
    },
    {
        title: 'If something goes wrong',
        captions: [
            { at: 600, text: 'If someone wanders off on their turn, the host can let them go last, so the game keeps moving. Or mark them away, and everyone else votes on their moves. Democracy.', say: 'If someone wanders off on their turn, the host can let them go last, so the game keeps moving. <short pause> Or mark them away, and everyone else votes on their moves. <short pause> Democracy.', note: 'clear and practical, then dry' },
            { at: 11983, text: 'Not everyone has a steady connection, or a phone from this decade. If someone drops out, the host can send them their own link back in, with their seat and gift right where they left them.', say: 'Not everyone has a steady connection, or a phone from this decade. <short pause> If someone drops out, the host can send them their own link back in, with their seat and gift right where they left them.', note: 'kind and practical, a light smile on the phone bit' },
            { at: 24600, text: 'Closed the tab? No need to dig up the link. Go to WhiteElephantJam.com on this device, and tap Rejoin.', say: 'Closed the tab? <short pause> No need to dig up the link. Go to WhiteElephantJam.com on this device, <short pause> and tap Rejoin.', note: 'reassuring and easy, like it happens to everyone; say the address clearly, as White Elephant Jam dot com' },
        ],
        beats: [],
        ms: 31400,
    },
    {
        title: 'Thank you',
        card: { kicker: 'End of orientation', title: 'Thank you for participating.', body: 'You may now begin.' },
        captions: [
            { at: 600, text: 'Want a practice run first? The demos let you try the lobby, or jump into a round, with bots playing along.', note: 'friendly and helpful' },
            { at: 8116, text: 'Remember, it is a game. The gifts are silly. The friendships are real. Mostly.', say: 'Remember, it is a game. The gifts are silly. The friendships are real. <short pause> Mostly.', note: 'warm, then dry' },
            { at: 15305, text: 'Thank you, gifters. You may now begin. Please steal responsibly.', say: 'Thank you, gifters. You may now begin. <short pause> Please steal responsibly.', note: 'a warm, sincere sign-off' },
        ],
        beats: [],
        ms: 22199,
    },
];

/** Where each chapter starts in the whole film, and the film's length. */
export const CHAPTER_STARTS = CHAPTERS.reduce<number[]>((acc, _c, i) => [...acc, i ? acc[i - 1] + CHAPTERS[i - 1].ms : 0], []);
export const FILM_MS = CHAPTER_STARTS[CHAPTER_STARTS.length - 1] + CHAPTERS[CHAPTERS.length - 1].ms;

/**
 * Each chapter's part of a link to it (How to Play's …#film-stealing): its title, lower case, dashed.
 * Changing a title breaks links already sent, so keep them steady.
 */
export const chapterSlug = (i: number) => CHAPTERS[i].title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** The film part of an address (#film-stealing → the Stealing chapter's number), or null if it isn't one. */
export function chapterFromHash(hash: string): number | null {
    const m = /^#?film-(.+)$/.exec(decodeURIComponent(hash));
    if (!m) return null;
    const i = CHAPTERS.findIndex((_c, j) => chapterSlug(j) === m[1]);
    return i < 0 ? null : i;
}

/** A film time as m:ss, like a player's clock (whole seconds, rounded down). */
export const clock = (ms: number) => {
    const s = Math.floor(Math.max(0, ms) / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Every beat in the film, at its time from the start. */
export const BEATS: Array<Beat & { t: number }> = CHAPTERS.flatMap((c, i) => c.beats.map(b => ({ ...b, t: CHAPTER_STARTS[i] + b.at })));

/** The table as the film starts: nobody joined yet, no gifts in, nobody's turn, nothing on the table. */
export type FilmTable = {
    gifts: Gift[]; seated: CastId[]; giftsIn: CastId[]; readyIn: CastId[]; activeId: string | null; onTable: boolean;
    /** Boomerang mode's way back: who was just robbed of which gift (they can't take it straight back). */
    block?: { who: CastId; gift: string } | null;
};
export const START: FilmTable = {
    gifts: PROPS.map(p => ({ id: p.id, description: p.what, icon: p.emoji, photo: p.photo, submittedById: p.from, ownerId: null, isUnwrapped: false, stealsLeft: FILM_STEALS, wrap: p.wrap })),
    seated: [],
    giftsIn: [],
    readyIn: [],
    activeId: null,
    onTable: false,
};

/**
 * A move on the table, by the game's rules (it throws on a move the game wouldn't allow, so the
 * tests catch a script that teaches something wrong).
 */
export function play(t: FilmTable, m: Move): FilmTable {
    if (m.kind === 'reset') return START;
    if (m.kind === 'join') {
        if (t.seated.includes(m.who)) throw new Error(`${m.who} joined twice`);
        // Seats in the cast's order, whoever came first.
        return { ...t, seated: CAST.map(c => c.id).filter(id => id === m.who || t.seated.includes(id)) };
    }
    if (m.kind === 'gift') {
        if (!t.seated.includes(m.who)) throw new Error(`${m.who} hasn't joined`);
        if (t.onTable) throw new Error('gifts go in before the start');
        if (t.giftsIn.includes(m.who)) throw new Error(`${m.who} added a gift twice`);
        if (!t.gifts.some(g => g.submittedById === m.who)) throw new Error(`${m.who} brought no gift`);
        return { ...t, giftsIn: [...t.giftsIn, m.who] };
    }
    if (m.kind === 'ready') {
        if (!t.giftsIn.includes(m.who)) throw new Error(`${m.who} is ready before their gift is in`);
        if (t.readyIn.includes(m.who)) throw new Error(`${m.who} readied twice`);
        return { ...t, readyIn: [...t.readyIn, m.who] };
    }
    if (m.kind === 'pile') {
        if (t.seated.length < 2) throw new Error('a game needs 2 or more players');
        if (t.seated.some(id => !t.giftsIn.includes(id))) throw new Error('the game starts once every gift is in');
        if (t.seated.some(id => !t.readyIn.includes(id))) throw new Error('the game starts once everyone is ready');
        if (t.gifts.some(g => !t.seated.includes(g.submittedById as CastId))) throw new Error("someone's gift has no player");
        return { ...t, onTable: true };
    }
    if (!t.seated.includes(m.who)) throw new Error(`${m.who} isn't at the table`);
    if (!t.onTable) throw new Error('the game has not started');
    if (m.kind === 'turn') return { ...t, activeId: m.who };
    if (t.activeId !== m.who) throw new Error(`${m.who} moved on ${t.activeId}'s turn`);
    if (m.kind === 'keep') {
        if (!t.gifts.every(g => g.ownerId)) throw new Error('keep is only a final move');
        return { ...t, activeId: null, block: null };
    }
    const gift = t.gifts.find(g => g.id === m.gift);
    if (!gift) throw new Error(`no gift ${m.gift}`);
    if (m.kind === 'swap') {
        // As worker/gameLogic.ts plays the way back (isStealable, stealGift): they get the thief's gift.
        const mine = t.gifts.find(g => g.ownerId === m.who);
        if (!mine) throw new Error(`${m.who} holds no gift to swap`);
        if (mine.stealsLeft <= 0) throw new Error(`${m.who}'s own gift is locked`);
        if (!gift.isUnwrapped || !gift.ownerId) throw new Error(`${m.gift} isn't open`);
        if (gift.ownerId === m.who) throw new Error(`${m.gift} is already ${m.who}'s`);
        if (gift.stealsLeft <= 0) throw new Error(`${m.gift} is locked`);
        if (t.block?.who === m.who && t.block.gift === m.gift) throw new Error(`${m.gift} was just taken from ${m.who}: no taking it straight back`);
        if (mine.submittedById === gift.ownerId) throw new Error("a swap can't hand someone their own gift");
        const from = gift.ownerId as CastId;
        return {
            ...t,
            gifts: t.gifts.map(g => (g.id === m.gift ? { ...g, ownerId: m.who, stealsLeft: g.stealsLeft - 1 } : g.id === mine.id ? { ...g, ownerId: from } : g)),
            block: { who: from, gift: m.gift },
        };
    }
    if (t.gifts.some(g => g.ownerId === m.who)) throw new Error(`${m.who} already holds a gift`);
    if (m.kind === 'open') {
        if (gift.isUnwrapped) throw new Error(`${m.gift} is already open`);
        return { ...t, gifts: t.gifts.map(g => (g.id === m.gift ? { ...g, isUnwrapped: true, ownerId: m.who } : g)) };
    }
    if (!gift.isUnwrapped || !gift.ownerId) throw new Error(`${m.gift} isn't open`);
    if (gift.stealsLeft <= 0) throw new Error(`${m.gift} is locked`);
    return { ...t, gifts: t.gifts.map(g => (g.id === m.gift ? { ...g, ownerId: m.who, stealsLeft: g.stealsLeft - 1 } : g)) };
}

/** The table at time `ms` into the film (every move up to then). */
export function tableAt(ms: number): FilmTable {
    return BEATS.filter(b => b.move && b.t <= ms).reduce((t, b) => play(t, b.move!), START);
}

/** The caption showing at `ms`, if any (a caption stays until the next one or the chapter's end). */
export function captionAt(ms: number): string | null {
    const i = chapterAt(ms);
    const local = ms - CHAPTER_STARTS[i];
    const shown = CHAPTERS[i].captions.filter(c => c.at <= local);
    return shown.length ? shown[shown.length - 1].text : null;
}

/** Every narrator line in the film: a stable key (its chapter and place), what it says, and its slot. */
export type Line = { key: string; text: string; say: string; note?: string; t: number; until: number };
export const LINES: Line[] = CHAPTERS.flatMap((c, i) =>
    c.captions.map((x, j) => ({
        key: `${i}-${j}`,
        text: x.text,
        say: x.say ?? x.text,
        note: x.note,
        t: CHAPTER_STARTS[i] + x.at,
        until: CHAPTER_STARTS[i] + (j + 1 < c.captions.length ? c.captions[j + 1].at : c.ms),
    })),
);

/** A spoken line without its voice tags: what the caption shows. */
export const unTag = (say: string) => say.replace(/\s*<[^>]+>\s*/g, ' ').replace(/\s+([,.?!])/g, '$1').replace(/\s+/g, ' ').trim();

/**
 * The line the narrator should be saying at `ms`, and how far into it (ms), given each clip's length;
 * null between lines. Resuming or jumping mid-line picks it up where the film is.
 */
export function lineAt(ms: number, clipMs: (key: string) => number | undefined): { line: Line; offset: number } | null {
    for (const line of LINES) {
        const len = clipMs(line.key);
        if (len !== undefined && ms >= line.t && ms < line.t + len) return { line, offset: ms - line.t };
    }
    return null;
}

export function chapterAt(ms: number): number {
    let i = 0;
    while (i + 1 < CHAPTERS.length && CHAPTER_STARTS[i + 1] <= ms) i++;
    return i;
}

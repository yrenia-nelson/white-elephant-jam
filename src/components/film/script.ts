import type { Gift } from '../../../shared/protocol';
import { STEALS_PER_GIFT } from '../../../shared/protocol';
import type { EmoteKind } from '../table3d/emotes';

/**
 * "White Elephant Jam Participant Orientation": a short, deadpan instructional film that teaches the rules
 * with the real table and the real players acting them out. The joke is the tone: it is hosted by
 * the facility's orientation unit, a calm, polite and gently passive-aggressive machine. The rules
 * themselves are exactly the game's.
 *
 * The film is a list of chapters. Each has its captions and its beats: moves on the table (open,
 * steal, whose turn) and emotes, at times in ms from the chapter's start. Every caption is a line
 * the narrator says (pre-rendered clips, see narration.ts), so a caption's slot must fit its clip.
 */

export const CAST = [
    { id: 'a', name: 'Participant A' },
    { id: 'b', name: 'Participant B' },
    { id: 'c', name: 'Participant C' },
    { id: 'd', name: 'Participant D' },
] as const;
export type CastId = (typeof CAST)[number]['id'];

/** The gifts on the pile, and what's in them: real products (the same ones as the demo), with the shop's photo. */
const amazonPhoto = (id: string) => `https://m.media-amazon.com/images/I/${id}`;
export const PROPS: Array<{ id: string; from: CastId; emoji: string; what: string; photo: string; wrap: NonNullable<Gift['wrap']> }> = [
    { id: 'g1', from: 'c', emoji: '😂', what: 'A yodeling pickle', photo: amazonPhoto('71pXbbhMzCL._AC_SL1500_.jpg'), wrap: { size: 'shoebox', shape: 'tube' } },
    { id: 'g2', from: 'd', emoji: '🪴', what: 'A Bob Ross Chia Pet', photo: amazonPhoto('81NQMackslL._AC_SL1500_.jpg'), wrap: { size: 'shoebox', shape: 'box' } },
    { id: 'g3', from: 'a', emoji: '🍳', what: 'A cast iron skillet', photo: amazonPhoto('71iH2iNxTZL._AC_SL1500_.jpg'), wrap: { size: 'shoebox', shape: 'flat' } },
    { id: 'g4', from: 'b', emoji: '🧱', what: 'A LEGO sunflower bouquet', photo: amazonPhoto('81PF+AqeRdL._AC_SL1500_.jpg'), wrap: { size: 'big', shape: 'box' } },
];

export type Move =
    | { kind: 'pile' } // the gifts land on the table
    | { kind: 'turn'; who: CastId }
    | { kind: 'open'; who: CastId; gift: string }
    | { kind: 'steal'; who: CastId; gift: string };

export type Beat = { at: number; move?: Move; emote?: { who: CastId | 'others'; kind: EmoteKind; toward?: CastId; except?: CastId[] } };

export type Chapter = {
    title: string;
    /** A title card instead of the table (the opening and the end). */
    card?: { kicker: string; title: string; body: string };
    /**
     * What the narrator says, shown as it's said (over the title card, too). `say` is the same words
     * with voice tags (<short pause>, <sigh>), and `note` the director's note for how to say it.
     */
    captions: Array<{ at: number; text: string; say?: string; note?: string }>;
    beats: Beat[];
    ms: number;
};

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const STEAL_WORD = NUMBER_WORDS[STEALS_PER_GIFT] ?? String(STEALS_PER_GIFT);

export const CHAPTERS: Chapter[] = [
    {
        title: 'Welcome',
        card: {
            kicker: 'A short film',
            title: 'White Elephant Jam Participant Orientation',
            body: 'Please watch the whole film. Thank you for your cooperation.',
        },
        captions: [
            { at: 4000, text: 'Welcome to White Elephant Jam. Today we will cover gift giving, taking turns, and theft. Polite theft.', say: 'Welcome to White Elephant Jam. Today we will cover gift giving, taking turns, and theft. <short pause> Polite theft.', note: 'corrects itself quickly, a little flustered, on \'Polite theft\'' },
        ],
        beats: [],
        ms: 12752,
    },
    {
        title: 'The pile',
        captions: [
            { at: 300, text: 'Hello, everyone. Please keep your feelings in the upright position. Nothing has happened yet.', say: 'Hello, everyone. Please keep your feelings in the upright position. <short pause> Nothing has happened yet.', note: 'airline-safety calm' },
            { at: 7750, text: 'Everyone brings one wrapped gift. Ideally purchased before this morning.', say: 'Everyone brings one wrapped gift. <short pause> Ideally purchased before this morning.', note: 'breezy, almost no judgment' },
            { at: 13100, text: 'The gifts go in a pile. Nobody knows what is inside. Not even the regifters.', say: 'The gifts go in a pile. Nobody knows what is inside. <short pause> Not even the regifters.', note: 'brisk, no judgment, clearly some judgment' },
        ],
        beats: [
            { at: 0, emote: { who: 'others', kind: 'bounce' } },
            { at: 6950, move: { kind: 'pile' } },
            { at: 19125, emote: { who: 'b', kind: 'lookAround' } },
            { at: 19525, emote: { who: 'd', kind: 'stretch' } },
        ],
        ms: 20725,
    },
    {
        title: 'Taking turns',
        captions: [
            { at: 0, text: 'Players take turns, in a random order. The computer picks. Please do not email the computer.', say: 'Players take turns, in a random order. The computer picks. <short pause> Please do not email the computer.', note: 'patient, has clearly gotten those emails' },
            { at: 7405, text: 'It is Participant A\'s turn. Everyone else, please lean in. Less. Thank you.', say: 'It is Participant A\'s turn. Everyone else, please lean in. <short pause> Less. <short pause> Thank you.', note: 'a director coaching extras' },
        ],
        beats: [
            { at: 6705, move: { kind: 'turn', who: 'a' } },
        ],
        ms: 14386,
    },
    {
        title: 'Opening a gift',
        captions: [
            { at: 300, text: 'On your turn, you may open a wrapped gift. Shaking it is allowed. Learning anything is not.', say: 'On your turn, you may open a wrapped gift. Shaking it is allowed. <short pause> Learning anything is not.', note: 'brisk orientation tone' },
            { at: 8736, text: 'Oh, my. A yodeling pickle. Someone went to a store and chose this.', say: 'Oh, my. A yodeling pickle. <short pause> Someone went to a store and chose this.', note: 'delighted, then genuine wonder' },
            { at: 15323, text: 'Wonderful applause, everyone. I can hear three of you doing math behind your eyes.', say: 'Wonderful applause, everyone. <short pause> I can hear three of you doing math behind your eyes.', note: 'sunny and perceptive' },
        ],
        beats: [
            { at: 0, emote: { who: 'a', kind: 'think' } },
            { at: 7336, move: { kind: 'open', who: 'a', gift: 'g1' } },
            { at: 7436, emote: { who: 'a', kind: 'cheer' } },
            { at: 7436, emote: { who: 'others', kind: 'clap', toward: 'a', except: ['a'] } },
        ],
        ms: 21739,
    },
    {
        title: 'Stealing',
        captions: [
            { at: 200, text: 'Participant B may open a wrapped gift, or steal one that is already open. Even from a friend. Especially from a friend.', say: 'Participant B may open a wrapped gift, or steal one that is already open. Even from a friend. <short pause> Especially from a friend.', note: 'clear, then a whispered aside on the last bit' },
            { at: 11378, text: 'Lovely footwork. Someone has done this before.', say: 'Lovely footwork. <short pause> Someone has done this before.', note: 'impressed, a little worried' },
            { at: 15733, text: 'Please use your indoor gasp.', note: 'a polite library reminder' },
            { at: 18531, text: 'Participant A, the pickle is still yodeling. Just not for you.', say: 'Participant A, the pickle is still yodeling. <short pause> Just not for you.', note: 'tender, softly tragic' },
        ],
        beats: [
            { at: 0, move: { kind: 'turn', who: 'b' } },
            { at: 10078, move: { kind: 'steal', who: 'b', gift: 'g1' } },
            { at: 10178, emote: { who: 'b', kind: 'sneak' } },
            { at: 10178, emote: { who: 'a', kind: 'robbed' } },
            { at: 10178, emote: { who: 'others', kind: 'gasp', toward: 'b', except: ['a', 'b'] } },
        ],
        ms: 24882,
    },
    {
        title: 'If you are robbed',
        captions: [
            { at: 200, text: 'If your gift is stolen, you play again right away. Open a gift, or steal a different one. Grief can wait.', say: 'If your gift is stolen, you play again right away. Open a gift, or steal a different one. <short pause> Grief can wait.', note: 'clear and kind, brisk on the last bit' },
            { at: 7550, text: 'But not the gift you just lost. Not on this turn. We saw your face.', say: 'But not the gift you just lost. Not on this turn. <short pause> We saw your face.', note: 'knowing and a bit amused' },
            { at: 14517, text: 'Ah, a Bob Ross Chia Pet. Personal growth.', say: 'Ah, a Bob Ross Chia Pet. <short pause> Personal growth.', note: 'sincere approval, like a proud parent' },
        ],
        beats: [
            { at: 0, move: { kind: 'turn', who: 'a' } },
            { at: 7550, emote: { who: 'a', kind: 'gasp', toward: 'b' } },
            { at: 13117, move: { kind: 'open', who: 'a', gift: 'g2' } },
            { at: 13217, emote: { who: 'a', kind: 'cheer' } },
        ],
        ms: 19520,
    },
    {
        title: 'Locked gifts',
        captions: [
            { at: 1950, text: 'The pickle is making the rounds. It does not have a home anymore. It has a tour.', say: 'The pickle is making the rounds. It does not have a home anymore. <short pause> It has a tour.', note: 'impressed, slightly worried for it' },
            { at: 12510, text: `After ${STEAL_WORD} steals, a gift is locked. It stays with whoever has it. The pickle is retiring. Please respect its privacy.`, say: `After ${STEAL_WORD} steals, a gift is locked. It stays with whoever has it. <short pause> The pickle is retiring. Please respect its privacy.`, note: 'official, then press-release solemnity' },
        ],
        beats: [
            { at: 0, move: { kind: 'turn', who: 'c' } },
            { at: 700, move: { kind: 'steal', who: 'c', gift: 'g1' } },
            { at: 750, emote: { who: 'c', kind: 'sneak' } },
            { at: 750, emote: { who: 'b', kind: 'robbed' } },
            { at: 8610, move: { kind: 'turn', who: 'b' } },
            { at: 9110, move: { kind: 'open', who: 'b', gift: 'g3' } },
            { at: 9160, emote: { who: 'b', kind: 'cheer' } },
            { at: 10460, move: { kind: 'turn', who: 'd' } },
            { at: 11060, move: { kind: 'steal', who: 'd', gift: 'g1' } },
            { at: 11110, emote: { who: 'd', kind: 'sneak' } },
            { at: 11110, emote: { who: 'c', kind: 'robbed' } },
            { at: 11110, emote: { who: 'others', kind: 'gasp', toward: 'd', except: ['c', 'd'] } },
            { at: 21426, move: { kind: 'turn', who: 'c' } },
            { at: 21926, move: { kind: 'open', who: 'c', gift: 'g4' } },
            { at: 21976, emote: { who: 'c', kind: 'cheer' } },
        ],
        ms: 24276,
    },
    {
        title: 'The end',
        captions: [
            { at: 200, text: 'When everyone has played, the first player may make one last swap with any unlocked gift. Then the game ends.', note: 'clear and procedural' },
            { at: 7816, text: 'Not the pickle, Participant A. The pickle is locked. We have all made peace with this.', say: 'Not the pickle, Participant A. The pickle is locked. <sigh> We have all made peace with this.', note: 'tender, with a long-suffering sigh' },
            { at: 14690, text: 'That is the game. You keep what you hold. Legally and emotionally.', say: 'That is the game. You keep what you hold. <short pause> Legally and emotionally.', note: 'warm notary energy' },
            { at: 19440, text: 'Please say thank you like you really wanted cast iron.', note: 'a gentle etiquette coach' },
        ],
        beats: [
            { at: 0, move: { kind: 'turn', who: 'a' } },
            { at: 7816, emote: { who: 'a', kind: 'think' } },
            { at: 14690, emote: { who: 'others', kind: 'cheer' } },
            { at: 19440, emote: { who: 'b', kind: 'lookAround' } },
        ],
        ms: 24172,
    },
    {
        title: 'Thank you',
        card: { kicker: 'End of orientation', title: 'Thank you for participating.', body: 'You may now begin.' },
        captions: [
            { at: 600, text: 'If you experience lingering resentment lasting more than four hours, please hydrate and blame the turn order.', say: 'If you experience lingering resentment lasting more than four hours, <short pause> please hydrate and blame the turn order.', note: 'calm medical-disclaimer cadence' },
            { at: 8716, text: 'Thank you for participating. You may now begin. Please pillage responsibly.', say: 'Thank you for participating. You may now begin. <short pause> Please pillage responsibly.', note: 'a warm, sincere sign-off' },
        ],
        beats: [],
        ms: 15366,
    },
];

/** Where each chapter starts in the whole film, and the film's length. */
export const CHAPTER_STARTS = CHAPTERS.reduce<number[]>((acc, _c, i) => [...acc, i ? acc[i - 1] + CHAPTERS[i - 1].ms : 0], []);
export const FILM_MS = CHAPTER_STARTS[CHAPTER_STARTS.length - 1] + CHAPTERS[CHAPTERS.length - 1].ms;

/** A film time as m:ss, like a player's clock (whole seconds, rounded down). */
export const clock = (ms: number) => {
    const s = Math.floor(Math.max(0, ms) / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Every beat in the film, at its time from the start. */
export const BEATS: Array<Beat & { t: number }> = CHAPTERS.flatMap((c, i) => c.beats.map(b => ({ ...b, t: CHAPTER_STARTS[i] + b.at })));

/** The table as the film starts: nobody's turn, the gifts not on it yet. */
export type FilmTable = { gifts: Gift[]; activeId: string | null; onTable: boolean };
export const START: FilmTable = {
    gifts: PROPS.map(p => ({ id: p.id, description: p.what, icon: p.emoji, photo: p.photo, submittedById: p.from, ownerId: null, isUnwrapped: false, stealsLeft: STEALS_PER_GIFT, wrap: p.wrap })),
    activeId: null,
    onTable: false,
};

/**
 * A move on the table, by the game's rules (it throws on a move the game wouldn't allow, so the
 * tests catch a script that teaches something wrong).
 */
export function play(t: FilmTable, m: Move): FilmTable {
    if (m.kind === 'pile') return { ...t, onTable: true };
    if (m.kind === 'turn') return { ...t, activeId: m.who };
    if (t.activeId !== m.who) throw new Error(`${m.who} moved on ${t.activeId}'s turn`);
    const gift = t.gifts.find(g => g.id === m.gift);
    if (!gift) throw new Error(`no gift ${m.gift}`);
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

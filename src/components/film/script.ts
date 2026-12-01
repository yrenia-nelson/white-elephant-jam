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
            { at: 4000, text: 'Welcome to White Elephant Jam. This short film covers gift giving, taking turns, and polite theft.', say: 'Welcome to White Elephant Jam. This short film covers gift giving, taking turns, <short pause> and polite theft.', note: 'bright and welcoming, with a little relish on \'polite theft\'' },
        ],
        beats: [],
        ms: 13600,
    },
    {
        title: 'The pile',
        captions: [
            { at: 0, text: 'Welcome, everyone. Please lower your shoulders. Nothing has happened yet.', say: 'Welcome, everyone. Please lower your shoulders. <short pause> Nothing has happened yet.', note: 'soothing, like a yoga teacher' },
            { at: 6800, text: 'Everyone brings one wrapped gift. Yes, that is enough tape.', say: 'Everyone brings one wrapped gift. <short pause> Yes, that is enough tape.', note: 'warmly reassuring' },
            { at: 11900, text: 'The gifts go in a pile. Nobody knows what is inside, which protects the guilty.', say: 'The gifts go in a pile. Nobody knows what is inside, <short pause> which protects the guilty.', note: 'matter-of-fact, then a little conspiratorial' },
        ],
        beats: [
            { at: 300, emote: { who: 'others', kind: 'bounce' } },
            { at: 7300, move: { kind: 'pile' } },
            { at: 12200, emote: { who: 'b', kind: 'lookAround' } },
            { at: 12600, emote: { who: 'd', kind: 'stretch' } },
        ],
        ms: 18300,
    },
    {
        title: 'Taking turns',
        captions: [
            { at: 0, text: 'Players take turns, in a random order. Being ready since Tuesday does not help.', note: 'kind but firm' },
            { at: 6900, text: 'It is Participant A\'s turn. Everyone else, please make your staring look supportive.', note: 'encouraging coach' },
        ],
        beats: [{ at: 6700, move: { kind: 'turn', who: 'a' } }],
        ms: 13300,
    },
    {
        title: 'Opening a gift',
        captions: [
            { at: 0, text: 'On your turn, you may open a wrapped gift.', note: 'clear and simple' },
            { at: 3800, text: 'Oh, my. A yodeling pickle.', note: 'genuinely delighted, a small lift on \'pickle\'' },
            { at: 7200, text: 'Do not name it yet.', note: 'a gentle, quiet warning' },
        ],
        beats: [
            { at: 400, emote: { who: 'a', kind: 'think' } },
            { at: 3400, move: { kind: 'open', who: 'a', gift: 'g1' } },
            { at: 3500, emote: { who: 'a', kind: 'cheer' } },
            { at: 3500, emote: { who: 'others', kind: 'clap', toward: 'a', except: ['a'] } },
        ],
        ms: 9300,
    },
    {
        title: 'Stealing',
        captions: [
            { at: 0, text: 'Participant B may open a wrapped gift, or steal one that is already open. Even from a friend.', note: 'sweetly, like reading a bedtime story' },
            { at: 8900, text: 'Lovely footwork.', note: 'impressed and admiring' },
            { at: 10700, text: 'Please use your indoor gasp.', note: 'a polite library reminder' },
        ],
        beats: [
            { at: 200, move: { kind: 'turn', who: 'b' } },
            { at: 8600, move: { kind: 'steal', who: 'b', gift: 'g1' } },
            { at: 8700, emote: { who: 'b', kind: 'sneak' } },
            { at: 8700, emote: { who: 'a', kind: 'robbed' } },
            { at: 8700, emote: { who: 'others', kind: 'gasp', toward: 'b', except: ['a', 'b'] } },
        ],
        ms: 13500,
    },
    {
        title: 'If you are robbed',
        captions: [
            { at: 0, text: 'If your gift is stolen, you play again right away. Open a gift, or steal a different one.', note: 'clear and upbeat' },
            { at: 7000, text: 'You may not steal back the gift you just lost. We saw your face.', say: 'You may not steal back the gift you just lost. <short pause> We saw your face.', note: 'knowing and a bit amused' },
            { at: 12300, text: 'Ah, a Bob Ross Chia Pet. Personal growth.', say: 'Ah, a Bob Ross Chia Pet. <short pause> Personal growth.', note: 'sincere approval, like a proud parent' },
        ],
        beats: [
            { at: 200, move: { kind: 'turn', who: 'a' } },
            { at: 7200, emote: { who: 'a', kind: 'gasp', toward: 'b' } },
            { at: 12000, move: { kind: 'open', who: 'a', gift: 'g2' } },
            { at: 12100, emote: { who: 'a', kind: 'cheer' } },
        ],
        ms: 17000,
    },
    {
        title: 'Locked gifts',
        captions: [
            { at: 0, text: 'The pickle is making the rounds. It is very good at networking.', say: 'The pickle is making the rounds. <short pause> It is very good at networking.', note: 'cheerful small talk' },
            { at: 5000, text: `After ${STEAL_WORD} steals, a gift is locked. It stays with whoever has it. Let it rest.`, say: `After ${STEAL_WORD} steals, a gift is locked. It stays with whoever has it. <short pause> Let it rest.`, note: 'tender, a little solemn' },
        ],
        beats: [
            { at: 200, move: { kind: 'turn', who: 'c' } },
            { at: 1200, move: { kind: 'steal', who: 'c', gift: 'g1' } },
            { at: 1250, emote: { who: 'c', kind: 'sneak' } },
            { at: 1250, emote: { who: 'b', kind: 'robbed' } },
            { at: 2700, move: { kind: 'turn', who: 'b' } },
            { at: 3000, move: { kind: 'open', who: 'b', gift: 'g3' } },
            { at: 3050, emote: { who: 'b', kind: 'cheer' } },
            { at: 4100, move: { kind: 'turn', who: 'd' } },
            { at: 4300, move: { kind: 'steal', who: 'd', gift: 'g1' } },
            { at: 4350, emote: { who: 'd', kind: 'sneak' } },
            { at: 4350, emote: { who: 'c', kind: 'robbed' } },
            { at: 4350, emote: { who: 'others', kind: 'gasp', toward: 'd', except: ['c', 'd'] } },
            { at: 9000, move: { kind: 'turn', who: 'c' } },
            { at: 9300, move: { kind: 'open', who: 'c', gift: 'g4' } },
            { at: 9350, emote: { who: 'c', kind: 'cheer' } },
        ],
        ms: 13300,
    },
    {
        title: 'The end',
        captions: [
            { at: 0, text: 'When everyone has played, the first player may make one last swap, with any unlocked gift.', note: 'clear and procedural' },
            { at: 6600, text: 'Game over. You keep what you hold.', note: 'bright and final' },
            { at: 9800, text: 'Please say thank you like you really wanted cast iron.', note: 'a gentle etiquette coach' },
        ],
        beats: [
            { at: 6600, emote: { who: 'others', kind: 'cheer' } },
            { at: 10000, emote: { who: 'b', kind: 'lookAround' } },
        ],
        ms: 13900,
    },
    {
        title: 'Thank you',
        card: { kicker: 'End of orientation', title: 'Thank you for participating.', body: 'You may now begin.' },
        captions: [
            { at: 400, text: 'Thank you for participating. You may now begin. Please steal in the spirit of giving.', say: 'Thank you for participating. You may now begin. <short pause> Please steal in the spirit of giving.', note: 'a warm, sincere sign-off' },
        ],
        beats: [],
        ms: 8200,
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

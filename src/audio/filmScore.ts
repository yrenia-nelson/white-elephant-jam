/** The film music's score, as plain data (filmMusic.ts plays it). */

export const BPM = 116;
export const BEAT = 60 / BPM;
export const BAR = 4 * BEAT;

type Note = { at: number; midi: number; len: number }; // at, len in beats
export type Bar = { bass: number[]; chord: number[]; tune: Note[] };

// MIDI note numbers.
const C = 48, D = 50, E = 52, G = 43, A = 45;
const n = (at: number, midi: number, len: number): Note => ({ at, midi, len });

/** Cmaj7, Am7, Dm9, G13, Em7, A9, Dm7, G7b9: the bass root and fifth, the piano's voicing, the tune. */
export const SCORE: Bar[] = [
    { bass: [C, C + 7], chord: [64, 67, 71, 74], tune: [n(0, 76, 1.5), n(1.5, 79, 0.5), n(2, 83, 1), n(3, 81, 1)] },
    { bass: [A, A + 7], chord: [60, 64, 67, 71], tune: [n(0, 79, 2), n(2, 76, 1), n(3, 72, 1)] },
    { bass: [D, D + 7], chord: [65, 69, 72, 76], tune: [n(0, 74, 1), n(1, 77, 1), n(2, 81, 1.5), n(3.5, 79, 0.5)] },
    { bass: [G, G + 7], chord: [65, 69, 71, 76], tune: [n(0, 77, 3), n(3, 76, 0.5), n(3.5, 74, 0.5)] },
    { bass: [E, E + 7], chord: [62, 67, 71, 74], tune: [n(0, 76, 1.5), n(1.5, 74, 0.5), n(2, 71, 2)] },
    { bass: [A, A + 7], chord: [61, 67, 71, 76], tune: [n(0, 73, 1), n(1, 76, 1), n(2, 79, 1), n(3, 83, 1)] },
    { bass: [D, D + 7], chord: [65, 69, 72, 77], tune: [n(0, 81, 1.5), n(1.5, 77, 0.5), n(2, 74, 1), n(3, 72, 1)] },
    { bass: [G, G + 7], chord: [65, 68, 71, 74], tune: [n(0, 71, 2), n(2, 74, 1), n(3, 67, 1)] },
];
export const LOOP_SECONDS = SCORE.length * BAR;

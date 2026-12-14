/**
 * How the players at the table act out what happens: big, cartoony, one-off reactions (a hop and spin
 * when your turn starts, a topple when your gift is stolen) and small idle fidgets. Each emote is a set
 * of keyframed channels over its run (0 to 1), so a pose is just numbers, and it's easy to test.
 *
 * Channels (all 0 at rest, except the scales, which rest at 1):
 * - y: hop height. squash: height scale (width scales to keep the volume).
 * - lean: tip forward (+) or back (-), about the feet, in radians. tilt: rock to the side.
 * - spin: extra turn about the vertical, in radians. look: 0 faces the table, 1 faces `toward`.
 * - nod, headTilt, headTurn: the head on its neck, in radians. eyes: 1 open, 0 shut, over 1 wide.
 * - step: a step forward (the way they face: toward `toward` while looking), in their own units.
 */
export type EmoteKind =
    | 'turn' // your turn starts: crouch, jump, spin, land
    | 'pitch' // leans toward the gift in front of them and nods twice
    | 'cheer' // you opened a gift: three hops and a happy wiggle
    | 'robbed' // your gift was stolen: knocked over sideways, up again, a dazed head shake
    | 'sneak' // you stole one: a crouch, shifty looks, a smug hop
    | 'gasp' // someone else's gift was stolen: jump back, stare at the thief
    | 'clap' // someone opened a gift: bounce and look over
    | 'think' // idle, on your turn: lean in, head to one side
    | 'sob' // a reaction someone sent (😭): slumps, shoulders shaking, head hung, eyes shut
    | 'fume' // a reaction (😡): stamps up and down, leaning in, eyes narrowed
    | 'laugh' // a reaction (😂): rocks back, bouncing, eyes squeezed shut
    // How the one robbed takes it, besides 'robbed' (stealFlair.ts deals one per steal):
    | 'faint' // swoons: a wobble, then keels over backwards, out cold a while
    | 'fist' // hops up and down shaking a fist at the thief
    | 'chase' // runs a few steps after the thief, stops, slumps, trudges back
    | 'knees' // drops to their knees, head hung, shaking
    | 'cling' // hangs on and is dragged a step, then loses grip and flops over
    // What the onlookers do, besides 'gasp':
    | 'popcorn' // settles back and munches, eyes on the show
    | 'photo' // leans in to snap it (a phone and its flash: scene.ts)
    | 'slowclap' // three slow, unimpressed claps
    | 'dance' // the thief's victory dance, the steal that locks it: spins, hops and wiggles
    | 'lookAround' // idle fidgets from here down
    | 'bounce'
    | 'stretch'
    | 'sway'
    | 'blink';

export type Pose = {
    y: number; squash: number; lean: number; tilt: number; spin: number; look: number;
    nod: number; headTilt: number; headTurn: number; eyes: number; step: number;
};
type Channel = keyof Pose;
type Track = Array<[number, number]>;

export const REST: Pose = { y: 0, squash: 1, lean: 0, tilt: 0, spin: 0, look: 0, nod: 0, headTilt: 0, headTurn: 0, eyes: 1, step: 0 };

const TAU = Math.PI * 2;

/** Each emote: how long it runs, and its keyframes ([time 0..1, value]) per channel it moves. */
export const EMOTES: Record<EmoteKind, { ms: number; tracks: Partial<Record<Channel, Track>> }> = {
    turn: {
        ms: 1400,
        tracks: {
            squash: [[0, 1], [0.12, 0.7], [0.2, 1.3], [0.42, 1.1], [0.52, 0.72], [0.62, 1.1], [0.74, 0.92], [0.86, 1]],
            y: [[0.12, 0], [0.32, 1.05], [0.52, 0], [0.62, 0.28], [0.74, 0]],
            spin: [[0.16, 0], [0.5, TAU]],
            tilt: [[0.5, 0], [0.6, 0.12], [0.72, -0.08], [0.86, 0]],
            eyes: [[0, 1], [0.1, 0.2], [0.2, 1.4], [0.85, 1.4], [1, 1]],
        },
    },
    pitch: {
        ms: 1500,
        tracks: {
            step: [[0, 0], [0.2, 0.28], [0.82, 0.28], [1, 0]],
            tilt: [[0, 0], [0.12, -0.28], [0.26, 0.26], [0.4, 0]],
            lean: [[0.28, 0], [0.5, 0.35], [0.8, 0.35], [1, 0]],
            nod: [[0.32, 0], [0.46, 0.42], [0.57, 0], [0.68, 0.42], [0.85, 0]],
            eyes: [[0, 1], [0.24, 1.4], [0.8, 1.4], [1, 1]],
        },
    },
    cheer: {
        ms: 1700,
        tracks: {
            y: [[0, 0], [0.09, 0.6], [0.18, 0], [0.28, 0.6], [0.37, 0], [0.48, 0.8], [0.6, 0]],
            squash: [[0, 1], [0.03, 0.8], [0.09, 1.2], [0.18, 0.8], [0.28, 1.2], [0.37, 0.8], [0.48, 1.25], [0.6, 0.75], [0.68, 1]],
            tilt: [[0.62, 0], [0.68, 0.3], [0.75, -0.3], [0.82, 0.3], [0.89, -0.25], [0.97, 0]],
            headTilt: [[0.62, 0], [0.68, -0.35], [0.75, 0.35], [0.82, -0.35], [0.89, 0.3], [0.97, 0]],
            nod: [[0, 0], [0.1, -0.25], [0.6, -0.25], [0.7, 0]],
            eyes: [[0, 1], [0.06, 0.3], [0.94, 0.3], [1, 1]], // happy squint
        },
    },
    robbed: {
        ms: 2100,
        tracks: {
            y: [[0, 0], [0.06, 0.3], [0.14, 0], [0.62, 0], [0.7, 0.35], [0.78, 0]],
            lean: [[0, 0], [0.05, -0.35], [0.16, 0], [0.62, 0]],
            // Sideways, so it reads from any seat: tips over, bounces, lies there, springs up and wobbles.
            tilt: [[0.04, 0], [0.2, 1.5], [0.25, 1.3], [0.3, 1.5], [0.56, 1.5], [0.7, -0.3], [0.78, 0.12], [0.86, 0]],
            squash: [[0, 1], [0.05, 1.25], [0.14, 1], [0.2, 0.8], [0.26, 1], [0.6, 1], [0.64, 0.7], [0.7, 1.2], [0.78, 0.85], [0.86, 1]],
            headTurn: [[0.8, 0], [0.84, 0.5], [0.88, -0.5], [0.92, 0.45], [0.96, -0.35], [1, 0]],
            nod: [[0.78, 0], [0.82, 0.3], [0.96, 0.3], [1, 0]],
            eyes: [[0, 1], [0.04, 1.6], [0.16, 1.6], [0.22, 0.05], [0.6, 0.05], [0.68, 1.4], [0.8, 0.6], [1, 1]],
        },
    },
    sneak: {
        ms: 1600,
        tracks: {
            squash: [[0, 1], [0.1, 0.72], [0.62, 0.72], [0.7, 1.25], [0.82, 0.9], [0.92, 1]],
            lean: [[0, 0], [0.1, 0.25], [0.62, 0.25], [0.72, -0.15], [0.86, 0]],
            headTurn: [[0.12, 0], [0.2, 0.75], [0.32, 0.75], [0.4, -0.75], [0.52, -0.75], [0.6, 0]],
            y: [[0.64, 0], [0.74, 0.45], [0.84, 0]],
            spin: [[0.7, 0], [0.86, Math.PI / 4], [1, 0]],
            eyes: [[0, 1], [0.08, 0.4], [0.62, 0.4], [0.7, 0.3], [0.95, 0.3], [1, 1]],
        },
    },
    gasp: {
        ms: 1300,
        tracks: {
            y: [[0, 0], [0.1, 0.35], [0.22, 0]],
            squash: [[0, 1], [0.06, 0.8], [0.12, 1.3], [0.22, 0.85], [0.32, 1]],
            lean: [[0, 0], [0.12, -0.35], [0.4, -0.2], [0.8, -0.2], [1, 0]],
            look: [[0.06, 0], [0.16, 1], [0.8, 1], [1, 0]],
            eyes: [[0, 1], [0.08, 1.6], [0.8, 1.6], [1, 1]],
        },
    },
    clap: {
        ms: 1100,
        tracks: {
            y: [[0, 0], [0.15, 0.22], [0.3, 0], [0.45, 0.22], [0.6, 0]],
            squash: [[0, 1], [0.15, 1.12], [0.3, 0.88], [0.45, 1.12], [0.6, 0.88], [0.7, 1]],
            look: [[0, 0], [0.12, 1], [0.8, 1], [1, 0]],
            headTilt: [[0.1, 0], [0.25, 0.2], [0.8, 0.2], [1, 0]],
            eyes: [[0, 1], [0.1, 0.35], [0.85, 0.35], [1, 1]],
        },
    },
    sob: {
        ms: 2000,
        tracks: {
            squash: [[0, 1], [0.12, 0.82], [0.85, 0.82], [1, 1]],
            lean: [[0, 0], [0.12, 0.22], [0.85, 0.22], [1, 0]],
            nod: [[0, 0], [0.12, 0.45], [0.85, 0.45], [1, 0]],
            // Shaking with sobs: quick small rocks side to side.
            tilt: [[0.15, 0], [0.2, 0.08], [0.25, -0.08], [0.3, 0.08], [0.35, -0.08], [0.45, 0.08], [0.5, -0.08], [0.55, 0.08], [0.6, -0.08], [0.7, 0.06], [0.75, -0.06], [0.82, 0]],
            y: [[0.18, 0], [0.22, 0.05], [0.26, 0], [0.42, 0], [0.46, 0.05], [0.5, 0], [0.66, 0], [0.7, 0.05], [0.74, 0]],
            eyes: [[0, 1], [0.1, 0.05], [0.88, 0.05], [1, 1]],
        },
    },
    fume: {
        ms: 1600,
        tracks: {
            // Stamping: short sharp hops, landing hard.
            y: [[0, 0], [0.08, 0.3], [0.16, 0], [0.26, 0.3], [0.34, 0], [0.44, 0.3], [0.52, 0]],
            squash: [[0, 1], [0.08, 1.15], [0.16, 0.7], [0.22, 1], [0.26, 1.15], [0.34, 0.7], [0.4, 1], [0.44, 1.15], [0.52, 0.7], [0.62, 1]],
            lean: [[0, 0], [0.1, 0.3], [0.85, 0.3], [1, 0]],
            headTurn: [[0.6, 0], [0.66, 0.35], [0.72, -0.35], [0.78, 0.3], [0.84, 0]],
            eyes: [[0, 1], [0.06, 0.35], [0.9, 0.35], [1, 1]],
        },
    },
    laugh: {
        ms: 1800,
        tracks: {
            lean: [[0, 0], [0.12, -0.35], [0.8, -0.35], [1, 0]],
            nod: [[0, 0], [0.12, -0.3], [0.8, -0.3], [1, 0]],
            y: [[0.12, 0], [0.2, 0.15], [0.28, 0], [0.36, 0.15], [0.44, 0], [0.52, 0.15], [0.6, 0], [0.68, 0.12], [0.76, 0]],
            squash: [[0.12, 1], [0.2, 1.1], [0.28, 0.9], [0.36, 1.1], [0.44, 0.9], [0.52, 1.1], [0.6, 0.9], [0.68, 1.06], [0.76, 1]],
            tilt: [[0.1, 0], [0.3, 0.12], [0.55, -0.12], [0.8, 0]],
            eyes: [[0, 1], [0.08, 0.05], [0.88, 0.05], [1, 1]],
        },
    },
    think: {
        ms: 2400,
        tracks: {
            lean: [[0, 0], [0.2, 0.2], [0.8, 0.2], [1, 0]],
            headTilt: [[0, 0], [0.2, 0.4], [0.8, 0.4], [1, 0]],
            nod: [[0.3, 0], [0.4, 0.15], [0.5, 0], [0.6, 0.15], [0.7, 0]],
            eyes: [[0, 1], [0.25, 0.65], [0.8, 0.65], [1, 1]],
        },
    },
    faint: {
        ms: 2600,
        tracks: {
            // Eyes roll, a woozy wobble, then over backwards (sideways too, so it reads from any seat), out cold, up again.
            eyes: [[0, 1], [0.06, 1.6], [0.18, 0.5], [0.26, 0.05], [0.74, 0.05], [0.84, 0.7], [1, 1]],
            tilt: [[0.04, 0], [0.1, 0.15], [0.16, -0.15], [0.22, 0.1], [0.36, -1.45], [0.42, -1.3], [0.46, -1.45], [0.74, -1.45], [0.86, 0.1], [0.94, 0]],
            lean: [[0.2, 0], [0.36, -0.3], [0.74, -0.3], [0.86, 0]],
            headTilt: [[0.04, 0], [0.12, 0.35], [0.2, -0.35], [0.3, 0.3], [0.74, 0.3], [0.88, 0]],
            squash: [[0.3, 1], [0.38, 0.8], [0.44, 1], [0.74, 1], [0.8, 0.75], [0.88, 1.1], [0.94, 1]],
            y: [[0.74, 0], [0.84, 0.25], [0.92, 0]],
        },
    },
    fist: {
        ms: 2000,
        tracks: {
            look: [[0, 0], [0.08, 1], [0.88, 1], [1, 0]],
            lean: [[0, 0], [0.1, 0.3], [0.85, 0.3], [1, 0]],
            y: [[0.08, 0], [0.14, 0.32], [0.2, 0], [0.3, 0.32], [0.36, 0], [0.46, 0.32], [0.52, 0], [0.62, 0.32], [0.68, 0]],
            squash: [[0.08, 1], [0.14, 1.15], [0.2, 0.72], [0.25, 1], [0.3, 1.15], [0.36, 0.72], [0.41, 1], [0.46, 1.15], [0.52, 0.72], [0.57, 1], [0.62, 1.15], [0.68, 0.72], [0.76, 1]],
            // Shaking a fist: the whole head and body jitter at the thief.
            headTilt: [[0.1, 0], [0.16, 0.3], [0.22, -0.3], [0.28, 0.3], [0.34, -0.3], [0.4, 0.3], [0.46, -0.3], [0.52, 0.3], [0.58, -0.3], [0.64, 0.3], [0.72, 0]],
            tilt: [[0.1, 0], [0.18, 0.12], [0.26, -0.12], [0.34, 0.12], [0.42, -0.12], [0.5, 0.12], [0.58, -0.12], [0.66, 0.1], [0.74, 0]],
            eyes: [[0, 1], [0.06, 0.3], [0.9, 0.3], [1, 1]],
        },
    },
    chase: {
        ms: 2400,
        tracks: {
            look: [[0, 0], [0.06, 1], [0.9, 1], [1, 0]],
            // Off after them, running…
            step: [[0.06, 0], [0.36, 1.1], [0.5, 1.1], [0.88, 0]],
            y: [[0.06, 0], [0.11, 0.3], [0.16, 0], [0.21, 0.3], [0.26, 0], [0.31, 0.3], [0.36, 0]],
            lean: [[0.04, 0], [0.1, 0.45], [0.36, 0.45], [0.42, -0.1], [0.5, 0.1], [0.88, 0.1], [1, 0]],
            squash: [[0.36, 1], [0.42, 1.12], [0.5, 0.78], [0.88, 0.85], [1, 1]],
            eyes: [[0, 1], [0.06, 1.5], [0.4, 1.5], [0.5, 0.4], [0.9, 0.4], [1, 1]],
            // …then they stop, sag and give up: a long sigh, a shake of the head.
            nod: [[0.42, 0], [0.5, 0.45], [0.9, 0.45], [1, 0]],
            headTurn: [[0.52, 0], [0.58, 0.3], [0.64, -0.3], [0.7, 0.25], [0.76, 0]],
        },
    },
    knees: {
        ms: 2400,
        tracks: {
            // Down on their knees (low and squat), head hung, shoulders shaking, then up.
            squash: [[0, 1], [0.08, 1.15], [0.16, 0.58], [0.84, 0.58], [0.92, 1.1], [1, 1]],
            y: [[0, 0], [0.08, 0.2], [0.16, 0]],
            lean: [[0.1, 0], [0.18, 0.3], [0.84, 0.3], [0.94, 0]],
            nod: [[0.1, 0], [0.2, 0.5], [0.84, 0.5], [0.94, 0]],
            tilt: [[0.22, 0], [0.27, 0.07], [0.32, -0.07], [0.37, 0.07], [0.42, -0.07], [0.5, 0.07], [0.55, -0.07], [0.6, 0.07], [0.65, -0.07], [0.72, 0]],
            headTilt: [[0.2, 0], [0.3, 0.25], [0.8, 0.25], [0.9, 0]],
            eyes: [[0, 1], [0.06, 1.5], [0.16, 0.05], [0.86, 0.05], [1, 1]],
        },
    },
    cling: {
        ms: 2200,
        tracks: {
            look: [[0, 0], [0.04, 1], [0.86, 1], [1, 0]],
            // Hanging on, dragged a step their way, digging in…
            step: [[0.02, 0], [0.18, 0.7], [0.3, 0.55], [0.86, 0]],
            lean: [[0, 0], [0.06, 0.6], [0.26, 0.6], [0.3, 0]],
            squash: [[0, 1], [0.06, 0.85], [0.26, 0.85], [0.3, 1], [0.6, 1], [0.66, 0.75], [0.72, 1.15], [0.8, 1]],
            // …then the grip goes and over they flop.
            tilt: [[0.28, 0], [0.38, -1.5], [0.42, -1.35], [0.46, -1.5], [0.62, -1.5], [0.74, 0.12], [0.84, 0]],
            y: [[0.62, 0], [0.7, 0.3], [0.78, 0]],
            eyes: [[0, 1], [0.04, 1.6], [0.28, 1.6], [0.34, 0.05], [0.62, 0.05], [0.72, 1.3], [1, 1]],
        },
    },
    popcorn: {
        ms: 2400,
        tracks: {
            look: [[0, 0], [0.08, 1], [0.9, 1], [1, 0]],
            lean: [[0, 0], [0.1, -0.15], [0.9, -0.15], [1, 0]],
            // Munching: quick little nods.
            nod: [[0.12, 0], [0.17, 0.18], [0.22, 0], [0.27, 0.18], [0.32, 0], [0.37, 0.18], [0.42, 0], [0.6, 0], [0.65, 0.18], [0.7, 0], [0.75, 0.18], [0.8, 0]],
            squash: [[0.12, 1], [0.17, 0.95], [0.22, 1], [0.27, 0.95], [0.32, 1], [0.37, 0.95], [0.42, 1]],
            eyes: [[0, 1], [0.08, 1.4], [0.9, 1.4], [1, 1]],
        },
    },
    photo: {
        ms: 2000,
        tracks: {
            look: [[0, 0], [0.08, 1], [0.9, 1], [1, 0]],
            lean: [[0, 0], [0.12, 0.2], [0.85, 0.2], [1, 0]],
            headTilt: [[0.1, 0], [0.2, 0.25], [0.85, 0.25], [1, 0]],
            // Click… click.
            eyes: [[0, 1], [0.1, 0.6], [0.32, 0.6], [0.34, 0.1], [0.38, 0.6], [0.58, 0.6], [0.6, 0.1], [0.64, 0.6], [0.9, 0.6], [1, 1]],
            y: [[0.66, 0], [0.74, 0.15], [0.82, 0]],
        },
    },
    slowclap: {
        ms: 2600,
        tracks: {
            look: [[0, 0], [0.08, 1], [0.92, 1], [1, 0]],
            // Clap… clap… clap: slow dips, unimpressed.
            squash: [[0.1, 1], [0.2, 0.9], [0.26, 1], [0.4, 1], [0.5, 0.9], [0.56, 1], [0.7, 1], [0.8, 0.9], [0.86, 1]],
            nod: [[0.1, 0], [0.2, 0.12], [0.26, 0], [0.4, 0], [0.5, 0.12], [0.56, 0], [0.7, 0], [0.8, 0.12], [0.86, 0]],
            headTilt: [[0.05, 0], [0.15, -0.2], [0.9, -0.2], [1, 0]],
            eyes: [[0, 1], [0.08, 0.45], [0.92, 0.45], [1, 1]],
        },
    },
    dance: {
        ms: 2200,
        tracks: {
            y: [[0, 0], [0.08, 0.4], [0.16, 0], [0.24, 0.4], [0.32, 0], [0.62, 0], [0.72, 0.6], [0.82, 0]],
            squash: [[0, 1], [0.04, 0.8], [0.08, 1.2], [0.16, 0.8], [0.2, 1.2], [0.24, 1.15], [0.32, 0.8], [0.38, 1], [0.62, 1], [0.68, 0.75], [0.72, 1.25], [0.82, 0.8], [0.9, 1]],
            spin: [[0.32, 0], [0.62, Math.PI * 2], [0.72, Math.PI * 2], [0.9, Math.PI * 4]],
            tilt: [[0.34, 0], [0.4, 0.3], [0.46, -0.3], [0.52, 0.3], [0.58, -0.3], [0.62, 0]],
            headTilt: [[0.34, 0], [0.4, -0.35], [0.46, 0.35], [0.52, -0.35], [0.58, 0.35], [0.62, 0]],
            eyes: [[0, 1], [0.04, 0.3], [0.96, 0.3], [1, 1]],
        },
    },
    lookAround: {
        ms: 2200,
        tracks: {
            headTurn: [[0, 0], [0.12, 0.8], [0.42, 0.8], [0.55, -0.8], [0.85, -0.8], [1, 0]],
            headTilt: [[0, 0], [0.12, 0.1], [0.42, 0.1], [0.55, -0.1], [0.85, -0.1], [1, 0]],
            eyes: [[0.46, 1], [0.48, 0], [0.5, 1]],
        },
    },
    bounce: {
        ms: 800,
        tracks: {
            y: [[0, 0], [0.15, 0], [0.4, 0.3], [0.65, 0]],
            squash: [[0, 1], [0.15, 0.8], [0.35, 1.18], [0.65, 0.85], [0.8, 1]],
        },
    },
    stretch: {
        ms: 1800,
        tracks: {
            squash: [[0, 1], [0.25, 1.3], [0.6, 1.3], [0.7, 0.85], [0.85, 1]],
            lean: [[0.2, 0], [0.35, -0.2], [0.55, -0.2], [0.7, 0]],
            eyes: [[0, 1], [0.2, 0], [0.62, 0], [0.7, 1]],
            nod: [[0.2, 0], [0.35, -0.3], [0.55, -0.3], [0.7, 0]],
        },
    },
    sway: {
        ms: 2600,
        tracks: {
            tilt: [[0, 0], [0.2, 0.18], [0.45, -0.18], [0.7, 0.18], [0.92, 0]],
            headTilt: [[0, 0], [0.22, -0.2], [0.47, 0.2], [0.72, -0.2], [0.94, 0]],
        },
    },
    blink: { ms: 220, tracks: { eyes: [[0, 1], [0.4, 0], [0.6, 0], [1, 1]] } },
};

/** The fidgets someone waiting does now and then (blinking is separate: everyone blinks on their own clock). */
export const FIDGETS: EmoteKind[] = ['lookAround', 'bounce', 'stretch', 'sway'];

/** The channels that move the body. With reduce motion, only the eyes and head move. */
const BIG: Channel[] = ['y', 'squash', 'lean', 'tilt', 'spin', 'step'];

/** Eases in and out between two keyframes. */
const smooth = (x: number) => x * x * (3 - 2 * x);

/** A channel's value at time p: holds its first value before its first key and its last one after. */
const at = (track: Track, p: number) => {
    if (p <= track[0][0]) return track[0][1];
    for (let i = 1; i < track.length; i++) {
        const [t1, v1] = track[i];
        if (p <= t1) {
            const [t0, v0] = track[i - 1];
            return v0 + (v1 - v0) * smooth((p - t0) / (t1 - t0 || 1));
        }
    }
    return track[track.length - 1][1];
};

/** The pose of an emote at time p (0..1). Channels it doesn't move stay at rest. */
export function poseAt(kind: EmoteKind, p: number, reducedMotion = false): Pose {
    const pose = { ...REST };
    const e = EMOTES[kind];
    for (const [ch, track] of Object.entries(e.tracks) as Array<[Channel, Track]>) {
        if (reducedMotion && BIG.includes(ch)) continue;
        pose[ch] = at(track, Math.max(0, Math.min(1, p)));
    }
    // Knocked over, the body lies on the floor rather than sinking through it.
    const over = Math.max(Math.abs(pose.lean), Math.abs(pose.tilt));
    pose.y += 0.32 * Math.abs(Math.sin(over)) * Math.min(1, over / 0.6);
    return pose;
}

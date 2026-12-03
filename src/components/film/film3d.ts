import type { Gift } from '../../../shared/protocol';
import { unwrapSceneNow } from '../unwrap3d/prepare';

/** Shapes the 3D unwrap can do (as in a game). */
const SHAPES = ['box', 'flat', 'tube', 'bag', 'lumpy'];

/** Whether the film can show this gift's unwrap in 3D. */
export const canFilm3D = (gift: Gift) => !!unwrapSceneNow() && SHAPES.includes(gift.wrap?.shape ?? 'box');

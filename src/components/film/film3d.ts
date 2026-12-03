import type { Gift } from '../../../shared/protocol';
import { unwrapSceneNow } from '../unwrap3d/prepare';

/** Whether the film can show this gift's unwrap in 3D (every shape, as in a game, once the scene's here). */
export const canFilm3D = (gift: Gift) => !!gift && !!unwrapSceneNow();

import { describe, expect, it } from 'vitest';
import { describeBuild } from '../shared/version';

// The version line at the bottom of every page reads the build ID the deploy stamps in.
describe('describeBuild', () => {
    it('splits a deployed build into its commit and when it was built', () => {
        const at = Date.UTC(2026, 11, 2, 20, 0);
        expect(describeBuild(`d6c385c-${at.toString(36)}`)).toEqual({ commit: 'd6c385c', builtAt: new Date(at) });
    });
    it('a build with no time still has its commit; the dev server has neither', () => {
        expect(describeBuild('d6c385c')).toEqual({ commit: 'd6c385c', builtAt: null });
        expect(describeBuild('dev')).toBeNull();
    });
});

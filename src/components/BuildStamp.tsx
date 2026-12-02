import { BUILD_ID, describeBuild } from '../../shared/version';
import { REPO_URL } from './infoPaths';

const build = describeBuild(BUILD_ID);
const builtOn = build?.builtAt?.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/**
 * Which version is deployed, quietly at the very bottom of the page: the
 * commit, linked to it on GitHub, and the day it was built. The dev server says "dev build".
 */
export const BuildStamp = () => (
    <p
        data-testid="build-stamp"
        className="py-3 text-center text-[11px] leading-none text-gray-400"
    >
        {build ? (
            <>
                Version{' '}
                <a
                    href={`${REPO_URL}/commit/${build.commit}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono hover:text-gray-600 hover:underline"
                >
                    {build.commit.slice(0, 7)}<span className="sr-only"> (on GitHub, opens in a new tab)</span>
                </a>
                {builtOn && <> · {builtOn}</>}
            </>
        ) : (
            'dev build'
        )}
    </p>
);

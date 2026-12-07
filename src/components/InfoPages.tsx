import { siteAddress } from '../context/lastGame';
import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ANYONE_CAN_NUDGE_MS, VOTE_MS } from '../../shared/protocol';
import { PatternBackdrop } from './fx';
import { rulesFor } from './rules';
import { BOOMERANG } from './boomerangMode';
import { OrientationFilm } from './film/OrientationFilm';
import { ThemeToggle } from './ThemeToggle';
import { REPO_URL } from './infoPaths';


/*
 * CREDITS: who made the game. Left empty on purpose until the owner gives the names and words.
 * When this list has entries, the About page shows a "Who made it" section.
 */
const CREDITS: Array<{ name: string; role: string; url?: string }> = [];

const minutes = (ms: number) => Math.round(ms / 60_000);

/** A plain page on the pattern: one solid panel, a back link, then sections split by rules. */
const InfoPage = ({ title, children }: { title: string; children: ReactNode }) => (
    <div className="relative min-h-screen flex justify-center p-4 sm:py-10">
        <PatternBackdrop />
        <main className="relative z-10 w-full max-w-2xl panel-solid self-start space-y-8 text-gray-700">
            <div className="flex items-center justify-between">
                <a href="/" className="inline-flex items-center gap-1.5 text-base font-semibold text-gray-600 hover:text-festive-red">
                    <ArrowLeft className="w-4 h-4" aria-hidden /> Back to start
                </a>
                <ThemeToggle quiet className="-my-2" />
            </div>
            <h1 className="text-4xl font-extrabold text-festive-red-dark">{title}</h1>
            {children}
        </main>
    </div>
);

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
    <section className="section-flat space-y-3">
        <h2 className="text-xl font-bold text-gray-900">{title}</h2>
        {children}
    </section>
);

export const HowToPlayPage = () => (
    <InfoPage title="How to Play">
        <p>
            <a href="https://en.wikipedia.org/wiki/White_elephant_gift_exchange" target="_blank" rel="noopener noreferrer" data-testid="link-wikipedia" className="font-semibold text-gray-900 underline underline-offset-4 decoration-gray-300 hover:text-festive-red hover:decoration-festive-red">White Elephant<span className="sr-only"> (Wikipedia, opens in a new tab)</span></a>{' '}
            is a gift exchange game. Each player brings one wrapped gift. Players take turns.
            On your turn, you open a new gift or steal a gift that someone opened before.
        </p>
        <OrientationFilm />
        <Section title="Set up a game">
            <ol className="list-decimal pl-5 space-y-2">
                <li>Type your name and select <span className="font-semibold text-gray-900">Create New Game</span>. You are the host, and you play too. To just run the game instead (no gift and no turn for you), select <span className="font-semibold text-gray-900">Just host</span> in the lobby. You can switch back until the game starts.</li>
                <li>Send the invite link to the players.</li>
                <li>Each player adds a gift. Give the gift a short name, for example "A yodeling pickle". You can also paste the gift's shop link: the winner sees exactly what it is, with the shop's photo.</li>
                <li>Once your gift is in and final, press <span className="font-semibold text-gray-900">I'm ready</span>. Changing or taking back your gift takes your ready back.</li>
                <li>Everyone presses it, the host too. When every player has a gift in the pile and has said they're ready, a 5-second countdown starts, and then the game begins. Not yet? Press it again to stop the countdown. You need 2 or more players (a host who is just hosting doesn't count, but still says when they're ready). If someone isn't coming, the host can remove them, or use Force Start in Host tools.</li>
            </ol>
        </Section>
        <Section title="The rules">
            <ol className="space-y-3" data-testid="how-to-play-rules">
                {rulesFor().map(([title, body], i) => (
                    <li key={title} className="flex gap-3">
                        <span className="w-6 h-6 shrink-0 rounded-full bg-festive-red text-white text-sm font-bold flex items-center justify-center" aria-hidden>{i + 1}</span>
                        <p><span className="font-bold text-gray-900">{title}.</span> {body}</p>
                    </li>
                ))}
            </ol>
        </Section>
        <Section title="Boomerang mode (optional)">
            <div data-testid="how-to-play-boomerang" className="space-y-2">
                <p><span className="font-semibold text-gray-900">{BOOMERANG.oneLine}</span> The host turns it on in the lobby.</p>
                <p>{BOOMERANG.market} {BOOMERANG.marketWhy} {BOOMERANG.earlyPickers}</p>
                <ul className="list-disc pl-5 space-y-1">
                    <li>{BOOMERANG.oneMove}</li>
                    <li>{BOOMERANG.freezes} {BOOMERANG.freezesHow}</li>
                    <li>{BOOMERANG.noTakeBacks}</li>
                    <li>{BOOMERANG.finalWord} The way back ends on the first player, then the game is over.</li>
                </ul>
            </div>
        </Section>
        <Section title="On the table">
            <p>The gifts are on a table. Drag the table to look around. On your turn, select a gift. Then open it if it is wrapped, or steal it if it is open.</p>
            <p>You can pick up a wrapped gift and shake it before you choose.</p>
        </Section>
        <Section title="If a player is not there">
            <p>
                The host can move the player to the end of the order, or mark the player away. Then the other players
                have {Math.round(VOTE_MS / 1000)} seconds to vote on the move each time it is that player's turn. If a turn
                does not move for {minutes(ANYONE_CAN_NUDGE_MS)} minutes, any player can do this.
            </p>
            <p>Closed the tab or lost your connection? No need to dig up the link: go to {siteAddress()} on the same device. The start page shows your game with a Rejoin button, and you get your seat back.</p>
            <p>Your personal link signs you in on a different device. Do not share it. A person with your link can play as you.</p>
        </Section>
        <p>
            <a href="/" className="font-semibold text-festive-red hover:text-festive-red-dark underline underline-offset-2">Start a game</a>
            {" "}or try a round with bots from the start page.
        </p>
    </InfoPage>
);

export const AboutPage = () => (
    <InfoPage title="About">
        <p>
            White Elephant Jam is a free web game for a white elephant gift exchange. Your group plays it together,
            in the same room or apart. There are no accounts and no app to install. You only need a link.
        </p>
        {CREDITS.length > 0 && (
            <Section title="Who made it">
                <ul className="space-y-1" data-testid="about-credits">
                    {CREDITS.map(c => (
                        <li key={c.name}>
                            {c.url
                                ? <a href={c.url} className="font-semibold text-festive-red hover:text-festive-red-dark underline underline-offset-2">{c.name}</a>
                                : <span className="font-semibold text-gray-900">{c.name}</span>}
                            {" "}{c.role}
                        </li>
                    ))}
                </ul>
            </Section>
        )}
        <Section title="The code">
            <p>
                The code is on GitHub:{" "}
                <a href={REPO_URL} className="font-semibold text-festive-red hover:text-festive-red-dark underline underline-offset-2 break-all">github.com/yrenia-nelson/white-elephant-jam</a>.
                To report a problem or give an idea, open an issue there.
            </p>
            <p>The game runs on Cloudflare Workers. Each game has its own small server that keeps the game state.</p>
        </Section>
        <Section title="Amazon links">
            <p data-testid="amazon-associate">
                As an Amazon Associate I earn from qualifying purchases. When a gift has an Amazon link, the game adds
                its Amazon Associates tag to the link, so a purchase made after clicking it can earn a small commission.
                It costs you nothing extra.
            </p>
        </Section>
        <Section title="Your data">
            <p>
                The game keeps only what you type: player names, gift names and the game details. It does not keep emails or
                passwords. When nobody uses a game for 28 days, the game and its data are deleted. A practice game is deleted after
                1 day, and a game that ended is deleted after 2 hours.
            </p>
        </Section>
    </InfoPage>
);

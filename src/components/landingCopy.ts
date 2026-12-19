/**
 * The front page's words for people who haven't played yet (and for search engines): what it is, how a
 * game goes and the questions people ask. The page shows them under the form (LandingAbout), and the
 * build writes the same words, as plain HTML, into index.html's empty root (vite.config.ts), so a
 * crawler or link preview that doesn't run scripts still reads them. One copy, so the two never drift.
 * No markup in the strings: they're escaped on the way into index.html.
 */

/** The headline: what it is, in the words people search for. Its middle links to Wikipedia's page on the game. */
export const HEADLINE_PARTS = { before: 'The ', link: 'white elephant gift exchange', after: ', online.' } as const;
export const HEADLINE = HEADLINE_PARTS.before + HEADLINE_PARTS.link + HEADLINE_PARTS.after;
export const WIKIPEDIA_URL = 'https://en.wikipedia.org/wiki/White_elephant_gift_exchange';
/** Under it: what happens, and the game's other names. */
export const TAGLINE =
    'Share one link, everyone brings a gift, and you take turns round a table you can all see. Also known as Dirty Santa or a Yankee swap.';

export const STEPS_TITLE = 'How an online white elephant works';
export const STEPS_INTRO = "Everyone joins from their own phone or laptop. Nobody installs an app or makes an account: you type a name and you're in.";
export const STEPS: ReadonlyArray<{ title: string; text: string }> = [
    { title: 'Share one link', text: 'Create a game and send the invite to the group chat, the team channel or the family thread.' },
    { title: 'Everyone adds a gift', text: 'Paste a product link and pick a wrapping. The gift stays a secret until someone opens it.' },
    { title: 'Unwrap or steal', text: 'Take turns round a shared 3D table: open a new gift, or steal one somebody already opened.' },
];

export const FAQ_TITLE = 'Questions people ask';
export const FAQ: ReadonlyArray<{ q: string; a: string }> = [
    { q: 'Is this the same as Dirty Santa?', a: 'Yes. White elephant, Dirty Santa and Yankee swap are the same game: everyone brings a gift, and on your turn you open one or steal one.' },
    { q: 'Does it work for remote teams?', a: 'Yes. It was made for office parties over video calls: everyone plays on their own screen while you talk.' },
    { q: 'How many times can a gift be stolen?', a: 'The host picks, from once to five times. After that the gift is locked and stays with whoever has it.' },
    { q: 'How many people can play?', a: 'Two or more, and big office tables work too.' },
    { q: 'Can I just host?', a: 'Yes. Switch to hosting in the lobby and run the game without bringing a gift.' },
    { q: 'Can people watch without playing?', a: 'Anyone with the link can watch the table and every move.' },
];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The same words as plain HTML, for index.html's root (React replaces it when the page starts). */
export function staticLandingHtml(): string {
    return [
        '<main>',
        `<h1>${esc(HEADLINE_PARTS.before)}<a href="${WIKIPEDIA_URL}">${esc(HEADLINE_PARTS.link)}</a>${esc(HEADLINE_PARTS.after)}</h1>`,
        `<p>${esc(TAGLINE)}</p>`,
        `<h2>${esc(STEPS_TITLE)}</h2>`,
        `<p>${esc(STEPS_INTRO)}</p>`,
        '<ol>',
        ...STEPS.map(s => `<li><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></li>`),
        '</ol>',
        `<h2>${esc(FAQ_TITLE)}</h2>`,
        ...FAQ.map(f => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`),
        '</main>',
    ].join('');
}

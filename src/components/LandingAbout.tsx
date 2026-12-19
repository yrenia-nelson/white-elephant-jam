import { FAQ, FAQ_TITLE, STEPS, STEPS_INTRO, STEPS_TITLE } from './landingCopy';

/** Under the front page's form: how a game goes, and the questions people ask (the words: landingCopy.ts). */
export const LandingAbout = () => (
    <section aria-labelledby="how-it-works" data-testid="landing-about" className="relative z-10 mx-auto w-full max-w-6xl panel-solid mt-8">
        <h2 id="how-it-works" className="text-2xl sm:text-3xl font-extrabold text-festive-red-dark">{STEPS_TITLE}</h2>
        <p className="mt-2 max-w-2xl text-base sm:text-lg text-gray-700 leading-relaxed">{STEPS_INTRO}</p>
        <ol className="mt-6 grid gap-4 sm:grid-cols-3">
            {STEPS.map((s, i) => (
                <li key={s.title} className="rounded-2xl bg-cream p-5">
                    <span aria-hidden className="font-display text-3xl font-extrabold text-festive-red">{i + 1}</span>
                    <h3 className="mt-1 text-lg font-bold text-gray-900">{s.title}</h3>
                    <p className="mt-1 text-gray-700 leading-relaxed">{s.text}</p>
                </li>
            ))}
        </ol>
        <h2 className="mt-10 text-xl sm:text-2xl font-extrabold text-festive-red-dark">{FAQ_TITLE}</h2>
        <dl className="mt-4 grid gap-x-10 gap-y-5 sm:grid-cols-2">
            {FAQ.map(f => (
                <div key={f.q}>
                    <dt className="font-bold text-gray-900">{f.q}</dt>
                    <dd className="mt-1 text-gray-700 leading-relaxed">{f.a}</dd>
                </div>
            ))}
        </dl>
    </section>
);

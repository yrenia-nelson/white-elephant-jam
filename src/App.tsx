import { lazy, Suspense, useLayoutEffect } from 'react';
import { MotionConfig, motion } from 'framer-motion';
import { GameProvider, useGame } from './context/GameContext';
import { Landing } from './components/Landing';
import { Lobby } from './components/Lobby';
import { GameBoard } from './components/GameBoard';
import { SeatLinkDialog } from './components/SeatLinkDialog';
import { UpdateBanner } from './components/UpdateBanner';
import { WatchingBanner } from './components/WatchingBanner';
import { AboutPage, HowToPlayPage } from './components/InfoPages';
import { INFO_PATHS } from './components/infoPaths';
import { BuildStamp } from './components/BuildStamp';
import { ConfirmHost } from './components/ConfirmDialog';

// Dev test room: the dev server only (a production build leaves it out entirely).
const DevRoom = import.meta.env.DEV ? lazy(() => import('./dev/DevRoom')) : null;

const GameContainer = () => {
    const { gameState } = useGame();

    const screen = !gameState ? "landing" : gameState.status === "LOBBY" ? "lobby" : "game";
    const content = screen === "landing" ? <Landing /> : screen === "lobby" ? <Lobby /> : <GameBoard />;
    // A new screen starts at its top. Without this the page kept the old one's scroll: starting the
    // game from low down in a long lobby left the board scrolled past its header and turn order.
    useLayoutEffect(() => { window.scrollTo(0, 0); }, [screen]);

    // Each screen fades in when it appears. Opacity only: a transform here would turn every
    // fixed/sticky element on the page into one positioned relative to this wrapper. No exit
    // animation either, so the next screen never waits on the previous one.
    return (
        <motion.div
            key={screen}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.35, ease: "easeOut" }}
        >
            {content}
            <BuildStamp />
            <SeatLinkDialog />
            <WatchingBanner />
        </motion.div>
    );
};

function App() {
    // The info pages are plain pages: no game connection, so opening them never joins or changes a game.
    const path = window.location.pathname.replace(/\/+$/, '');
    if (DevRoom && path === '/dev') {
        return (
            <MotionConfig reducedMotion="user">
                <Suspense fallback={null}><DevRoom /></Suspense>
            </MotionConfig>
        );
    }
    if (path === INFO_PATHS.howToPlay || path === INFO_PATHS.about) {
        return (
            <MotionConfig reducedMotion="user">
                {path === INFO_PATHS.about ? <AboutPage /> : <HowToPlayPage />}
                <BuildStamp />
            </MotionConfig>
        );
    }
    return (
        // Honour the OS "reduce motion" setting for every Framer Motion animation in the app.
        <MotionConfig reducedMotion="user">
            <GameProvider>
                <UpdateBanner />
                <GameContainer />
                {/* Questions asked on the page (see askConfirm): outside the screens, so one survives a screen change. */}
                <ConfirmHost />
            </GameProvider>
        </MotionConfig>
    );
}

export default App;

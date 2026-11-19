import { MotionConfig, motion } from 'framer-motion';
import { GameProvider, useGame } from './context/GameContext';
import { Landing } from './components/Landing';
import { Lobby } from './components/Lobby';
import { GameBoard } from './components/GameBoard';
import { SeatLinkDialog } from './components/SeatLinkDialog';
import { UpdateBanner } from './components/UpdateBanner';

const GameContainer = () => {
    const { gameState } = useGame();

    const screen = !gameState ? "landing" : gameState.status === "LOBBY" ? "lobby" : "game";
    const content = screen === "landing" ? <Landing /> : screen === "lobby" ? <Lobby /> : <GameBoard />;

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
            <SeatLinkDialog />
        </motion.div>
    );
};

function App() {
    return (
        // Honour the OS "reduce motion" setting for every Framer Motion animation in the app.
        <MotionConfig reducedMotion="user">
            <GameProvider>
                <UpdateBanner />
                <GameContainer />
            </GameProvider>
        </MotionConfig>
    );
}

export default App;


import { GameProvider, useGame } from './context/GameContext';
import { Landing } from './components/Landing';
import { Lobby } from './components/Lobby';
import { GameBoard } from './components/GameBoard';

const GameContainer = () => {
    const { gameState, isConnected } = useGame();

    if (!isConnected || !gameState) {
        return <Landing />;
    }

    if (gameState.status === "LOBBY") {
        return <Lobby />;
    }

    if (
        gameState.status === "PLAYING" ||
        gameState.status === "FINAL_STEAL" ||
        gameState.status === "ENDED"
    ) {
        return <GameBoard />;
    }

    return <div>Unknown State</div>;
};

function App() {
    return (
        <GameProvider>
            <GameContainer />
        </GameProvider>
    );
}

export default App;

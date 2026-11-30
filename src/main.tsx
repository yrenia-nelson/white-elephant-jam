import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { canonicalUrl } from './canonicalHost'
import { getSeatToken } from './context/seatToken'

const moveTo = canonicalUrl(window.location.href, getSeatToken)
if (moveTo) {
    window.location.replace(moveTo)
} else {
    createRoot(document.getElementById('root')!).render(
        <StrictMode>
            <App />
        </StrictMode>,
    )
}

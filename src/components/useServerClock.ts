import { useEffect, useRef, useState } from 'react';

/** The server's clock (corrected for this device's clock skew), ticking once a second. */
export function useServerClock(serverNow: number | undefined): number | null {
    const skewRef = useRef(0);
    useEffect(() => {
        if (serverNow) skewRef.current = serverNow - Date.now();
    }, [serverNow]);
    const [clock, setClock] = useState<number | null>(null);
    useEffect(() => {
        const t = window.setInterval(() => setClock(Date.now() + skewRef.current), 1000);
        return () => window.clearInterval(t);
    }, []);
    return clock;
}

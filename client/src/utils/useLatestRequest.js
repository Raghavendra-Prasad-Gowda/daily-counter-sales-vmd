import { useCallback, useRef } from 'react';

/**
 * For a screen that refetches when a filter changes: answers can arrive out of order, and only the
 * newest request may update the screen. Call the returned function as a request starts; it gives back
 * `isLatest()`, which turns false once a newer request has started.
 */
export const useLatestRequest = () => {
    const latest = useRef(0);
    return useCallback(() => {
        const request = ++latest.current;
        return () => request === latest.current;
    }, []);
};

import { useState, useEffect, useRef } from 'react';
import api from '../api/axios';

/**
 * A report for the current filters. `requestKey` names them and a new one fetches again, cancelling the request in
 * flight; a `null` key fetches nothing. Loading lasts until the answer on screen is the one for this key (derived,
 * so the effect never sets state synchronously).
 */
export const useReport = (url, requestKey, onError) => {
    const [data, setData] = useState(null);
    const [loadedKey, setLoadedKey] = useState(null);
    const abortRef = useRef(null);
    const loading = requestKey !== null && loadedKey !== requestKey;

    useEffect(() => {
        if (requestKey === null) return;
        if (abortRef.current) abortRef.current.abort();
        const ctrl = new AbortController();
        abortRef.current = ctrl;

        api.get(url, { signal: ctrl.signal })
            .then(res => setData(res.data))
            .catch(err => {
                if (err.name !== 'CanceledError' && err.name !== 'AbortError') {
                    setData(null);
                    onError('Failed to load report.');
                }
            })
            .finally(() => { if (!ctrl.signal.aborted) setLoadedKey(requestKey); });

        return () => ctrl.abort();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch per filter change; onError is recreated each render
    }, [url, requestKey]);

    return { data, loading };
};

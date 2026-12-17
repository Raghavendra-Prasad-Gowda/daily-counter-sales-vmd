import { useEffect, useState } from 'react';
import { RefreshCw, Zap } from 'lucide-react';
import Notification from './components/Notification';

// This is a global variable to track the version of the app when it was first loaded
let initialAppVersion = null;

const VersionChecker = () => {
    const [newVersionAvailable, setNewVersionAvailable] = useState(false);
    const [isChecking, setIsChecking] = useState(false);

    const checkVersion = async () => {
        if (isChecking) return;
        setIsChecking(true);
        try {
            // Fetch index.html with a cache-buster to bypass any browser/CDN caching
            const response = await fetch(`/?t=${Date.now()}`, { cache: 'no-store' });
            const html = await response.text();

            // Look for the main JS bundle in the script tag
            // Vite build outputs: <script type="module" crossorigin src="/assets/index-HASH.js"></script>
            const match = html.match(/\/assets\/index-[a-zA-Z0-9]+\.js/);
            const currentVersion = match ? match[0] : null;

            if (!initialAppVersion) {
                initialAppVersion = currentVersion;
            } else if (currentVersion && currentVersion !== initialAppVersion) {
                setNewVersionAvailable(true);
            }
        } catch (error) {
            console.error('Version check failed:', error);
        } finally {
            setIsChecking(false);
        }
    };

    useEffect(() => {
        // Check immediately on mount
        checkVersion();

        // Check every 5 minutes
        const interval = setInterval(checkVersion, 5 * 60 * 1000);

        // Also check when the tab becomes visible again (user comes back to the app)
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                checkVersion();
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only: one interval and listener for the app's lifetime
    }, []);

    if (!newVersionAvailable) return null;

    return (
        <Notification
            type="warning"
            duration={0} // Don't auto-close
            message={
                <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                        <Zap className="w-5 h-5 text-amber-200" />
                        <span className="font-bold">New Update Available!</span>
                    </div>
                    <p className="text-xs font-medium opacity-90">
                        A new version of the app has been deployed. Please refresh to get the latest features and fixes.
                    </p>
                    <button
                        onClick={() => window.location.reload()}
                        className="mt-1 bg-white text-amber-600 px-4 py-1.5 rounded-lg text-xs font-bold shadow-sm hover:bg-amber-50 active:scale-95 transition-all flex items-center justify-center gap-2 w-fit"
                    >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Refresh Now
                    </button>
                </div>
            }
        />
    );
};

export default VersionChecker;

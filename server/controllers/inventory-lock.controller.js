const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const getLockStatus = async (req, res) => {
    try {
        const { date } = req.params;
        const lockDate = new Date(date);

        // Get current time in India timezone
        const now = new Date();
        const indiaTimeString = now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' });
        const indiaTime = new Date(indiaTimeString);
        const indiaHour = indiaTime.getHours();

        // Get today's date in India timezone
        const indiaTodayString = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const indiaToday = new Date(indiaTodayString);

        // Check if the requested date is before today
        const requestedDate = new Date(date);
        const isBeforeToday = requestedDate < indiaToday;

        // Auto-lock logic: If it's past 1 AM India time and the date is yesterday or earlier
        const shouldAutoLock = indiaHour >= 1 && isBeforeToday;

        let lock = await prisma.inventoryLock.findUnique({
            where: { date: lockDate }
        });

        // Auto-lock ONLY if no lock record exists (User never touched it)
        // This handles the "Admin forgot" case while respecting manual unlocks
        if (shouldAutoLock && !lock) {
            lock = await prisma.inventoryLock.upsert({
                where: { date: lockDate },
                update: {
                    is_locked: true,
                    locked_by: null, // System auto-lock
                    locked_at: new Date()
                },
                create: {
                    date: lockDate,
                    is_locked: true,
                    locked_by: null, // System auto-lock
                    locked_at: new Date()
                }
            });
        }

        // Check if date is past (after 11:59 PM) - DISABLED as per user request
        // const now = new Date();
        // const endOfDay = new Date(lockDate);
        // endOfDay.setHours(23, 59, 59, 999);
        // const isPastDeadline = now > endOfDay;
        const isPastDeadline = false;

        res.status(200).json({
            is_locked: lock?.is_locked || false,
            locked_by: lock?.locked_by,
            locked_at: lock?.locked_at,
            is_past_deadline: isPastDeadline,
            can_edit: !lock?.is_locked // Strict locking: nobody can edit if locked
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const lockInventory = async (req, res) => {
    try {
        const { date } = req.params;
        const lockDate = new Date(date);
        const userId = req.userId;

        const lock = await prisma.inventoryLock.upsert({
            where: { date: lockDate },
            update: {
                is_locked: true,
                locked_by: userId,
                locked_at: new Date()
            },
            create: {
                date: lockDate,
                is_locked: true,
                locked_by: userId,
                locked_at: new Date()
            }
        });

        res.status(200).json(lock);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const unlockInventory = async (req, res) => {
    try {
        const { date } = req.params;
        const lockDate = new Date(date);

        const lock = await prisma.inventoryLock.upsert({
            where: { date: lockDate },
            update: {
                is_locked: false,
                locked_by: null,
                locked_at: null
            },
            create: {
                date: lockDate,
                is_locked: false
            }
        });

        res.status(200).json(lock);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getLockStatus,
    lockInventory,
    unlockInventory
};

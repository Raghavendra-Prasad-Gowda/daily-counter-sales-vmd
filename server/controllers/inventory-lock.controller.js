const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const getLockStatus = async (req, res) => {
    try {
        const { date } = req.params;
        const lockDate = new Date(date);

        const lock = await prisma.inventoryLock.findUnique({
            where: { date: lockDate }
        });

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
            can_edit: req.user.roles === 'admin' || !lock?.is_locked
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

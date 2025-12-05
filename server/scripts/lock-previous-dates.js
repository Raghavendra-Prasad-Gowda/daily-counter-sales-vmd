const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function lockPreviousDates() {
    try {
        console.log('Starting to lock previous dates...');

        // Get current time in India timezone
        const now = new Date();
        const indiaTimeString = now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' });
        const indiaTime = new Date(indiaTimeString);
        const indiaHour = indiaTime.getHours();

        console.log(`Current India time: ${indiaTimeString}`);
        console.log(`Current India hour: ${indiaHour}`);

        // Get today's date in India timezone
        const indiaTodayString = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const indiaToday = new Date(indiaTodayString);

        console.log(`Today's date in India: ${indiaTodayString}`);

        // Check if it's past 1 AM
        if (indiaHour < 1) {
            console.log('It is before 1 AM India time. Auto-lock will not apply yet.');
            console.log('Only dates before yesterday will be locked.');
        }

        // Get all inventory entries to find dates that need locking
        const inventoryDates = await prisma.dailyInventory.findMany({
            select: {
                date: true
            },
            distinct: ['date']
        });

        console.log(`Found ${inventoryDates.length} unique dates with inventory entries`);

        let lockedCount = 0;
        let alreadyLockedCount = 0;

        for (const entry of inventoryDates) {
            const entryDate = new Date(entry.date);
            const isBeforeToday = entryDate < indiaToday;

            // Lock if date is before today (and it's past 1 AM, or if it's before yesterday)
            const shouldLock = isBeforeToday && indiaHour >= 1;

            if (shouldLock) {
                const existingLock = await prisma.inventoryLock.findUnique({
                    where: { date: entryDate }
                });

                if (existingLock && existingLock.is_locked) {
                    console.log(`Date ${entry.date.toISOString().split('T')[0]} is already locked`);
                    alreadyLockedCount++;
                } else {
                    await prisma.inventoryLock.upsert({
                        where: { date: entryDate },
                        update: {
                            is_locked: true,
                            locked_by: null, // System auto-lock
                            locked_at: new Date()
                        },
                        create: {
                            date: entryDate,
                            is_locked: true,
                            locked_by: null, // System auto-lock
                            locked_at: new Date()
                        }
                    });
                    console.log(`Locked date: ${entry.date.toISOString().split('T')[0]}`);
                    lockedCount++;
                }
            }
        }

        console.log('\n=== Summary ===');
        console.log(`Total dates processed: ${inventoryDates.length}`);
        console.log(`Newly locked: ${lockedCount}`);
        console.log(`Already locked: ${alreadyLockedCount}`);
        console.log(`Unlocked (today or future): ${inventoryDates.length - lockedCount - alreadyLockedCount}`);

    } catch (error) {
        console.error('Error locking previous dates:', error);
        process.exit(1);
    } finally {
        await prisma.$disconnect();
    }
}

lockPreviousDates();

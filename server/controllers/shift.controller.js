const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');

const getShifts = asyncHandler(async (req, res) => {
    const shifts = await prisma.shift.findMany({
        orderBy: { display_order: 'asc' }
    });
    res.status(200).json(shifts);
});

module.exports = { getShifts };

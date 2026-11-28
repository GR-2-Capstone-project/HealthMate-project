// node-cron runs a function again and again on a timetable.
const cron = require('node-cron');

const Reminder = require('../models/Reminder');
const { sendPushToUser } = require('../utils/pushSender');

// If the server was off for a while, we do not want to send old reminders
// late. Anything more than 15 minutes overdue is marked 'failed' instead.
const GRACE_MINUTES = 15;

// The most reminders we handle in one run.
const BATCH_SIZE = 100;

// A simple flag. If one run is still busy when the next minute arrives,
// the new run skips itself so the two do not overlap.
let isRunning = false;


// Handle ONE due reminder: claim it, send it, record the result.
const handleReminder = async (reminder) => {
  // STEP A: claim the reminder.
  // We change 'pending' to 'sent' in one atomic database operation.
  // If two runs (or two servers) try at once, only one gets a result back;
  // the other gets null and stops. This prevents duplicate notifications.
  const claimed = await Reminder.findOneAndUpdate(
    { _id: reminder._id, notificationStatus: 'pending' },
    { $set: { notificationStatus: 'sent' } }
  );

  if (!claimed) {
    return; // someone else already took it
  }

  // STEP B: make sure the reminder still makes sense.
  // populate() in the main function already loaded the schedule and medication.
  const schedule = reminder.scheduleId;
  const medication = schedule?.medicationId;

  if (
    !schedule ||
    !medication ||
    schedule.status !== 'active' ||
    schedule.remindersEnabled === false ||
    schedule.deletedAt
  ) {
    await Reminder.updateOne(
      { _id: reminder._id },
      { $set: { notificationStatus: 'cancelled' } }
    );
    return;
  }

  // STEP C: send the push notification.
  try {
    const delivered = await sendPushToUser(medication.userId, {
      title: 'Time for your medication',
      body: `${medication.medicationName} - ${medication.dosageDetails}`,
      data: { scheduleId: schedule._id, reminderId: reminder._id }
    });

    // STEP D: record the result.
    // If no device accepted it (no devices, or all failed), mark it 'failed'.
    if (delivered === 0) {
      await Reminder.updateOne(
        { _id: reminder._id },
        { $set: { notificationStatus: 'failed' } }
      );
    }
  } catch (error) {
    console.error('Reminder send error:', error.message);

    await Reminder.updateOne(
      { _id: reminder._id },
      { $set: { notificationStatus: 'failed' } }
    );
  }
};


// One full pass: find everything that is due and handle it.
const processDueReminders = async () => {
  // Skip if the previous run has not finished.
  if (isRunning) {
    return;
  }

  isRunning = true;

  try {
    const now = new Date();

    // The earliest reminder time we are still willing to send.
    const oldestAllowed = new Date(now.getTime() - GRACE_MINUTES * 60 * 1000);

    // Reminders that are too old: mark them 'failed' without sending.
    await Reminder.updateMany(
      { notificationStatus: 'pending', reminderTime: { $lt: oldestAllowed } },
      { $set: { notificationStatus: 'failed' } }
    );

    // Reminders that are due: time has arrived, but not too long ago.
    const dueReminders = await Reminder.find({
      notificationStatus: 'pending',
      reminderTime: { $gte: oldestAllowed, $lte: now }
    })
      .sort({ reminderTime: 1 }) // oldest first
      .limit(BATCH_SIZE)
      .populate({
        path: 'scheduleId',
        populate: {
          path: 'medicationId',
          select: 'userId medicationName dosageDetails'
        }
      });

    // Handle them one after another.
    for (const reminder of dueReminders) {
      await handleReminder(reminder);
    }

  } catch (error) {
    console.error('Reminder job error:', error.message);

  } finally {
    // Always release the flag, even after an error.
    isRunning = false;
  }
};


// Call this once when the server starts.
const startReminderJob = () => {
  // '* * * * *' means "every minute".
  cron.schedule('* * * * *', processDueReminders);

  console.log('Reminder job started: checking for due reminders every minute');
};

module.exports = {
  startReminderJob
};

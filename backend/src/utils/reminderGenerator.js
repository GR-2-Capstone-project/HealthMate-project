// "DateTime" is Luxon's tool for working with dates and times.
const { DateTime } = require('luxon');

const Reminder = require('../models/Reminder');

// A schedule can have no end date (it could run forever), so we cannot
// create reminders "forever". We create the next 30 days only.
const REMINDER_WINDOW_DAYS = 30;


// STEP 1: work out WHEN the reminders should fire.
// This function only does maths with dates. It does NOT touch the database.
// schedule = the saved schedule, timeZone = the user's zone, e.g. "Africa/Lagos"
const buildReminderTimes = (schedule, timeZone) => {
  // The current moment, expressed in the user's time zone.
  const now = DateTime.now().setZone(timeZone);

  // The last moment we are allowed to create a reminder for (30 days from now).
  const windowEnd = now.plus({ days: REMINDER_WINDOW_DAYS });

  // startDate is saved as a Date. A value like "2026-12-01" is stored as
  // midnight UTC. We read it in UTC to get the calendar day (Dec 1), then
  // say "Dec 1 in the USER's zone". keepLocalTime keeps the day the same
  // instead of shifting it by the zone difference.
  const firstDay = DateTime.fromJSDate(schedule.startDate, { zone: 'utc' })
    .setZone(timeZone, { keepLocalTime: true })
    .startOf('day');

  // Same idea for endDate. If there is no endDate, we use the 30-day limit.
  // endOf('day') makes the end date inclusive (reminders on that day count).
  let lastMoment = windowEnd;

  if (schedule.endDate) {
    const endOfSchedule = DateTime.fromJSDate(schedule.endDate, { zone: 'utc' })
      .setZone(timeZone, { keepLocalTime: true })
      .endOf('day');

    // Use whichever comes first: the schedule's end or our 30-day limit.
    lastMoment = endOfSchedule < windowEnd ? endOfSchedule : windowEnd;
  }

  // This array will collect every reminder time we find.
  const times = [];

  // "day" starts at the first day and moves forward one day at a time.
  let day = firstDay;

  while (day <= lastMoment) {
    // For each day, go through every time the user chose, e.g. ["08:00", "20:00"].
    for (const time of schedule.scheduledTimes) {
      // "08:00" -> hour = 8, minute = 0
      const [hour, minute] = time.split(':').map(Number);

      // Take this day and set the clock to that hour and minute.
      const reminderMoment = day.set({ hour, minute, second: 0, millisecond: 0 });

      // Keep it only if it is still in the future and inside our limit.
      // (No point creating a reminder for 8am if it is already 3pm.)
      if (reminderMoment > now && reminderMoment <= lastMoment) {
        // Convert Luxon's format back to a normal JavaScript Date,
        // which is what MongoDB and our Reminder model expect.
        times.push(reminderMoment.toJSDate());
      }
    }

    // Move on to the next day.
    day = day.plus({ days: 1 });
  }

  return times;
};


// STEP 2: turn those times into Reminder documents in the database.
// This is the only function the controllers need to call.
const createRemindersForSchedule = async (schedule, timeZone) => {
  // Do nothing if the schedule should not send reminders.
  // Returning [] ("no reminders") keeps the callers simple.
  if (
    schedule.status !== 'active' ||
    schedule.remindersEnabled === false ||
    schedule.deletedAt
  ) {
    return [];
  }

  // Get the list of times from Step 1.
  const times = buildReminderTimes(schedule, timeZone);

  // If there are none (for example the schedule already ended), stop here.
  // insertMany would throw an error if we gave it an empty list.
  if (times.length === 0) {
    return [];
  }

  // Build one plain object per reminder.
  // notificationStatus is not written: the model defaults it to 'pending'.
  const reminders = times.map((reminderTime) => ({
    scheduleId: schedule._id,
    reminderTime
  }));

  // Save them all in ONE database call (faster than saving one by one).
  return Reminder.insertMany(reminders);
};

module.exports = {
  createRemindersForSchedule
};
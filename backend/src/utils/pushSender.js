// web-push is a library that knows how to talk to the browsers' push services.
const webpush = require('web-push');

const PushSubscription = require('../models/PushSubscription');

// Read the three settings we need from the environment (.env file).
const { VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = process.env;

// Stop early with a clear message if one of them is missing.
if (!VAPID_SUBJECT || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
  throw new Error(
    'VAPID_SUBJECT, VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be set in the environment'
  );
}

// Tell web-push who we are. The push services use these keys to confirm
// that notifications really come from our server.
webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

// How long (in seconds) a push service may hold a message if the device is
// offline. After this the message is dropped, so nobody gets a medication
// reminder hours late.
const PUSH_TTL_SECONDS = 15 * 60;


// Send one notification to every device the user has registered.
// Returns how many devices accepted it (0 means nothing was delivered).
const sendPushToUser = async (userId, payload) => {
  // Find all saved devices for this user.
  const subscriptions = await PushSubscription.find({ userId });

  // No devices means nothing to send.
  if (subscriptions.length === 0) {
    return 0;
  }

  // Push messages travel as text, so we convert our object to a JSON string.
  const message = JSON.stringify(payload);

  // Send to all devices at the same time.
  // allSettled waits for every send to finish and never throws, even if
  // some of them fail. We get a result for each one.
  const results = await Promise.allSettled(
    subscriptions.map((subscription) =>
      webpush.sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: {
            p256dh: subscription.keys.p256dh,
            auth: subscription.keys.auth
          }
        },
        message,
        { TTL: PUSH_TTL_SECONDS }
      )
    )
  );

  let delivered = 0;       // counts successful sends
  const deadDeviceIds = []; // devices that no longer exist

  // Look at each result. results[i] belongs to subscriptions[i].
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      delivered += 1;
      return;
    }

    // 404 or 410 means the browser removed this subscription
    // (the user blocked notifications or cleared site data).
    // We delete it so we stop trying.
    const statusCode = result.reason?.statusCode;

    if (statusCode === 404 || statusCode === 410) {
      deadDeviceIds.push(subscriptions[index]._id);
    } else {
      console.error('Push send failed:', result.reason?.message);
    }
  });

  // Clean up the dead devices in a single database call.
  if (deadDeviceIds.length > 0) {
    await PushSubscription.deleteMany({ _id: { $in: deadDeviceIds } });
  }

  return delivered;
};

module.exports = {
  sendPushToUser
};

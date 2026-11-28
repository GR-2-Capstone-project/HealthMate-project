const PushSubscription = require('../models/PushSubscription');

const {
  subscribeSchema,
  unsubscribeSchema
} = require('../schemas/push_schemas');


// GET THE PUBLIC KEY
// The browser needs our public VAPID key to create a subscription.
// The public key is safe to share. The private key must never leave the server.
const getPublicKey = (req, res) => {
  return res.status(200).json({
    status: 'success',
    data: { publicKey: process.env.VAPID_PUBLIC_KEY }
  });
};


// SAVE A DEVICE SUBSCRIPTION
const subscribe = async (req, res) => {
  try {
    // requireAuth already ran, so req.user exists. We take the user's id from it.
    const userId = req.user._id;

    // Check the request body against our rules.
    const { error, value } = subscribeSchema.validate(req.body, {
      abortEarly: false // collect every problem, not only the first
    });

    // If something is wrong, answer 400 (bad request) and list the problems.
    if (error) {
      return res.status(400).json({
        status: 'error',
        message: 'Push subscription validation failed',
        errors: error.details.map(detail => detail.message)
      });
    }

    // "Upsert" means: update the record if it exists, otherwise create it.
    // We search by endpoint. If this device was saved before (even under
    // another user on a shared browser), it now belongs to the current user.
    await PushSubscription.findOneAndUpdate(
      { endpoint: value.endpoint },
      { $set: { userId, endpoint: value.endpoint, keys: value.keys } },
      { upsert: true, returnDocument: 'after', runValidators: true }
    );

    // 201 means "created".
    return res.status(201).json({
      status: 'success',
      message: 'Push notifications enabled for this device'
    });

  } catch (error) {
    console.error('Subscribe error:', error.message);

    return res.status(500).json({
      status: 'error',
      message: 'Unable to enable push notifications'
    });
  }
};


// REMOVE A DEVICE SUBSCRIPTION
const unsubscribe = async (req, res) => {
  try {
    const userId = req.user._id;

    const { error, value } = unsubscribeSchema.validate(req.body);

    if (error) {
      return res.status(400).json({
        status: 'error',
        message: 'Push unsubscribe validation failed',
        errors: error.details.map(detail => detail.message)
      });
    }

    // Delete only if the device belongs to the logged-in user.
    await PushSubscription.deleteOne({ endpoint: value.endpoint, userId });

    return res.status(200).json({
      status: 'success',
      message: 'Push notifications disabled for this device'
    });

  } catch (error) {
    console.error('Unsubscribe error:', error.message);

    return res.status(500).json({
      status: 'error',
      message: 'Unable to disable push notifications'
    });
  }
};


module.exports = {
  getPublicKey,
  subscribe,
  unsubscribe
};

// Mongoose is the tool that lets us describe and talk to MongoDB.
const mongoose = require('mongoose');

// A "schema" is a blueprint. It lists what every saved document must look like.
const pushSubscriptionSchema = new mongoose.Schema(
  {
    // Which user this device belongs to.
    // One user can have several devices (phone, laptop), so one user
    // can own many subscriptions.
    userId: {
      type: mongoose.Schema.Types.ObjectId, // a MongoDB id
      ref: 'User',                          // it points to a document in the User model
      required: [true, 'A user reference is required'],
      index: true                           // makes "find all devices of this user" fast
    },

    // The address of the browser's push service for this one device.
    // To notify the device, we send our message to this address.
    // unique: true means the same device can never be saved twice.
    endpoint: {
      type: String,
      required: [true, 'Push endpoint is required'],
      unique: true
    },

    // Two values the browser gives us. We use them to encrypt each message
    // so that only this device is able to read it.
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true }
    }
  },
  {
    // Mongoose adds createdAt and updatedAt fields for us.
    timestamps: true
  }
);

// Create the model from the blueprint and export it so other files can use it.
module.exports = mongoose.model('PushSubscription', pushSubscriptionSchema);

// Joi checks that incoming data has the shape we expect.
const Joi = require('joi');

// The browser sends us an object that looks like this:
// { endpoint: "https://...", expirationTime: null, keys: { p256dh: "...", auth: "..." } }
const subscribeSchema = Joi.object({
  // The device address must be present and must be a valid web address.
  endpoint: Joi.string().uri().required(),

  // The two encryption values must both be present.
  keys: Joi.object({
    p256dh: Joi.string().required(),
    auth: Joi.string().required()
  }).required(),

  // Browsers also send expirationTime. We do not need it, so we allow it
  // and then strip() removes it from the validated result.
  expirationTime: Joi.any().strip()
}).unknown(false); // reject any other unexpected field

// To unsubscribe, the client only has to tell us which device (endpoint).
const unsubscribeSchema = Joi.object({
  endpoint: Joi.string().uri().required()
}).unknown(false);

module.exports = {
  subscribeSchema,
  unsubscribeSchema
};

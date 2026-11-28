const express = require('express');

const {
  getPublicKey,
  subscribe,
  unsubscribe
} = require('../controllers/pushController');

// Same pattern as your other route files: a function that builds and returns a router.
const createPushRoutes = () => {
  const router = express.Router();

  // The browser asks for our public key before subscribing
  router.get('/push/public-key', getPublicKey);

  // Save this device so we can send it notifications
  router.post('/push/subscribe', subscribe);

  // Remove this device
  router.post('/push/unsubscribe', unsubscribe);

  return router;
};

module.exports = createPushRoutes;

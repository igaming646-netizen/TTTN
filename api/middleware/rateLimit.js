const rateLimit = require('express-rate-limit');

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Thử lại quá nhiều lần, vui lòng thử lại sau ít phút' },
});

const orderLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Bạn đặt hàng quá nhanh, vui lòng thử lại sau ít phút' },
});

module.exports = { authLimiter, orderLimiter };
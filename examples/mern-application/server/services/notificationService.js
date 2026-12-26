const nodemailer = require('nodemailer');
// Deliberate problem: orderService also requires this file, which makes a cycle.
const orderService = require('./orderService');

const transport = nodemailer.createTransport(process.env.SMTP_URL);

async function orderPlaced(user, order) {
  await transport.sendMail({ to: user.email, subject: `Order ${order._id}`, text: 'Thanks for your order.' });
}

async function resend(user, orderId) {
  return orderPlaced(user, await orderService.get(orderId));
}

module.exports = { orderPlaced, resend };

const Stripe = require('stripe');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

async function charge(user, amount) {
  return stripe.paymentIntents.create({ amount, currency: 'usd', receipt_email: user.email });
}

module.exports = { charge };

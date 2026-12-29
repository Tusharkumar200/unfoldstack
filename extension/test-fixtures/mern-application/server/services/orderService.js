const Order = require('../models/Order');
const Product = require('../models/Product');
const paymentService = require('./paymentService');
const notificationService = require('./notificationService');

async function place(user, items) {
  const products = await Product.find({ _id: { $in: items.map((i) => i.product) } });
  const total = products.reduce((sum, p) => sum + p.price, 0);
  const payment = await paymentService.charge(user, total);
  const order = await Order.create({ user: user._id, items, total, paymentId: payment.id });
  await notificationService.orderPlaced(user, order);
  return order;
}

const get = (id) => Order.findById(id).populate('user');

module.exports = { place, get };

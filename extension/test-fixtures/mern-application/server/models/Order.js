const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  items: [{ product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' }, quantity: Number }],
  featured: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
  total: { type: Number, required: true },
  paymentId: String,
});

module.exports = mongoose.model('Order', orderSchema);

const orderService = require('../services/orderService');

const createOrder = async (req, res) => {
  const order = await orderService.place(req.user, req.body.items);
  res.status(201).json(order);
};

const getOrder = async (req, res) => {
  res.json(await orderService.get(req.params.id));
};

module.exports = { createOrder, getOrder };

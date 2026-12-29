// Deliberate problem: this controller queries the database itself.
const Product = require('../models/Product');

exports.list = async (req, res) => {
  res.json(await Product.find());
};

exports.show = async (req, res) => {
  res.json(await Product.findById(req.params.id));
};

exports.create = async (req, res) => {
  res.status(201).json(await Product.create(req.body));
};

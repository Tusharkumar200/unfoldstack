const authService = require('../services/authService');

exports.login = async (req, res) => {
  const token = await authService.login(req.body.email, req.body.password);
  res.json({ token });
};

exports.register = async (req, res) => {
  const user = await authService.register(req.body);
  res.status(201).json(user);
};

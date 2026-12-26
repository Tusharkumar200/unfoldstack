const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

async function login(email, password) {
  const user = await User.findOne({ email });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new Error('Wrong email or password');
  return issueToken(user);
}

async function register({ email, password, name }) {
  const passwordHash = await bcrypt.hash(password, 12);
  return User.create({ email, name, passwordHash });
}

function issueToken(user) {
  return jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1d' });
}

module.exports = { login, register };

require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');

const User = require('./models/User');
const protect = require('./middleware/protect');

const app = express();
app.use(express.json({ limit: '10kb' }));

mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log('Connected to MongoDB!'))
  .catch((err) => console.log('Connection error:', err));

const catchAsync = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
const isStr = (v) => typeof v === 'string';

const MAX_ATTEMPTS = Number(process.env.MAX_ATTEMPTS) || 5;
const LOCK_MINUTES = Number(process.env.LOCK_MINUTES) || 15;
const VERIFY_HOURS = 24;


function setVerifyToken(user) {
  const token = crypto.randomBytes(32).toString('hex');
  user.emailVerifyTokenHash = sha256(token);
  user.emailVerifyExpires = Date.now() + VERIFY_HOURS * 60 * 60 * 1000;
  return token;
}


function printVerifyLink(token) {
  console.log('\n=== VERIFY LINK (email simulate) ===');
  console.log(`http://localhost:${process.env.PORT}/auth/verify-email/${token}`);
  console.log('====================================\n');
}

const resendLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  message: { success: false, error: 'Too many requests. Try again later.' }
});


app.post('/auth/signup', catchAsync(async (req, res) => {
  const { name, email, password } = req.body;

  if (![name, email, password].every(isStr) || password.length < 6) {
    return res.status(400).json({ success: false, error: 'name, email, password (min 6 chars) are required' });
  }

  const cleanEmail = email.trim().toLowerCase();
  if (await User.findOne({ email: cleanEmail })) {
    return res.status(409).json({ success: false, error: 'Email already registered' });
  }

  const user = new User({
    name,
    email: cleanEmail,
    password: await bcrypt.hash(password, 10)
  });
  const token = setVerifyToken(user);
  await user.save();

  printVerifyLink(token);
  res.status(201).json({ success: true, message: 'Registered. Please verify your email.' });
}));


app.get('/auth/verify-email/:token', catchAsync(async (req, res) => {
  const user = await User.findOne({
    emailVerifyTokenHash: sha256(req.params.token),
    emailVerifyExpires: { $gt: Date.now() }
  });

  if (!user) {
    return res.status(400).json({ success: false, error: 'Link is invalid or has expired' });
  }

  user.isEmailVerified = true;
  user.emailVerifyTokenHash = undefined;   
  user.emailVerifyExpires = undefined;
  await user.save();

  res.status(200).json({ success: true, message: 'Email verified. You can log in now.' });
}));


app.post('/auth/resend-verification', resendLimiter, catchAsync(async (req, res) => {
  const { email } = req.body;

  if (!isStr(email)) {
    return res.status(400).json({ success: false, error: 'email required' });
  }

  const user = await User.findOne({ email: email.trim().toLowerCase() });


  if (user && !user.isEmailVerified) {
    const token = setVerifyToken(user);      
    await user.save();
    printVerifyLink(token);
  }


  res.status(200).json({
    success: true,
    message: 'If that email needs verification, a new link has been sent.'
  });
}));


app.post('/auth/login', catchAsync(async (req, res) => {
  const { email, password } = req.body;

  if (!isStr(email) || !isStr(password)) {
    return res.status(400).json({ success: false, error: 'email and password required' });
  }

  const user = await User.findOne({ email: email.trim().toLowerCase() });

  if (user && user.lockUntil && user.lockUntil > Date.now()) {
    return res.status(429).json({ success: false, error: 'Account temporarily locked. Try again later.' });
  }

  const ok = user && (await bcrypt.compare(password, user.password));

  if (!ok) {
    if (user) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= MAX_ATTEMPTS) {
        user.lockUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000);
        user.failedLoginAttempts = 0;        
      }
      await user.save();
    }
    return res.status(401).json({ success: false, error: 'Invalid email or password' });
  }


  if (!user.isEmailVerified) {
    return res.status(403).json({ success: false, error: 'Please verify your email first' });
  }

  if (user.failedLoginAttempts > 0 || user.lockUntil) {
    user.failedLoginAttempts = 0;
    user.lockUntil = undefined;
    await user.save();
  }

  const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  res.status(200).json({ success: true, token });
}));

app.get('/users/me', protect, catchAsync(async (req, res) => {
  const user = await User.findById(req.user.id).select('-password');
  res.status(200).json({ success: true, data: user });
}));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.statusCode || 500).json({ success: false, error: 'Something went wrong' });
});

app.listen(process.env.PORT, () => {
  console.log(`Server running on http://localhost:${process.env.PORT}`);
});
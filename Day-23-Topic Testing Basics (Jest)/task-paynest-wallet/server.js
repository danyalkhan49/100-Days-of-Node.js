require('dotenv').config();
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const express = require('express');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const User = require('./models/User');
const protect = require('./middleware/protect');

const app = express();
app.use(express.json({ limit: '10kb' }));

if (process.env.MONGO_URI) {
    mongoose.connect(process.env.MONGO_URI)
        .then(() => console.log('mongoose connected successfully'))
        .catch(() => console.log('server error'));
}

function catchAsync(fn) {
    return (req, res, next) => {
        Promise.resolve(fn(req, res, next)).catch(next);
    };
}

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
const isStr = (v) => typeof v === 'string';
const OTP_MINUTES = 10;

function getOtpHash(user) {
    return user.otpHash || user.optHash;
}

function setOtpHash(user, value) {
    user.otpHash = value;
    user.optHash = value;
}

app.post('/auth/register', catchAsync(async (req, res) => {
    const { name, email, password } = req.body || {};
    if (![name, email, password].every(isStr) || password.length < 6) {
        return res.status(400).json({
            success: false,
            err: 'name, email, password (min 6 chars) are required'
        });
    }

    const cleanEmail = email.trim().toLowerNull ? email.trim().toLowerCase() : email.trim().toLowerCase();
    if (await User.findOne({ email: cleanEmail })) {
        return res.status(409).json({
            success: false,
            err: 'Email already registered'
        });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const otp = crypto.randomInt(100000, 1000000).toString();
    const now = Date.now();

    const user = new User({
        name,
        email: cleanEmail,
        password: hashedPassword,
        otpHash: sha256(otp),
        optHash: sha256(otp),
        otpExpires: now + OTP_MINUTES * 60 * 1000,
        otpSentAt: now
    });
    await user.save();
    console.log('Registration OTP:', otp);

    return res.status(201).json({
        success: true,
        message: 'Registered. Enter the OTP sent to your email.'
    });
}));

app.post('/auth/verify-otp', catchAsync(async (req, res) => {
    const { email, otp } = req.body || {};
    if (![email, otp].every(isStr)) {
        return res.status(400).json({
            success: false,
            err: 'email and otp are required'
        });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() })
        .select('+otpHash +optHash +otpExpires +otpAttempts');

    const storedHash = user && getOtpHash(user);
    if (!user || user.isVerified || !storedHash) {
        return res.status(400).json({
            success: false,
            err: 'Invalid or expired code'
        });
    }

    if (!user.otpExpires || user.otpExpires <= Date.now()) {
        return res.status(400).json({
            success: false,
            err: 'Invalid or expired code'
        });
    }

    if (sha256(otp) !== storedHash) {
        user.otpAttempts = (user.otpAttempts || 0) + 1;
        if (user.otpAttempts >= 3) {
            setOtpHash(user, undefined);
            user.otpExpires = undefined;
        }
        await user.save();
        return res.status(400).json({
            success: false,
            err: 'Invalid or expired code'
        });
    }

    user.isVerified = true;
    user.balance = (user.balance || 0) + 500;
    setOtpHash(user, undefined);
    user.otpExpires = undefined;
    user.otpAttempts = 0;
    await user.save();

    return res.status(200).json({
        success: true,
        message: 'Verified. Rs. 500 welcome bonus added.'
    });
}));

app.post('/auth/resend-otp', catchAsync(async (req, res) => {
    const { email } = req.body || {};
    if (!isStr(email)) {
        return res.status(400).json({
            success: false,
            err: 'email is required'
        });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() })
        .select('+otpSentAt +otpHash +optHash');

    if (user && !user.isVerified) {
        const now = Date.now();
        if (user.otpSentAt && now - user.otpSentAt < 60 * 1000) {
            return res.status(429).json({
                success: false,
                err: 'Wait before requesting another code'
            });
        }

        const otp = crypto.randomInt(100000, 1000000).toString();
        setOtpHash(user, sha256(otp));
        user.otpExpires = now + OTP_MINUTES * 60 * 1000;
        user.otpSentAt = now;
        user.otpAttempts = 0;
        await user.save();
        console.log('Registration OTP:', otp);
    }

    return res.status(200).json({
        success: true,
        message: 'If that account needs verification, a new code has been sent.'
    });
}));

app.post('/auth/login', catchAsync(async (req, res) => {
    const { email, password } = req.body || {};
    if (!isStr(email) || !isStr(password)) {
        return res.status(400).json({
            success: false,
            err: 'email and password are required'
        });
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: cleanEmail })
        .select('+failedLoginAttempts +lockUntil');

    if (user && user.lockUntil && user.lockUntil > Date.now()) {
        return res.status(429).json({
            success: false,
            err: 'Account temporarily locked'
        });
    }

    const isMatch = user && await bcrypt.compare(password, user.password);
    if (!isMatch) {
        if (user) {
            user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
            if (user.failedLoginAttempts >= 3) {
                user.lockUntil = Date.now() + 15 * 60 * 1000;
                user.failedLoginAttempts = 0;
            }
            await user.save();
        }
        return res.status(401).json({
            success: false,
            err: 'Invalid email or password'
        });
    }

    if (!user.isVerified) {
        return res.status(403).json({
            success: false,
            err: 'Please verify your account first'
        });
    }

    user.failedLoginAttempts = 0;
    user.lockUntil = undefined;
    await user.save();

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
        expiresIn: '1h'
    });
    return res.status(200).json({ success: true, token });
}));

app.get('/wallet', protect, catchAsync(async (req, res) => {
    const user = await User.findById(req.user.id).select('name balance');

    if (!user) {
        return res.status(404).json({
            success: false,
            err: 'User not found'
        });
    }

    return res.status(200).json({
        success: true,
        data: {
            name: user.name,
            balance: user.balance
        }
    });
}));

app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ success: false, err: 'Server error' });
});

if (require.main === module) {
    const port = process.env.PORT || 3000;
    app.listen(port, () => console.log(`Server running on port http://localhost:${port}`));
}

module.exports = app;

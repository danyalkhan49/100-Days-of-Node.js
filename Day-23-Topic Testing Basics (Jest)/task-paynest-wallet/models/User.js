const mongoose = require('mongoose');
const UserSchema = new mongoose.Schema({
    name:{
        type: String,
        required: true
    },
    email:{
        type: String,
        required: true,
        unique: true
    },
    password:{
        type: String,
        required: true

    },
    isVerified:{
        type: Boolean,
        default: false
    },
    balance:{
        type: Number,
        default: 0

    },
    optHash:{
        type: String,
        select: false
    },
    otpAttempts:{
        type: Number,
        default: 0,
        select: false
    },
    otpExpires:{
        type: Date,
        select: false
    },
    otpSentAt:{
        type: Date,
        select: false
    },
    failedLoginAttempts:{
        type: Number,
        default: 0
    },
    lockUntil:{
        type: Date
    },
}, { timestamps: true });

module.exports = mongoose.model('User', UserSchema);
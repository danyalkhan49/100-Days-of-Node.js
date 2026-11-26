const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },

  isEmailVerified: { type: Boolean, default: false },
  emailVerifyTokenHash: { type: String, select: false },
  emailVerifyExpires: { type: Date, select: false },


  failedLoginAttempts:{
    type: Number,
    default: 0 
},
    lockUntil: Date
}, 
{ timestamps: true });

module.exports = mongoose.model('User', userSchema);
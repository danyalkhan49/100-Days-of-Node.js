require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');

const app = express();
app.use(express.json());


const dns = require('node:dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);
// ===== Model =====
const Note = mongoose.model('Note', new mongoose.Schema({
  text: { type: String, required: true, trim: true }
}, { timestamps: true }));

// ===== Routes =====
app.get('/', (req, res) => {
  res.json({ message: 'Notes API is running' });
});

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.post('/notes', async (req, res) => {
  try {
    const { text } = req.body;
    if (typeof text !== 'string' || text.trim() === '') {
      return res.status(400).json({ success: false, error: 'text is required' });
    }
    const note = await Note.create({ text });
    res.status(201).json({ success: true, data: note });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, error: 'Something went wrong' });
  }
});

app.get('/notes', async (req, res) => {
  try {
    const notes = await Note.find().sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: notes });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, error: 'Something went wrong' });
  }
});

// ===== Start =====
const PORT = process.env.PORT || 3000;

mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log('Connected to MongoDB!');
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  })
  .catch((err) => {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);          // connect na hua to server chalao hi mat
  });
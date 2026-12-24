require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// 1. Connect to MongoDB
// Replace the fallback string or set MONGODB_URI in your hosting environment variables
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb+srv://YOUR_USER:YOUR_PASSWORD@cluster0.mongodb.net/luxelocal?retryWrites=true&w=majority';

mongoose.connect(MONGODB_URI)
  .then(() => console.log('✅ Connected to MongoDB Atlas'))
  .catch(err => console.error('❌ MongoDB Connection Error:', err));

// 2. Product Schema
const productSchema = new mongoose.Schema({
  name: { type: String, required: true },
  shopName: { type: String, required: true },
  category: { type: String, enum: ['Men', 'Women', 'Kids', 'Lifestyle'], required: true },
  price: { type: Number, required: true },
  stock: { type: Number, required: true, default: 10 },
  image: { type: String, required: true },
  description: String,
  createdAt: { type: Date, default: Date.now }
});

const Product = mongoose.model('Product', productSchema);

// 3. Order Schema
const orderSchema = new mongoose.Schema({
  customerName: String,
  phone: String,
  address: String,
  items: Array,
  totalAmount: Number,
  status: { type: String, default: 'Pending' },
  createdAt: { type: Date, default: Date.now }
});

const Order = mongoose.model('Order', orderSchema);

// --- API ROUTES ---

// Get all products (with optional category filter)
app.get('/api/products', async (req, res) => {
  try {
    const { category } = req.query;
    const filter = category && category !== 'All' ? { category } : {};
    const products = await Product.find(filter).sort({ createdAt: -1 });
    res.json(products);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Add new product (Protected by Secret PIN)
app.post('/api/products', async (req, res) => {
  try {
    const adminPin = req.headers['x-admin-pin'];
    if (adminPin !== (process.env.ADMIN_PIN || '2026')) {
      return res.status(403).json({ error: 'Unauthorized Admin PIN' });
    }
    const newProduct = new Product(req.body);
    await newProduct.save();
    res.status(201).json(newProduct);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Admin: Update stock or price
app.put('/api/products/:id', async (req, res) => {
  try {
    const adminPin = req.headers['x-admin-pin'];
    if (adminPin !== (process.env.ADMIN_PIN || '2026')) {
      return res.status(403).json({ error: 'Unauthorized Admin PIN' });
    }
    const updated = await Product.findByIdAndUpdate(req.params.id, req.body, { new: true });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Admin: Delete product
app.delete('/api/products/:id', async (req, res) => {
  try {
    const adminPin = req.headers['x-admin-pin'];
    if (adminPin !== (process.env.ADMIN_PIN || '2026')) {
      return res.status(403).json({ error: 'Unauthorized Admin PIN' });
    }
    await Product.findByIdAndDelete(req.params.id);
    res.json({ message: 'Product deleted' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Customer: Place Order & Automatically Deduct Stock
app.post('/api/orders', async (req, res) => {
  try {
    const { customerName, phone, address, items, totalAmount } = req.body;
    const order = new Order({ customerName, phone, address, items, totalAmount });
    await order.save();

    // Deduct stock in MongoDB
    for (const item of items) {
      await Product.findByIdAndUpdate(item._id, { $inc: { stock: -item.qty } });
    }
    res.status(201).json(order);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Admin: View all orders
app.get('/api/orders', async (req, res) => {
  try {
    const adminPin = req.headers['x-admin-pin'];
    if (adminPin !== (process.env.ADMIN_PIN || '2026')) {
      return res.status(403).json({ error: 'Unauthorized' });
    }
    const orders = await Order.find().sort({ createdAt: -1 });
    res.json(orders);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fallback to frontend
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🚀 Server running on http://localhost:${PORT}`));

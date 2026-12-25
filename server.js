require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
// Increased limit to 25MB to support direct high-res photo uploads from Admin Panel
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ limit: '25mb', extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// 1. Connect to MongoDB Atlas
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb+srv://YOUR_USER:YOUR_PASSWORD@cluster0.mongodb.net/luxelocal?retryWrites=true&w=majority';

mongoose.connect(MONGODB_URI)
  .then(() => console.log('✅ Connected to MongoDB Atlas'))
  .catch(err => console.error('❌ MongoDB Connection Error:', err));

// 2. Review Sub-Schema
const reviewSchema = new mongoose.Schema({
  customerName: { type: String, required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  comment: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});

// 3. Product Schema
const productSchema = new mongoose.Schema({
  name: { type: String, required: true },
  shopName: { type: String, required: true },
  category: { type: String, enum: ['Men', 'Women', 'Kids', 'Lifestyle'], required: true },
  mrp: { type: Number, required: true },
  price: { type: Number, required: true },
  stock: { type: Number, required: true, default: 10, min: 0 },
  image: { type: String, required: true },
  description: String,
  reviews: [reviewSchema],
  createdAt: { type: Date, default: Date.now }
});

const Product = mongoose.model('Product', productSchema);

// 4. Order Schema (Same-Day Delivery & COD Only)
const orderSchema = new mongoose.Schema({
  orderId: { type: String, required: true },
  customerName: { type: String, required: true },
  phone: { type: String, required: true },
  address: { type: String, required: true },
  landmark: String,
  items: Array,
  totalAmount: Number,
  paymentMethod: { type: String, default: 'Cash on Delivery (COD)' },
  deliveryType: { type: String, default: 'Same-Day Express Delivery' },
  status: { type: String, enum: ['Confirmed', 'Out for Same-Day Delivery', 'Delivered', 'Cancelled'], default: 'Confirmed' },
  createdAt: { type: Date, default: Date.now }
});

const Order = mongoose.model('Order', orderSchema);

const ADMIN_PIN = process.env.ADMIN_PIN || '2026';

// --- API ROUTES ---

// Get all products
app.get('/api/products', async (req, res) => {
  try {
    const products = await Product.find().sort({ createdAt: -1 });
    res.json(products);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Customer: Submit a Product Review
app.post('/api/products/:id/reviews', async (req, res) => {
  try {
    const { customerName, rating, comment } = req.body;
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ error: 'Product not found' });

    product.reviews.unshift({
      customerName: customerName || 'Verified Buyer',
      rating: Number(rating),
      comment
    });
    await product.save();
    res.status(201).json(product);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Admin: Add new product with uploaded photo
app.post('/api/products', async (req, res) => {
  try {
    if (req.headers['x-admin-pin'] !== ADMIN_PIN) {
      return res.status(403).json({ error: 'Unauthorized Admin PIN' });
    }
    const newProduct = new Product(req.body);
    await newProduct.save();
    res.status(201).json(newProduct);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Admin: Update stock, price, or details
app.put('/api/products/:id', async (req, res) => {
  try {
    if (req.headers['x-admin-pin'] !== ADMIN_PIN) {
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
    if (req.headers['x-admin-pin'] !== ADMIN_PIN) {
      return res.status(403).json({ error: 'Unauthorized Admin PIN' });
    }
    await Product.findByIdAndDelete(req.params.id);
    res.json({ message: 'Product deleted' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Customer: Place Same-Day COD Order with Strict Stock Verification
app.post('/api/orders', async (req, res) => {
  try {
    const { customerName, phone, address, landmark, items, totalAmount } = req.body;

    // 1. Verify real-time stock before confirming order
    for (const item of items) {
      const dbProduct = await Product.findById(item._id);
      if (!dbProduct || dbProduct.stock < item.qty) {
        return res.status(400).json({
          error: `Sorry! "${item.name}" only has ${dbProduct ? dbProduct.stock : 0} left in stock.`
        });
      }
    }

    // 2. Deduct stock atomically
    for (const item of items) {
      await Product.findByIdAndUpdate(item._id, { $inc: { stock: -item.qty } });
    }

    // 3. Create COD Same-Day Order
    const orderId = 'ORD-' + Math.floor(100000 + Math.random() * 900000);
    const order = new Order({
      orderId,
      customerName,
      phone,
      address,
      landmark,
      items,
      totalAmount,
      paymentMethod: 'Cash on Delivery (COD)',
      deliveryType: 'Same-Day Express Delivery'
    });
    await order.save();
    res.status(201).json(order);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Admin: Get all orders
app.get('/api/orders', async (req, res) => {
  try {
    if (req.headers['x-admin-pin'] !== ADMIN_PIN) {
      return res.status(403).json({ error: 'Unauthorized' });
    }
    const orders = await Order.find().sort({ createdAt: -1 });
    res.json(orders);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Update order status (e.g. Out for Same-Day Delivery / Delivered)
app.put('/api/orders/:id', async (req, res) => {
  try {
    if (req.headers['x-admin-pin'] !== ADMIN_PIN) {
      return res.status(403).json({ error: 'Unauthorized' });
    }
    const updated = await Order.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Fallback to frontend
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🚀 Server running on http://localhost:${PORT}`));

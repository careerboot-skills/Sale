require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
// Increased payload limit to support direct high-res device photo uploads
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
  reviewerName: { type: String, required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  comment: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});

// 3. Product Schema with Granular Attributes & Reviews
const productSchema = new mongoose.Schema({
  name: { type: String, required: true },
  shopName: { type: String, required: true },
  category: { type: String, enum: ['Men', 'Women', 'Kids', 'Lifestyle'], required: true },
  price: { type: Number, required: true },
  mrp: { type: Number, required: true }, // Original price for discount badge
  stock: { type: Number, required: true, default: 10 },
  sizes: [{ type: String }], // e.g., ['S', 'M', 'L', 'XL'] or ['Free Size']
  color: { type: String, required: true }, // e.g., 'Black', 'Emerald Green'
  fabric: { type: String, required: true }, // e.g., '100% Cotton', 'Pure Silk', 'Leather'
  image: { type: String, required: true }, // Base64 uploaded photo or URL
  description: { type: String },
  reviews: [reviewSchema],
  avgRating: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now }
});

const Product = mongoose.model('Product', productSchema);

// 4. Same-Day COD Order Schema
const orderSchema = new mongoose.Schema({
  customerName: { type: String, required: true },
  phone: { type: String, required: true },
  address: { type: String, required: true },
  landmark: { type: String },
  deliveryType: { type: String, default: 'Same-Day Express Delivery' },
  paymentMethod: { type: String, default: 'Cash on Delivery (COD)' },
  items: [{
    productId: String,
    name: String,
    shopName: String,
    selectedSize: String,
    color: String,
    price: Number,
    qty: Number
  }],
  totalAmount: { type: Number, required: true },
  status: { type: String, enum: ['Confirmed - Packing', 'Out for Same-Day Delivery', 'Delivered', 'Cancelled'], default: 'Confirmed - Packing' },
  createdAt: { type: Date, default: Date.now }
});

const Order = mongoose.model('Order', orderSchema);

const verifyPin = (req, res) => {
  const adminPin = req.headers['x-admin-pin'];
  if (adminPin !== (process.env.ADMIN_PIN || '2026')) {
    res.status(403).json({ error: 'Unauthorized Admin PIN' });
    return false;
  }
  return true;
};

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

// Admin: Add new product with uploaded photo & granular specs
app.post('/api/products', async (req, res) => {
  if (!verifyPin(req, res)) return;
  try {
    const newProduct = new Product(req.body);
    await newProduct.save();
    res.status(201).json(newProduct);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Admin: Update stock, price, or product details
app.put('/api/products/:id', async (req, res) => {
  if (!verifyPin(req, res)) return;
  try {
    const updated = await Product.findByIdAndUpdate(req.params.id, req.body, { new: true });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Admin: Delete product
app.delete('/api/products/:id', async (req, res) => {
  if (!verifyPin(req, res)) return;
  try {
    await Product.findByIdAndDelete(req.params.id);
    res.json({ message: 'Product deleted' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Customer: Submit a Product Review
app.post('/api/products/:id/reviews', async (req, res) => {
  try {
    const { reviewerName, rating, comment } = req.body;
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ error: 'Product not found' });

    product.reviews.unshift({ reviewerName, rating: Number(rating), comment });
    const totalStars = product.reviews.reduce((sum, r) => sum + r.rating, 0);
    product.avgRating = Number((totalStars / product.reviews.length).toFixed(1));

    await product.save();
    res.status(201).json(product);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Customer: Place Same-Day COD Order with Strict Stock Verification
app.post('/api/orders', async (req, res) => {
  try {
    const { customerName, phone, address, landmark, items, totalAmount } = req.body;

    // 1. Verify actual stock before confirming order
    for (const item of items) {
      const dbProduct = await Product.findById(item.productId);
      if (!dbProduct || dbProduct.stock < item.qty) {
        return res.status(400).json({
          error: `Insufficient stock for "${item.name}". Only ${dbProduct ? dbProduct.stock : 0} left.`
        });
      }
    }

    // 2. Create COD Order
    const order = new Order({
      customerName,
      phone,
      address,
      landmark,
      items,
      totalAmount
    });
    await order.save();

    // 3. Deduct actual stock in MongoDB
    for (const item of items) {
      await Product.findByIdAndUpdate(item.productId, { $inc: { stock: -item.qty } });
    }

    res.status(201).json(order);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Admin: Get all orders
app.get('/api/orders', async (req, res) => {
  if (!verifyPin(req, res)) return;
  try {
    const orders = await Order.find().sort({ createdAt: -1 });
    res.json(orders);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin: Update order delivery status
app.put('/api/orders/:id', async (req, res) => {
  if (!verifyPin(req, res)) return;
  try {
    const updated = await Order.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🚀 Marketplace Server running on port ${PORT}`));

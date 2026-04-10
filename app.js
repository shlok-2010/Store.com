const express = require("express");
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const multer = require("multer");
const session = require("express-session");

const User = require("./models/User");
const Product = require("./models/Product");

const app = express();

// ===== Middleware =====
app.use(express.urlencoded({ extended: true }));
app.use(express.static("public"));
app.set("view engine", "ejs");

// ===== Session =====
app.use(session({
  secret: "stach_secret_key",
  resave: false,
  saveUninitialized: true
}));

// ===== Multer for image upload =====
const storage = multer.diskStorage({
  destination: "public/uploads",
  filename: (req, file, cb) => cb(null, Date.now() + "-" + file.originalname)
});
const upload = multer({ storage });

// ===== Helper Middleware =====
const requireLogin = (req, res, next) => {
  if (!req.session.userId) {
    return res.redirect("/");
  }
  next();
};

const redirectIfLoggedIn = (req, res, next) => {
  if (req.session.userId) {
    return res.redirect("/home");
  }
  next();
};

let carts = {};  // key: userId, value: { productId: quantity }

app.use((req, res, next) => {
  if (req.session && req.session.userId && carts[req.session.userId]) {
    res.locals.cartCount = Object.values(carts[req.session.userId]).reduce((a, b) => a + b, 0);
  } else {
    res.locals.cartCount = 0;
  }
  next();
});

// ===== ROUTES =====

// Login Page
app.get("/", redirectIfLoggedIn, (req, res) => res.render("login"));

// Signup
app.post("/signup", async (req, res) => {
  const { name, email, password } = req.body;
  const hash = await bcrypt.hash(password, 10);
  const user = await User.create({ name, email, password: hash });
  req.session.userId = user._id;
  res.redirect("/home");
});

// Login
app.post("/login", async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email });
  if (!user) return res.send("User not found");
  const match = await bcrypt.compare(password, user.password);
  if (!match) return res.send("Wrong password");
  req.session.userId = user._id;
  res.redirect("/home");
});

// Logout
app.get("/logout", (req, res) => {
  req.session.destroy();
  res.redirect("/");
});

// Home page
app.get("/home", requireLogin, async (req, res) => {
  const filter = {};
  if (req.query.search) filter.name = new RegExp(req.query.search, "i");
  
  if (req.query.category && req.query.category !== "All") {
    if (req.query.category === "General") {
      filter.$or = [
        { category: "General" },
        { category: { $exists: false } },
        { category: null },
        { category: "" }
      ];
    } else {
      filter.category = req.query.category;
    }
  }

  if (req.query.maxPrice) filter.price = { $lte: Number(req.query.maxPrice) };
  if (req.query.discountOnly === "on") filter.discount = { $gt: 0 };
  
  const products = await Product.find(filter);
  res.render("home", { products, query: req.query });
});

// Discount page
app.get("/discount", requireLogin, async (req, res) => {
  const products = await Product.find({ discount: { $gt: 0 } });
  res.render("discount", { products });
});

// Admin panel
app.get("/admin", requireLogin, async (req, res) => {
  const products = await Product.find();
  res.render("admin", { products });
});

// Add product page
app.get("/add-product", requireLogin, (req, res) => res.render("add-product"));

// Add product POST
app.post("/add-product", requireLogin, upload.single("image"), async (req, res) => {
  const { name, price, discount, category } = req.body;
  await Product.create({
    name,
    price,
    discount,
    category,
    image: "/uploads/" + req.file.filename
  });
  res.redirect("/admin");
});

// Edit product POST
app.post("/edit-product/:id", requireLogin, upload.single("image"), async (req, res) => {
  const { name, price, discount, category } = req.body;
  const updateData = { name, price, discount, category: category || "General" };
  if (req.file) updateData.image = "/uploads/" + req.file.filename;
  await Product.findByIdAndUpdate(req.params.id, updateData);
  res.redirect("/admin");
});

// Delete product
app.get("/delete/:id", requireLogin, async (req, res) => {
  await Product.findByIdAndDelete(req.params.id);
  res.redirect("/admin");
});

// ===== CART SYSTEM =====

// Add to cart
app.get("/add-to-cart/:id", requireLogin, (req, res) => {
  const userId = req.session.userId;
  const productId = req.params.id;
  if (!carts[userId]) carts[userId] = {};
  if (!carts[userId][productId]) carts[userId][productId] = 0;
  carts[userId][productId]++;

  // Try back, fallback to /home
  res.redirect(req.get('referer') || '/home');
});

// View cart
app.get("/cart", requireLogin, async (req, res) => {
  const userId = req.session.userId;
  const cartObj = carts[userId] || {};
  const productIds = Object.keys(cartObj);
  const products = await Product.find({ _id: { $in: productIds } }).lean();

  products.forEach(p => {
    p.quantity = cartObj[p._id.toString()];
  });

  res.render("cart", { products });
});

// Increment quantity
app.get("/cart/inc/:id", requireLogin, (req, res) => {
  const userId = req.session.userId;
  const productId = req.params.id;
  if (carts[userId] && carts[userId][productId]) {
    carts[userId][productId]++;
  }
  res.redirect("/cart");
});

// Decrement quantity
app.get("/cart/dec/:id", requireLogin, (req, res) => {
  const userId = req.session.userId;
  const productId = req.params.id;
  if (carts[userId] && carts[userId][productId]) {
    carts[userId][productId]--;
    if (carts[userId][productId] <= 0) {
      delete carts[userId][productId];
    }
  }
  res.redirect("/cart");
});

// Remove from cart completely
app.get("/cart/remove/:id", requireLogin, (req, res) => {
  const userId = req.session.userId;
  const productId = req.params.id;
  if (carts[userId] && carts[userId][productId]) {
    delete carts[userId][productId];
  }
  res.redirect("/cart");
});

// ===== DATABASE + SERVER =====
const startServer = async () => {
  try {
    // 🔥 Replace this string with your MongoDB Atlas connection string
    mongoose.connect("mongodb+srv://shlok:shlok2020@cluster0.cv2rxky.mongodb.net/?appName=Cluster0");

    await mongoose.connect(mongoose.connect = "mongodb+srv://shlok:shlok2020@cluster0.cv2rxky.mongodb.net/?appName=Cluster0", {
      useNewUrlParser: true,
      useUnifiedTopology: true
    });

    console.log("DB Connected");
    app.listen(3000, () => console.log("Server running at http://localhost:3000"));
  } catch (err) {
    console.log("DB Connection Error:", err);
  }
};

startServer();
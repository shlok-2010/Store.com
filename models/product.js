const mongoose = require("mongoose");

const productSchema = new mongoose.Schema({
  name: String,
  price: Number,
  category: { type: String, default: "General" },
  discount: Number,
  image: String
});

module.exports = mongoose.model("Product", productSchema);
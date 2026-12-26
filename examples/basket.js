function total(items, taxRate) {
  let sum = 0;
  for (const item of items) {
    sum += item.price * item.qty;
  }
  const tax = sum * taxRate;
  return sum + tax;
}

function summarise(items) {
  const gross = total(items, 0.05);
  const count = items.length;
  return `Rs ${gross} for ${count} items`;
}

const basket = [
  { price: 200, qty: 1 },
  { price: 50, qty: 3 },
];

console.log(summarise(basket));

// Read-only smoke check. Start the API first, then run: node scripts/smoke.js
const base = process.env.API_BASE_URL || 'http://localhost:3001/api';

async function check(path) {
  const response = await fetch(`${base}${path}`);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

(async () => {
  const [categories, products] = await Promise.all([
    check('/categories'),
    check('/products?limit=5'),
  ]);
  if (!Array.isArray(categories)) throw new Error('Categories response is not an array');
  if (!Array.isArray(products.items)) throw new Error('Products response has no items array');
  console.log(`API OK: ${categories.length} categories, ${products.total} products`);
})().catch((error) => {
  console.error('Smoke check failed:', error.message);
  process.exitCode = 1;
});

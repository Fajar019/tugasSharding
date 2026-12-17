const { Pool } = require('pg');

const ACTIVE_SHARDS = parseInt(process.env.ACTIVE_SHARDS || '3', 10);
const PORTS = [5431, 5432, 5433].slice(0, ACTIVE_SHARDS);

const pools = PORTS.map(port => new Pool({
  host: 'localhost',
  port,
  user: 'admin',
  password: 'password123',
  database: 'appdb',
}));

async function seed() {
  console.log(`Seeding data untuk konfigurasi ${ACTIVE_SHARDS} shard...`);

  // 1. Bersihkan data lama di semua shard aktif
  for (const pool of pools) {
    await pool.query('TRUNCATE TABLE customers, products');
  }

  // 2. Insert 30 Customers (Fragmentasi Horizontal: id % ACTIVE_SHARDS)
  for (let id = 1; id <= 30; id++) {
    const shardIdx = id % ACTIVE_SHARDS;
    await pools[shardIdx].query(
      'INSERT INTO customers (id, name, email, balance) VALUES ($1, $2, $3, $4)',
      [id, `Customer ${id}`, `customer${id}@mail.com`, 1000000]
    );
  }

  // 3. Insert 10 Products (Replikasi Penuh ke semua shard aktif)
  for (let id = 1; id <= 10; id++) {
    for (const pool of pools) {
      await pool.query(
        'INSERT INTO products (id, name, price, stock) VALUES ($1, $2, $3, $4)',
        [id, `Produk ${id}`, id * 25000, 100]
      );
    }
  }

  console.log('Seeding selesai! 30 customers (sharded) & 10 products (replicated).');
  await Promise.all(pools.map(p => p.end()));
}

seed().catch(err => {
  console.error('Gagal seeding:', err.message);
  process.exit(1);
});
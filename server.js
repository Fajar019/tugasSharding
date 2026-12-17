
const express = require('express');
const { Pool } = require('pg');

const app = express();
app.use(express.json());
app.use(express.static('public'));

const ACTIVE_SHARDS = parseInt(process.env.ACTIVE_SHARDS || '3', 10);
const PORTS = [5431, 5432, 5433].slice(0, ACTIVE_SHARDS);

const pools = PORTS.map((port, idx) => ({
  name: `shard${idx + 1}`,
  pool: new Pool({
    host: 'localhost',
    port,
    user: 'admin',
    password: 'password123',
    database: 'appdb',
    connectionTimeoutMillis: 2000,
    query_timeout: 3000,
  }),
}));

// Helper routing shard key
function getShard(customerId) {
  const idx = Math.abs(parseInt(customerId, 10)) % ACTIVE_SHARDS;
  return pools[idx];
}

// 0. MONITORING STATUS SHARD
// GET /health/shards
app.get('/health/shards', async (req, res) => {
  const results = await Promise.all(
    pools.map(async (shard) => {
      try {
        await shard.pool.query('SELECT 1');
        return {
          name: shard.name,
          status: 'online',
        };
      } catch (err) {
        return {
          name: shard.name,
          status: 'offline',
          error: err.message,
        };
      }
    })
  );

  const statuses = {
    shard1: 'offline',
    shard2: 'offline',
    shard3: 'offline',
  };

  results.forEach((result) => {
    statuses[result.name] = result.status;
  });

  const onlineCount = results.filter(
    (s) => s.status === 'online'
  ).length;

  res.status(200).json({
    success: true,
    activeShards: onlineCount,
    totalShards: 3,
    shards: statuses,
    details: results,
  });
});

// 1. SINGLE-SHARD QUERY: GET /customers/:id
app.get('/customers/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const target = getShard(id);

  try {
    const result = await target.pool.query(
      'SELECT * FROM customers WHERE id = $1',
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: 'Customer tidak ditemukan',
      });
    }

    res.json({
      shard: target.name,
      data: result.rows[0],
    });
  } catch (err) {
    res.status(503).json({
      error: `${target.name} tidak dapat diakses`,
      detail: err.message,
    });
  }
});

// 2. SCATTER-GATHER QUERY: GET /customers
app.get('/customers', async (req, res) => {
  const results = await Promise.allSettled(
    pools.map((s) =>
      s.pool.query('SELECT * FROM customers ORDER BY id ASC')
        .then((r) => ({
          shard: s.name,
          rows: r.rows,
        }))
    )
  );

  const data = [];
  const failedShards = [];

  for (let i = 0; i < results.length; i++) {
    if (results[i].status === 'fulfilled') {
      data.push(...results[i].value.rows);
    } else {
      failedShards.push(pools[i].name);
    }
  }

  data.sort((a, b) => a.id - b.id);

  res.json({
    total: data.length,
    partial: failedShards.length > 0,
    failedShards,
    data,
  });
});

// 3. REPLICATED READ (dengan Fallback): GET /products
let rrIndex = 0;

app.get('/products', async (req, res) => {
  const start = rrIndex++ % ACTIVE_SHARDS;

  for (let i = 0; i < ACTIVE_SHARDS; i++) {
    const target = pools[(start + i) % ACTIVE_SHARDS];

    try {
      const result = await target.pool.query(
        'SELECT * FROM products ORDER BY id ASC'
      );

      return res.json({
        servedBy: target.name,
        data: result.rows,
      });
    } catch (err) {
      // Lanjut ke shard replika berikutnya jika shard ini mati
    }
  }

  res.status(503).json({
    error: 'Semua shard tidak dapat diakses',
  });
});

// 4. AGREGASI LINTAS SHARD: GET /analytics/summary
app.get('/analytics/summary', async (req, res) => {
  try {
    const results = await Promise.all(
      pools.map((s) =>
        s.pool.query(`
          SELECT
            COUNT(*)::int AS cnt,
            COALESCE(SUM(balance), 0)::float AS total_balance
          FROM customers
        `)
      )
    );

    const totalCustomers = results.reduce(
      (sum, r) => sum + r.rows[0].cnt, 0
    );

    const totalBalance = results.reduce(
      (sum, r) => sum + r.rows[0].total_balance, 0
    );

    const avgBalance = totalCustomers > 0
      ? totalBalance / totalCustomers
      : 0;

    res.json({
      activeShards: ACTIVE_SHARDS,
      totalCustomers,
      totalBalance,
      avgBalance,
    });
  } catch (err) {
    res.status(503).json({
      error: 'Agregasi gagal: salah satu shard mati (CP)',
      detail: err.message,
    });
  }
});

// 5. TRANSAKSI LINTAS SHARD (SAGA PATTERN): POST /transfer
app.post('/transfer', async (req, res) => {
  const { fromId, toId, amount, simulateFail } = req.body;

  const fromShard = getShard(fromId);
  const toShard = getShard(toId);

  try {
    // Langkah 1: Debit saldo pengirim
    const debit = await fromShard.pool.query(
      `UPDATE customers
       SET balance = balance - $1
       WHERE id = $2 AND balance >= $1
       RETURNING *`,
      [amount, fromId]
    );

    if (debit.rows.length === 0) {
      return res.status(400).json({
        error: 'Saldo tidak cukup atau pengirim tidak ditemukan',
      });
    }

    // Langkah 2: Kredit saldo penerima
    try {
      if (simulateFail) {
        throw new Error(
          'Simulasi kegagalan jaringan di shard tujuan'
        );
      }

      const credit = await toShard.pool.query(
        `UPDATE customers
         SET balance = balance + $1
         WHERE id = $2
         RETURNING *`,
        [amount, toId]
      );

      if (credit.rows.length === 0) {
        throw new Error('Penerima tidak ditemukan');
      }

      return res.json({
        status: 'SUCCESS',
        saga: `Debit ${fromShard.name} -> Kredit ${toShard.name}`,
        from: debit.rows[0],
        to: credit.rows[0],
      });

    } catch (step2Err) {
      // KOMPENSASI SAGA: Kembalikan saldo pengirim
      await fromShard.pool.query(
        `UPDATE customers
         SET balance = balance + $1
         WHERE id = $2`,
        [amount, fromId]
      );

      return res.status(500).json({
        status: 'ROLLED_BACK',
        reason: step2Err.message,
        compensation:
          `Saldo Rp${amount} dikembalikan ke customer ${fromId} di ${fromShard.name}`,
      });
    }

  } catch (step1Err) {
    res.status(503).json({
      status: 'FAILED_AT_STEP_1',
      detail: step1Err.message,
    });
  }
});

// MENJALANKAN SERVER
app.listen(3000, () => {
  console.log(
    `Server API jalan di http://localhost:3000 (ACTIVE_SHARDS=${ACTIVE_SHARDS})`
  );
  console.log('Monitoring shard tersedia di /health/shards');
});

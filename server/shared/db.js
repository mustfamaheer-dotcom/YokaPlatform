require('dotenv').config();
const { Pool } = require('pg');
const mysql = require('mysql2/promise');

const dbClient = process.env.DB_CLIENT || 'pg';
let pool;

/**
 * Normalizes SQL queries across PostgreSQL ($1, $2) and MySQL (?, ?)
 */
function normalizeSql(sql, targetDialect) {
  if (targetDialect === 'pg') {
    if (!sql.includes('?') || /\$\d+/.test(sql)) return sql;
    let idx = 1;
    return sql.replace(/\?/g, () => `$${idx++}`);
  }
  if (!sql.includes('$')) return sql;
  return sql.replace(/\$\d+/g, '?');
}

if (dbClient === 'pg') {
  // PostgreSQL (Free ASP.NET database used for testing)
  pool = new Pool({
    host: process.env.DB_HOST || 'db69837.public.databaseasp.net',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    database: process.env.DB_NAME || 'db69837',
    user: process.env.DB_USER || 'db69837',
    password: process.env.DB_PASS || '5Tq#_o3L9Zx!',
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
    min: parseInt(process.env.DB_POOL_MIN || '2', 10),
    max: parseInt(process.env.DB_POOL_MAX || '30', 10),
    idleTimeoutMillis: 120000,
    connectionTimeoutMillis: 30000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  });

  pool.on('error', (err) => {
    console.error('❌ [PostgreSQL Pool Error]:', err.message);
  });

  /**
   * Execute query on PostgreSQL with automatic retry on dead idle connections
   */
  async function query(sql, params = []) {
    const normalized = normalizeSql(sql, 'pg');
    let attempts = 0;
    while (attempts < 2) {
      attempts++;
      try {
        const result = await pool.query(normalized, params);
        return result.rows;
      } catch (err) {
        const isConnError = err.code === 'ECONNRESET' ||
          err.code === '57P01' ||
          err.message?.includes('ECONNRESET') ||
          err.message?.includes('Connection terminated');

        if (attempts < 2 && isConnError) {
          console.warn('⚠️ [PostgreSQL Pool]: Stale connection reset, retrying query with fresh client...');
          continue;
        }
        throw err;
      }
    }
  }

  /**
   * Execute atomic transaction on PostgreSQL
   */
  async function transaction(callback) {
    const client = await pool.connect();
    let clientError = null;
    try {
      await client.query('BEGIN');
      // Wrap client query to support normalized SQL
      const clientWrapper = {
        query: (sql, params = []) => client.query(normalizeSql(sql, 'pg'), params)
      };
      const result = await callback(clientWrapper);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      clientError = err;
      try { await client.query('ROLLBACK'); } catch (_) {}
      throw err;
    } finally {
      client.release(clientError);
    }
  }

  module.exports = { query, transaction, pool, dbClient };

} else {
  // MySQL 8.0 (Hostinger Ubuntu 24.04 VPS for Production)
  pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
    waitForConnections: true,
    connectionLimit: 50,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
  });

  async function query(sql, params = []) {
    const normalized = normalizeSql(sql, 'mysql');
    const [rows] = await pool.execute(normalized, params);
    return rows;
  }

  async function transaction(callback) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const connWrapper = {
        query: async (sql, params = []) => {
          const [rows] = await conn.execute(normalizeSql(sql, 'mysql'), params);
          return { rows };
        }
      };
      const result = await callback(connWrapper);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  module.exports = { query, transaction, pool, dbClient };
}

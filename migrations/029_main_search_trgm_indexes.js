/**
 * Migration 029: Complete pg_trgm GIN search indexes for Main Warehouse & Admin search
 *
 * Migration 026 indexed products(product_name, product_code, barcode) and
 * product_variants(variant_sku, barcode), but missed products(brand),
 * product_variants(color, size), and other ILIKE-searched tables.
 * In PostgreSQL, a single unindexed column inside an OR (...) ILIKE chain forces
 * a full sequential scan instead of a BitmapOr GIN index scan — severely slowing
 * Main Warehouse (largest catalog / cross-branch scope).
 *
 * Additive, idempotent, safe on both PostgreSQL (with try/catch if pg_trgm is restricted)
 * and MySQL (skipped gracefully).
 */

const TRGM_INDEXES = [
  // Missing product & variant columns that broke OR (...) GIN scans in pos.js, products.js, stockAudit.js
  { name: 'idx_products_brand_trgm', table: 'products', expr: 'brand gin_trgm_ops' },
  { name: 'idx_product_variants_color_trgm', table: 'product_variants', expr: 'color gin_trgm_ops' },
  { name: 'idx_product_variants_size_trgm', table: 'product_variants', expr: 'size gin_trgm_ops' },
  // Ensure migration 026 indexes exist as well (idempotent IF NOT EXISTS)
  { name: 'idx_products_name_trgm', table: 'products', expr: 'product_name gin_trgm_ops' },
  { name: 'idx_products_code_trgm', table: 'products', expr: 'product_code gin_trgm_ops' },
  { name: 'idx_products_barcode_trgm', table: 'products', expr: 'barcode gin_trgm_ops' },
  { name: 'idx_product_variants_sku_trgm', table: 'product_variants', expr: 'variant_sku gin_trgm_ops' },
  { name: 'idx_product_variants_barcode_trgm', table: 'product_variants', expr: 'barcode gin_trgm_ops' },
  // Suppliers & purchases
  { name: 'idx_suppliers_name_trgm', table: 'suppliers', expr: 'supplier_name gin_trgm_ops' },
  { name: 'idx_suppliers_code_trgm', table: 'suppliers', expr: 'supplier_code gin_trgm_ops' },
  { name: 'idx_suppliers_phone_trgm', table: 'suppliers', expr: 'phone gin_trgm_ops' },
  { name: 'idx_purchase_invoices_number_trgm', table: 'purchase_invoices', expr: 'invoice_number gin_trgm_ops' },
  { name: 'idx_purchase_returns_number_trgm', table: 'purchase_returns', expr: 'return_number gin_trgm_ops' },
  // Transfers & stock adjustments
  { name: 'idx_stock_transfers_number_trgm', table: 'stock_transfers', expr: 'transfer_number gin_trgm_ops' },
  { name: 'idx_stock_transfers_driver_trgm', table: 'stock_transfers', expr: 'driver_name gin_trgm_ops' },
  { name: 'idx_stock_transfers_notes_trgm', table: 'stock_transfers', expr: 'notes gin_trgm_ops' },
  { name: 'idx_stock_adjustments_number_trgm', table: 'stock_adjustments', expr: 'adjustment_number gin_trgm_ops' },
  { name: 'idx_stock_adjustments_reason_trgm', table: 'stock_adjustments', expr: 'reason gin_trgm_ops' },
  { name: 'idx_stock_adjustments_notes_trgm', table: 'stock_adjustments', expr: 'notes gin_trgm_ops' },
  { name: 'idx_branches_name_trgm', table: 'branches', expr: 'branch_name gin_trgm_ops' },
  // Sales invoices & loyalty customers
  { name: 'idx_sales_inv_number_trgm', table: 'swm_sales_invoices', expr: 'invoice_number gin_trgm_ops' },
  { name: 'idx_sales_inv_cust_name_trgm', table: 'swm_sales_invoices', expr: 'customer_name gin_trgm_ops' },
  { name: 'idx_sales_inv_cust_phone_trgm', table: 'swm_sales_invoices', expr: 'customer_phone gin_trgm_ops' },
  { name: 'idx_customers_name_trgm', table: 'customers', expr: 'full_name gin_trgm_ops' },
  { name: 'idx_customers_phone_trgm', table: 'customers', expr: 'phone gin_trgm_ops' },
  { name: 'idx_customers_code_trgm', table: 'customers', expr: 'customer_code gin_trgm_ops' },
  // E-commerce orders
  { name: 'idx_ecp_orders_number_trgm', table: 'ecp_orders', expr: 'order_number gin_trgm_ops' },
  { name: 'idx_ecp_orders_ship_phone_trgm', table: 'ecp_orders', expr: "(shipping_address->>'phone') gin_trgm_ops" },
  { name: 'idx_ecp_orders_ship_name_trgm', table: 'ecp_orders', expr: "(shipping_address->>'recipient_name') gin_trgm_ops" },
  // Users, attributes & treasury ledger
  { name: 'idx_users_username_trgm', table: 'users', expr: 'username gin_trgm_ops' },
  { name: 'idx_users_full_name_trgm', table: 'users', expr: 'full_name gin_trgm_ops' },
  { name: 'idx_users_phone_trgm', table: 'users', expr: 'phone gin_trgm_ops' },
  { name: 'idx_product_attributes_name_trgm', table: 'product_attributes', expr: 'name gin_trgm_ops' },
  { name: 'idx_product_attributes_code_trgm', table: 'product_attributes', expr: 'code gin_trgm_ops' },
  { name: 'idx_tt_entry_number_trgm', table: 'treasury_transactions', expr: 'entry_number gin_trgm_ops' },
  { name: 'idx_tt_notes_trgm', table: 'treasury_transactions', expr: 'notes gin_trgm_ops' }
];

exports.up = async function (knex) {
  const isPg = knex.client.config.client === 'pg';
  if (!isPg) return;

  try {
    await knex.raw(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`);
  } catch (err) {
    console.warn('Migration 029 warning (CREATE EXTENSION pg_trgm):', err.message);
    return;
  }

  for (const idx of TRGM_INDEXES) {
    const exists = await knex.schema.hasTable(idx.table);
    if (!exists) continue;
    try {
      await knex.raw(`CREATE INDEX IF NOT EXISTS ${idx.name} ON ${idx.table} USING gin (${idx.expr});`);
    } catch (err) {
      console.warn(`Migration 029 warning (${idx.name}):`, err.message);
    }
  }
};

exports.down = async function (knex) {
  for (const idx of TRGM_INDEXES) {
    try {
      await knex.raw(`DROP INDEX IF EXISTS ${idx.name};`);
    } catch (err) {
      // Ignore
    }
  }
};

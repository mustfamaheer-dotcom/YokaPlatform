/**
 * Migration 028: Additional high-impact backend performance indexes
 * Additive and idempotent (IF NOT EXISTS). Does not modify existing migrations.
 *
 * Covers hot query patterns across:
 * - POS catalog search (purchase_invoice_items partial price indexes)
 * - Sales invoices, invoice items, and expenses reporting
 * - Branch shifts monitor (activity_logs LATERAL lookup & pos_shifts)
 * - Treasury & cash transfers aggregations
 * - Loyalty customer history & order stats
 * - E-commerce orders & visitor analytics
 * - Transfers, purchases, stock adjustments, and SKU/code case-insensitive lookups
 */

const INDEXES = [
  // POS search: fast latest selling_price lookup when product_variants.selling_price is NULL/0
  {
    name: 'idx_pii_variant_id_desc_price',
    table: 'purchase_invoice_items',
    cols: '(variant_id, id DESC) WHERE selling_price > 0',
    pgOnly: true
  },
  {
    name: 'idx_pii_product_id_desc_price',
    table: 'purchase_invoice_items',
    cols: '(product_id, id DESC) WHERE selling_price > 0',
    pgOnly: true
  },
  {
    name: 'idx_purchase_return_items_purchase_item_id',
    table: 'purchase_return_items',
    cols: '(purchase_item_id)'
  },
  {
    name: 'idx_purchase_invoices_branch_date',
    table: 'purchase_invoices',
    cols: '(warehouse_branch_id, invoice_date DESC)'
  },
  // Sales invoices & line items (branchesDaily, adminJournals, loyalty, pos)
  {
    name: 'idx_sales_inv_date_id_desc',
    table: 'swm_sales_invoices',
    cols: '(invoice_date DESC, id DESC)'
  },
  {
    name: 'idx_sales_inv_customer_id',
    table: 'swm_sales_invoices',
    cols: '(customer_id) WHERE customer_id IS NOT NULL',
    pgOnly: true
  },
  {
    name: 'idx_sales_inv_items_invoice_product',
    table: 'swm_sales_invoice_items',
    cols: '(invoice_id, product_id)'
  },
  // Expenses reporting
  {
    name: 'idx_expenses_branch_status_date',
    table: 'expenses',
    cols: '(branch_id, status, expense_date DESC)'
  },
  // Inventory lookup & locking
  {
    name: 'idx_inv_balances_branch_prod_var',
    table: 'inventory_balances',
    cols: '(branch_id, product_id, variant_id)'
  },
  // Treasury & shifts monitor
  {
    name: 'idx_cash_transfers_from_reg_status',
    table: 'cash_transfers',
    cols: '(from_register_id, status)'
  },
  {
    name: 'idx_activity_logs_branch_id_desc',
    table: 'activity_logs',
    cols: '(branch_id, id DESC)'
  },
  {
    name: 'idx_activity_logs_action_created',
    table: 'activity_logs',
    cols: '(action_type, created_at DESC)'
  },
  {
    name: 'idx_pos_shifts_branch_status_id_desc',
    table: 'pos_shifts',
    cols: '(branch_id, status, id DESC)'
  },
  {
    name: 'idx_tt_branch_created_desc',
    table: 'treasury_transactions',
    cols: '(branch_id, created_at DESC)'
  },
  {
    name: 'idx_tt_created_desc',
    table: 'treasury_transactions',
    cols: '(created_at DESC)'
  },
  // Supplier payments join in adminJournals
  {
    name: 'idx_supplier_payments_invoice_id',
    table: 'supplier_payments',
    cols: '(invoice_id)'
  },
  // E-Commerce orders & visitor analytics
  {
    name: 'idx_ecp_orders_lower_status',
    table: 'ecp_orders',
    cols: '(LOWER(order_status))',
    pgOnly: true
  },
  {
    name: 'idx_ecp_orders_created_desc',
    table: 'ecp_orders',
    cols: '(created_at DESC)'
  },
  {
    name: 'idx_ecp_visitor_sessions_last_activity',
    table: 'ecp_visitor_sessions',
    cols: '(last_activity_at DESC)'
  },
  {
    name: 'idx_ecp_visitor_events_session_type',
    table: 'ecp_visitor_events',
    cols: '(session_id, event_type)'
  },
  // Case-insensitive barcode / SKU / code lookups (transfers & POS)
  {
    name: 'idx_products_lower_product_code',
    table: 'products',
    cols: '(LOWER(product_code))',
    pgOnly: true
  },
  {
    name: 'idx_product_variants_lower_sku',
    table: 'product_variants',
    cols: '(LOWER(variant_sku))',
    pgOnly: true
  },
  // Stock transfers & adjustments detail lookups
  {
    name: 'idx_stock_transfer_items_transfer_id',
    table: 'stock_transfer_items',
    cols: '(transfer_id)'
  },
  {
    name: 'idx_stock_adjustments_branch_date_id',
    table: 'stock_adjustments',
    cols: '(branch_id, adjustment_date DESC, id DESC)'
  },
  {
    name: 'idx_stock_adjustment_items_adj_id',
    table: 'stock_adjustment_items',
    cols: '(adjustment_id)'
  },
  // Push subscriptions lookup in activityLogger
  {
    name: 'idx_push_subs_user_active',
    table: 'push_subscriptions',
    cols: '(user_id, is_active)'
  },
  // Product attributes case-insensitive lookup & join
  {
    name: 'idx_product_attributes_type_lower_name',
    table: 'product_attributes',
    cols: '(attribute_type, LOWER(name))',
    pgOnly: true
  },
  // Round 2: ECP cart, order items, payments, cash registers & branch safes
  {
    name: 'idx_ecp_cart_items_cart_prod_var',
    table: 'ecp_cart_items',
    cols: '(cart_id, product_id, variant_id)'
  },
  {
    name: 'idx_ecp_order_items_order_id',
    table: 'ecp_order_items',
    cols: '(order_id)'
  },
  {
    name: 'idx_ecp_payments_order_id',
    table: 'ecp_payments',
    cols: '(order_id)'
  },
  {
    name: 'idx_cash_registers_branch_is_main',
    table: 'cash_registers',
    cols: '(branch_id, is_main)'
  },
  {
    name: 'idx_branch_safes_branch_id',
    table: 'branch_safes',
    cols: '(branch_id)'
  }
];

exports.up = async function (knex) {
  const isPg = knex.client.config.client === 'pg';

  for (const idx of INDEXES) {
    if (idx.pgOnly && !isPg) continue;
    const exists = await knex.schema.hasTable(idx.table);
    if (!exists) continue;
    try {
      await knex.raw(`CREATE INDEX IF NOT EXISTS ${idx.name} ON ${idx.table} ${idx.cols}`);
    } catch (err) {
      // Ignore if index already exists or dialect syntax differs
      console.warn(`Migration 028 warning (${idx.name}):`, err.message);
    }
  }
};

exports.down = async function (knex) {
  for (const idx of INDEXES) {
    try {
      await knex.raw(`DROP INDEX IF EXISTS ${idx.name}`);
    } catch (err) {
      // Ignore
    }
  }
};

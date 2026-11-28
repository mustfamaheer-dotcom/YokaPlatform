/**
 * Migration 027: Add variant-level pricing (selling_price, cost_price, wholesale_price)
 * Enables independent pricing per variant (color/size/SKU) so editing one variant's price
 * does not inadvertently alter other variants of the same product.
 */

exports.up = async function(knex) {
  try {
    await knex.raw(`ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS selling_price NUMERIC(12, 4);`);
    await knex.raw(`ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS cost_price NUMERIC(12, 4);`);
    await knex.raw(`ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS wholesale_price NUMERIC(12, 4);`);
    await knex.raw(`ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS sale_price NUMERIC(12, 4);`);

    // Backfill existing variants with their current effective selling and cost prices
    await knex.raw(`
      UPDATE product_variants pv
      SET selling_price = COALESCE(
            (SELECT pii.selling_price FROM purchase_invoice_items pii WHERE pii.variant_id = pv.id AND pii.selling_price > 0 ORDER BY pii.id DESC LIMIT 1),
            (SELECT p.selling_price + COALESCE(pv.price_modifier, 0) FROM products p WHERE p.id = pv.product_id)
          ),
          cost_price = COALESCE(
            (SELECT pii.unit_cost FROM purchase_invoice_items pii WHERE pii.variant_id = pv.id AND pii.unit_cost > 0 ORDER BY pii.id DESC LIMIT 1),
            (SELECT p.cost_price FROM products p WHERE p.id = pv.product_id)
          )
      WHERE pv.selling_price IS NULL;
    `);
  } catch (err) {
    console.warn('Migration 027 warning (variant prices):', err.message);
  }
};

exports.down = async function(knex) {
  try {
    await knex.raw(`ALTER TABLE product_variants DROP COLUMN IF EXISTS selling_price;`);
    await knex.raw(`ALTER TABLE product_variants DROP COLUMN IF EXISTS cost_price;`);
    await knex.raw(`ALTER TABLE product_variants DROP COLUMN IF EXISTS wholesale_price;`);
  } catch (err) {
    console.warn('Migration 027 rollback warning:', err.message);
  }
};

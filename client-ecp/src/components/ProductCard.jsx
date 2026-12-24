import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { App } from 'antd';
import {
  ShoppingCartOutlined,
  HeartOutlined,
  HeartFilled,
  CheckOutlined
} from '@ant-design/icons';
import { Star } from 'lucide-react';
import yokaLogo from '../assets/yokaStoreTransparent.png';
import styles from './ProductCard.module.css';

// Helper to resolve simple color names to hex codes for swatch dots
const resolveColorHex = (name) => {
  if (!name) return '#CBD5E1';
  const n = String(name).toLowerCase();
  if (n.includes('أسود') || n.includes('black')) return '#1E293B';
  if (n.includes('أبيض') || n.includes('white')) return '#FFFFFF';
  if (n.includes('أحمر') || n.includes('red')) return '#DC2626';
  if (n.includes('أزرق') || n.includes('blue') || n.includes('كحلي') || n.includes('navy')) return '#1E3A8A';
  if (n.includes('أخضر') || n.includes('green') || n.includes('زيتي')) return '#15803D';
  if (n.includes('بيج') || n.includes('beige')) return '#D4B996';
  if (n.includes('بني') || n.includes('brown')) return '#78350F';
  if (n.includes('رمادي') || n.includes('رصاصي') || n.includes('grey') || n.includes('gray')) return '#64748B';
  if (n.includes('ذهبي') || n.includes('gold')) return '#C8A45C';
  if (n.includes('وردي') || n.includes('pink') || n.includes('روز')) return '#F43F5E';
  if (n.includes('أصفر') || n.includes('yellow')) return '#EAB308';
  return '#94A3B8';
};

// Module-level wishlist cache to avoid N synchronous localStorage.getItem + JSON.parse calls per grid render
let cachedWishlistSet = null;
const WISHLIST_KEY = 'yoka_wishlist';

const getWishlistSet = () => {
  if (cachedWishlistSet) return cachedWishlistSet;
  try {
    const stored = JSON.parse(localStorage.getItem(WISHLIST_KEY) || '[]');
    cachedWishlistSet = new Set(Array.isArray(stored) ? stored : []);
  } catch (e) {
    cachedWishlistSet = new Set();
  }
  return cachedWishlistSet;
};

const persistWishlistSet = (set) => {
  cachedWishlistSet = set;
  try {
    localStorage.setItem(WISHLIST_KEY, JSON.stringify([...set]));
  } catch (e) {}
};

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === WISHLIST_KEY) {
      cachedWishlistSet = null;
    }
  });
}

function ProductCard({ product, onAddToCart }) {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [isWishlisted, setIsWishlisted] = useState(() => getWishlistSet().has(product.id));
  const [addedFlash, setAddedFlash] = useState(false);
  const addedTimerRef = useRef(null);

  // Card-level active color state
  const [activeCardColor, setActiveCardColor] = useState(null);

  useEffect(() => {
    setIsWishlisted(getWishlistSet().has(product.id));
  }, [product.id]);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current) clearTimeout(addedTimerRef.current);
    };
  }, []);

  const totalStock = parseInt(product.total_stock || 0, 10);
  const isAvailable = totalStock > 0;

  const rawSelling = parseFloat(product.selling_price);
  const originalPrice = !isNaN(rawSelling) && rawSelling > 0 ? rawSelling : 0;
  const rawSale = parseFloat(product.sale_price);
  const hasDiscount = !isNaN(rawSale) && rawSale > 0 && rawSale < originalPrice;
  const price = hasDiscount ? rawSale : originalPrice;
  const discountPercent = hasDiscount ? Math.round(((originalPrice - price) / originalPrice) * 100) : 0;

  const hasOptions =
    (product.variants && product.variants.length > 1) ||
    (product.sizes && product.sizes.length > 0) ||
    (product.colors && product.colors.length > 0);

  // Pre-build O(1) color->image Map and unique color list once per product reference
  const { colorImageMap, secondaryImage, colorList } = useMemo(() => {
    const map = new Map();
    const colors = [];
    const seenColors = new Set();
    let secondary = null;

    if (Array.isArray(product.variants)) {
      for (const v of product.variants) {
        if (v.color && v.image_url && !map.has(v.color)) {
          map.set(v.color, v.image_url);
        }
        if (!secondary && v.image_url && v.image_url !== product.featured_image) {
          secondary = v.image_url;
        }
        if (v.color && !seenColors.has(v.color)) {
          seenColors.add(v.color);
          colors.push(v.color);
        }
      }
    }

    return {
      colorImageMap: map,
      secondaryImage: secondary,
      colorList: Array.isArray(product.colors) && product.colors.length > 0 ? product.colors : colors
    };
  }, [product.variants, product.featured_image, product.colors]);

  // Main card image based on active color selection or default featured image
  const cardMainImage =
    (activeCardColor && colorImageMap.get(activeCardColor)) ||
    product.featured_image ||
    yokaLogo;

  const toggleWishlist = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    const next = new Set(getWishlistSet());
    if (next.has(product.id)) {
      next.delete(product.id);
      setIsWishlisted(false);
      message.info('تمت إزالة المنتج من قائمة الرغبات');
    } else {
      next.add(product.id);
      setIsWishlisted(true);
      message.success('تمت إضافة المنتج إلى قائمة الرغبات');
    }
    persistWishlistSet(next);
  }, [product.id, message]);

  const handleCardAdd = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();

    if (!isAvailable) {
      message.warning('عذراً، هذا المنتج غير متوفر حالياً');
      return;
    }

    // If item has variants or options, navigate to product page to choose color and size
    if (hasOptions) {
      navigate(`/product/${product.slug || product.id}`);
      return;
    }

    const defaultVariant = product.variants?.[0]?.id || product.variant_id || null;
    onAddToCart?.({
      ...product,
      variant_id: defaultVariant
    });
    setAddedFlash(true);
    if (addedTimerRef.current) clearTimeout(addedTimerRef.current);
    addedTimerRef.current = setTimeout(() => setAddedFlash(false), 1800);
  }, [isAvailable, hasOptions, navigate, onAddToCart, product, message]);

  return (
    <div className={styles['product-card']}>
        {/* Wishlist Button */}
        <button
          type="button"
          onClick={toggleWishlist}
          className={`${styles['wishlist-btn']} ${isWishlisted ? styles['active'] : ''}`}
          aria-label={isWishlisted ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
        >
          {isWishlisted ? <HeartFilled style={{ fontSize: 16 }} /> : <HeartOutlined style={{ fontSize: 16 }} />}
        </button>

        {/* Discount Badge */}
        {hasDiscount && (
          <span className={styles['discount-badge']}>
            <span>-{discountPercent}%</span>
          </span>
        )}


        {/* Image wrapper */}
        <Link to={`/product/${product.slug || product.id}`} className={styles['product-img-wrapper']}>
          <img
            src={cardMainImage}
            alt={product.product_name || 'صورة المنتج'}
            loading="lazy"
            decoding="async"
            className={styles['product-img']}
            onError={(e) => {
              e.target.src = yokaLogo;
            }}
          />

          {/* Secondary Image for smooth hover preview */}
          {secondaryImage && !activeCardColor && (
            <img
              src={secondaryImage}
              alt={product.product_name || 'صورة إضافية'}
              loading="lazy"
              decoding="async"
              className={styles['product-img-secondary']}
              onError={(e) => {
                e.target.style.display = 'none';
              }}
            />
          )}

          {/* Out of Stock Visual Overlay */}
          {!isAvailable && (
            <div className={styles['out-of-stock-overlay']}>
              <span className={styles['out-of-stock-pill']}>غير متوفر حالياً</span>
            </div>
          )}
        </Link>

        {/* Content Details */}
        <div className={styles['product-content']}>
          {product.category_name && (
            <span className={styles['product-category-tag']}>{product.category_name}</span>
          )}

          <Link to={`/product/${product.slug || product.id}`} className={styles['product-title-link']}>
            <h3 className={styles['product-title']} title={product.product_name}>
              {product.product_name}
            </h3>
          </Link>

          {/* Color Swatch Dots */}
          {colorList.length > 0 && (
            <div className={styles['color-swatches-strip']} title={`${colorList.length} ألوان متوفرة`}>
              {colorList.slice(0, 5).map((c, i) => {
                const isSelected = (activeCardColor || product.colors?.[0]) === c;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setActiveCardColor(c);
                    }}
                    onMouseEnter={() => {
                      const cImg = colorImageMap.get(c);
                      if (cImg) setActiveCardColor(c);
                    }}
                    className={`${styles['color-dot']} ${isSelected ? styles['color-dot-active'] : ''}`}
                    style={{
                      backgroundColor: resolveColorHex(c)
                    }}
                    title={c}
                    aria-label={`اختيار لون ${c}`}
                  />
                );
              })}
              {colorList.length > 5 && (
                <span className={styles['color-dot-more']}>+{colorList.length - 5}</span>
              )}
            </div>
          )}

          {/* Rating & Price row */}
          <div className={styles['product-meta-row']}>
            <div className={styles['rating-stars-wrap']} title="تقييم 5 نجوم">
              <Star size={11} fill="#C8A45C" color="#C8A45C" />
              <Star size={11} fill="#C8A45C" color="#C8A45C" />
              <Star size={11} fill="#C8A45C" color="#C8A45C" />
              <Star size={11} fill="#C8A45C" color="#C8A45C" />
              <Star size={11} fill="#C8A45C" color="#C8A45C" />
            </div>
            <span className={styles['meta-dot-divider']}>•</span>
            <div className={styles['product-price-row']}>
              <span className={styles['product-price']}>
                {price.toLocaleString()}
                <span className={styles['product-currency']}>ج.م</span>
              </span>
              {hasDiscount && (
                <span className={styles['product-original-price']}>
                  {originalPrice.toLocaleString()} ج.م
                </span>
              )}
            </div>
          </div>

          {/* Add to cart action (Pill CTA with Button-in-Button Capsule) */}
          <button
            type="button"
            className={`${styles['add-to-cart-btn']} ${addedFlash ? styles['add-to-cart-btn-added'] : ''}`}
            onClick={handleCardAdd}
            disabled={!isAvailable}
            aria-label={`إضافة ${product.product_name} إلى السلة`}
          >
            <span className={styles['add-to-cart-text']}>
              {addedFlash
                ? 'تمت الإضافة بنجاح'
                : !isAvailable
                ? 'نفد المخزون'
                : hasOptions
                ? 'اختيار المقاس واللون'
                : 'إضافة إلى السلة'}
            </span>
            <span className={styles['add-to-capsule'] || styles['add-to-cart-capsule']}>
              {addedFlash ? (
                <CheckOutlined style={{ fontSize: 15 }} />
              ) : (
                <ShoppingCartOutlined style={{ fontSize: 16 }} />
              )}
            </span>
          </button>
        </div>
      </div>
  );
}

export default React.memo(ProductCard);

import React, { useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Drawer, Button, Progress, Space, Typography, Popconfirm, Empty, App, Grid } from 'antd';
import {
  ShoppingCartOutlined,
  DeleteOutlined,
  PlusOutlined,
  MinusOutlined,
  ArrowLeftOutlined
} from '@ant-design/icons';
import { Truck } from 'lucide-react';
import api from '../api';
import yokaLogo from '../assets/yokaStoreTransparent.png';

const { Text } = Typography;
const { useBreakpoint } = Grid;

const recomputeCart = (prev, items) => {
  const itemsCount = items.reduce((sum, it) => sum + (parseInt(it.quantity, 10) || 0), 0);
  const nextSubtotal = items.reduce((sum, it) => sum + (parseFloat(it.line_total) || 0), 0);
  return { ...prev, items, items_count: itemsCount, subtotal: nextSubtotal };
};

function CartDrawer({ visible, onClose, cart, setCart, onRefreshCart }) {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const screens = useBreakpoint();
  const isMobile = screens.xs || (screens.sm === false && screens.md === false);
  const cartRef = useRef(cart);
  cartRef.current = cart;

  const subtotal = cart?.subtotal || 0;
  const freeShippingThreshold = 1500;
  const diff = Math.max(0, freeShippingThreshold - subtotal);
  const progressPct = Math.min(100, Math.round((subtotal / freeShippingThreshold) * 100));

  const handleUpdateQty = useCallback(async (itemId, newQty) => {
    const prevCart = cartRef.current;
    if (setCart) {
      setCart((prev) => {
        if (!prev?.items) return prev;
        const nextItems = prev.items.map((it) =>
          it.item_id === itemId
            ? { ...it, quantity: newQty, line_total: (parseFloat(it.unit_price) || 0) * newQty }
            : it
        );
        return recomputeCart(prev, nextItems);
      });
    }
    try {
      const res = await api.put(`/api/ecp/cart/items/${itemId}`, { quantity: newQty });
      if (res.data.success && res.data.data && setCart) {
        setCart(res.data.data);
      }
    } catch (err) {
      if (setCart) setCart(prevCart);
      message.error(err.response?.data?.message || 'فشل تحديث الكمية');
    }
  }, [setCart, message]);

  const handleDeleteItem = useCallback(async (itemId) => {
    const prevCart = cartRef.current;
    if (setCart) {
      setCart((prev) => {
        if (!prev?.items) return prev;
        const nextItems = prev.items.filter((it) => it.item_id !== itemId);
        return recomputeCart(prev, nextItems);
      });
    }
    try {
      const res = await api.delete(`/api/ecp/cart/items/${itemId}`);
      if (res.data.success) {
        if (res.data.data && setCart) setCart(res.data.data);
        message.success('تم حذف الصنف من السلة');
      }
    } catch (err) {
      if (setCart) setCart(prevCart);
      message.error('فشل حذف الصنف');
    }
  }, [setCart, message]);

  const handleClearCart = useCallback(async () => {
    const prevCart = cartRef.current;
    if (setCart) {
      setCart({ items: [], items_count: 0, subtotal: 0 });
    }
    try {
      await api.delete('/api/ecp/cart');
      message.success('تم إفراغ السلة');
    } catch (err) {
      if (setCart) setCart(prevCart);
      message.error('فشل إفراغ السلة');
    }
  }, [setCart, message]);

  const handleProceedToCheckout = useCallback(() => {
    onClose();
    navigate('/checkout');
  }, [onClose, navigate]);

  const renderCheckoutSummary = () => (
    <div style={{ padding: '12px 16px', paddingBottom: 'calc(16px + env(safe-area-inset-bottom))', background: '#FFFFFF' }}>
      {/* Free Shipping Progress */}
      <div style={{ marginBottom: 12, background: '#F8FAFC', border: '1px solid #E2E8F0', padding: '8px 12px', borderRadius: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
          <span style={{ fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Truck size={14} style={{ color: '#C8A45C' }} strokeWidth={2.2} />
            {diff > 0 ? (
              <span>أضف {diff.toLocaleString()} ج.م للحصول على شحن مجاني!</span>
            ) : (
              <span style={{ color: '#16A34A', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span>تهانينا! حصلت على شحن مجاني</span>
              </span>
            )}
          </span>
          <span style={{ fontWeight: 700, color: '#C8A45C' }}>{progressPct}%</span>
        </div>
        <Progress percent={progressPct} showInfo={false} strokeColor="#C8A45C" size="small" />
      </div>

      {/* Subtotal & Checkout */}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12, fontSize: 15 }}>
        <Text strong style={{ color: '#64748B' }}>إجمالي المنتجات:</Text>
        <Text strong style={{ fontSize: 19, color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>
          {subtotal.toLocaleString()} <span style={{ fontSize: 13 }}>ج.م</span>
        </Text>
      </div>

      <Button
        type="primary"
        size="large"
        block
        icon={<ArrowLeftOutlined />}
        onClick={handleProceedToCheckout}
        style={{
          height: 48,
          backgroundColor: '#C8A45C',
          color: '#0F172A',
          borderRadius: 8,
          fontSize: 16,
          fontWeight: 800,
          border: 'none',
          boxShadow: '0 2px 10px rgba(200, 164, 92, 0.35)'
        }}
      >
        متابعة الدفع وإنهاء الطلب
      </Button>
    </div>
  );

  return (
    <Drawer
      zIndex={1300}
      title={
        <div>
          {isMobile && (
            <div className="bottom-sheet-handle" />
          )}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
            <Space>
              <ShoppingCartOutlined style={{ fontSize: 20, color: '#C8A45C' }} />
              <span style={{ fontWeight: 700 }}>سلة التسوق ({cart?.items_count || 0})</span>
            </Space>
            {cart?.items?.length > 0 && (
              <Popconfirm title="تفريغ السلة؟" okText="نعم" cancelText="لا" onConfirm={handleClearCart}>
                <Button type="text" danger size="small">
                  إفراغ السلة
                </Button>
              </Popconfirm>
            )}
          </div>
        </div>
      }
      placement={isMobile ? 'bottom' : 'left'}
      width={isMobile ? '100%' : 420}
      height={isMobile ? '88vh' : undefined}
      onClose={onClose}
      open={visible}
      styles={{
        body: {
          padding: isMobile ? '12px 14px' : '16px 20px',
          overflowY: 'auto'
        },
        footer: {
          padding: 0,
          background: '#FFFFFF',
          borderTop: '1px solid #E2E8F0'
        }
      }}
      footer={cart?.items?.length > 0 ? renderCheckoutSummary() : null}
    >
      {/* Items list */}
      {cart?.items?.length > 0 ? (
        <div>
          {cart.items.map((item) => (
            <div
              key={item.item_id}
              style={{
                display: 'flex',
                gap: 12,
                padding: '12px 0',
                borderBottom: '1px solid #F1F5F9',
                alignItems: 'center'
              }}
            >
              {/* Thumbnail */}
              <div
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 8,
                  overflow: 'hidden',
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  flexShrink: 0
                }}
              >
                <img
                  src={item.featured_image || yokaLogo}
                  alt={item.product_name || 'صورة المنتج'}
                  loading="lazy"
                  decoding="async"
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: item.featured_image ? 'cover' : 'contain',
                    padding: item.featured_image ? 0 : 8
                  }}
                />
              </div>

              {/* Item Details */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <Text strong ellipsis style={{ display: 'block', fontSize: 14, color: '#0F172A' }}>
                  {item.product_name}
                </Text>
                {(item.color || item.size) && (
                  <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                    {[item.color, item.size].filter(Boolean).join(' / ')}
                  </Text>
                )}
                <div style={{ fontSize: 14, fontWeight: 700, color: '#C8A45C', fontVariantNumeric: 'tabular-nums' }}>
                  {parseFloat(item.unit_price).toLocaleString()} ج.م
                </div>
              </div>

              {/* Quantity Stepper & Delete */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                <Button
                  type="text"
                  danger
                  size="middle"
                  aria-label="حذف العنصر"
                  icon={<DeleteOutlined style={{ fontSize: 16 }} />}
                  onClick={() => handleDeleteItem(item.item_id)}
                  style={{ minWidth: 38, minHeight: 38, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                />

                <Space size={4} style={{ background: '#F1F5F9', borderRadius: 8, padding: '3px 6px' }}>
                  <Button
                    size="middle"
                    type="text"
                    shape="circle"
                    aria-label="تقليل الكمية"
                    icon={<MinusOutlined style={{ fontSize: 11 }} />}
                    onClick={() => handleUpdateQty(item.item_id, item.quantity - 1)}
                    style={{ minWidth: 36, minHeight: 36, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                  />
                  <span style={{ fontSize: 14, fontWeight: 700, padding: '0 6px', fontVariantNumeric: 'tabular-nums' }}>{item.quantity}</span>
                  <Button
                    size="middle"
                    type="text"
                    shape="circle"
                    aria-label="زيادة الكمية"
                    icon={<PlusOutlined style={{ fontSize: 11 }} />}
                    onClick={() => handleUpdateQty(item.item_id, item.quantity + 1)}
                    style={{ minWidth: 36, minHeight: 36, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                  />
                </Space>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ textAlign: 'center', padding: '60px 0' }}>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={<span style={{ color: '#94A3B8', fontSize: 14 }}>سلة التسوق فارغة حالياً</span>}
          >
            <Button
              type="primary"
              onClick={() => {
                onClose();
                navigate('/catalog');
              }}
              style={{ backgroundColor: '#C8A45C', color: '#0F172A', borderRadius: 6, border: 'none', fontWeight: 700 }}
            >
              تسوق الآن
            </Button>
          </Empty>
        </div>
      )}
    </Drawer>
  );
}

export default React.memo(CartDrawer);

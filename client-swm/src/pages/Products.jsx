import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Home as HomeIcon, Lightbulb, Folder, Sparkles } from 'lucide-react';
import {
  Table,
  Button,
  Input,
  Select,
  Space,
  Modal,
  Form,
  InputNumber,
  Tag,
  Typography,
  message,
  Card,
  Row,
  Col,
  Switch,
  Alert,
  Tooltip,
  Popconfirm,
  Upload,
  Avatar,
  Radio,
  Divider,
  Popover
} from 'antd';
import {
  PlusOutlined,
  SearchOutlined,
  ReloadOutlined,
  BarcodeOutlined,
  ThunderboltOutlined,
  EditOutlined,
  DeleteOutlined,
  UploadOutlined,
  PictureOutlined,
  CameraOutlined,
  BgColorsOutlined,
  ColumnWidthOutlined,
  TagsOutlined,
  FolderOpenOutlined,
  EyeOutlined,
  PrinterOutlined
} from '@ant-design/icons';
import api from '../api';
import VariantMatrix from '../components/VariantMatrix';
import yokaLogo from '../assets/yokaStoreTransparent.png';
import BarcodeImage from '../components/BarcodeImage';
import BarcodePrintModal from '../components/BarcodePrintModal';
import { generateValidEAN13 } from '../utils/barcode';
import useDebounce from '../hooks/useDebounce';
import { canDelete, canDeleteProduct } from '../utils/permissions';

const { Title, Text } = Typography;
const { Option } = Select;

export default function Products({ currentUser, autoOpenCreate, onResetAction }) {
  const navigate = useNavigate();
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 280);
  const [selectedCategory, setSelectedCategory] = useState(undefined);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 50, total: 0 });
  const productsReqIdRef = useRef(0);

  // Review & Inspect Product Modal State
  const [productReviewModalVisible, setProductReviewModalVisible] = useState(false);
  const [reviewedProduct, setReviewedProduct] = useState(null);

  const handleViewProductReview = (product) => {
    setReviewedProduct(product);
    setProductReviewModalVisible(true);
  };

  // Attributes list (colors & sizes)
  const [colorsList, setColorsList] = useState([]);
  const [sizesList, setSizesList] = useState([]);

  // Create Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [generatedVariants, setGeneratedVariants] = useState([]);
  const [createImageUrl, setCreateImageUrl] = useState('');
  const [modelFileList, setModelFileList] = useState([]);
  const [variantMode, setVariantMode] = useState('single');
  const [selectedMultiColors, setSelectedMultiColors] = useState([]);
  const [selectedMultiSizes, setSelectedMultiSizes] = useState([]);
  const [colorImages, setColorImages] = useState({});

  // Inline Quick Add state inside modal
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [creatingCategoryInline, setCreatingCategoryInline] = useState(false);
  const [newColorInput, setNewColorInput] = useState('');
  const [newColorHex, setNewColorHex] = useState('#1e293b');
  const [creatingColorInline, setCreatingColorInline] = useState(false);
  const [newSizeInput, setNewSizeInput] = useState('');
  const [creatingSizeInline, setCreatingSizeInline] = useState(false);

  // Edit Modal state
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editImageUrl, setEditImageUrl] = useState('');

  // Barcode Thermal Sticker Print Modal state
  const [printProductModal, setPrintProductModal] = useState({ open: false, items: [] });

  // Auto-generated codes and dynamic constructed name state
  const [autoCode, setAutoCode] = useState('');
  const [autoBarcode, setAutoBarcode] = useState('');
  const [constructedName, setConstructedName] = useState('');

  const [form] = Form.useForm();
  const [editForm] = Form.useForm();
  const currentCode = Form.useWatch('product_code', form) || autoCode;
  const currentPrice = Form.useWatch('selling_price', form);
  const watchedColor = Form.useWatch('color', form);
  const watchedBarcode = Form.useWatch('barcode', form);
  const watchedEditBarcode = Form.useWatch('barcode', editForm);

  const activeColors = variantMode === 'multi'
    ? selectedMultiColors
    : (watchedColor ? [watchedColor] : []);

  // Generate unique product code and valid 13-digit EAN barcode
  const generateCodes = () => {
    const randNum = Math.floor(100000 + Math.random() * 900000);
    const code = `PRD-${randNum}`;
    const barcode = generateValidEAN13('622');
    return { code, barcode };
  };

  // Helper to handle local file upload to Base64 data URI with canvas compression
  const handleCompressFile = (file, callback) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        const maxDim = 800; // Optimal size for e-commerce product cards

        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        // Compress to JPEG 82% quality (typically ~40-90KB)
        const optimizedDataUrl = canvas.toDataURL('image/jpeg', 0.82);
        callback(optimizedDataUrl);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
    return false; // prevent automatic HTTP post
  };

  const handleFileUpload = (file, setUrlFunc, formInstance) => {
    handleCompressFile(file, (optimizedDataUrl) => {
      setUrlFunc(optimizedDataUrl);
      if (formInstance) {
        formInstance.setFieldsValue({ featured_image: optimizedDataUrl });
      }
      message.success('تم تحسين ورفع الصورة بنجاح!');
    });
    return false;
  };

  // Fetch products
  const fetchProducts = async (page = 1, currentSearch = debouncedSearch, currentCat = selectedCategory) => {
    const reqId = ++productsReqIdRef.current;
    setLoading(true);
    try {
      const params = {
        page,
        limit: pagination.pageSize
      };
      if (currentSearch) params.search = currentSearch;
      if (currentCat) params.category_id = currentCat;

      const res = await api.get('/api/swm/products', { params });
      if (reqId !== productsReqIdRef.current) return;
      if (res.data.success) {
        setProducts(res.data.data);
        setPagination(prev => ({
          ...prev,
          current: res.data.meta?.page || 1,
          total: res.data.meta?.total || 0
        }));
      }
    } catch (err) {
      if (reqId !== productsReqIdRef.current) return;
      message.error(err.response?.data?.message || 'فشل في تحميل قائمة المنتجات');
    } finally {
      if (reqId === productsReqIdRef.current) {
        setLoading(false);
      }
    }
  };

  // Fetch categories
  const fetchCategories = async () => {
    try {
      const res = await api.get('/api/swm/categories');
      if (res.data.success) {
        setCategories(res.data.data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Fetch attributes
  const fetchAttributes = async () => {
    try {
      const [colRes, szRes] = await Promise.all([
        api.get('/api/swm/attributes', { params: { type: 'color' } }),
        api.get('/api/swm/attributes', { params: { type: 'size' } })
      ]);
      if (colRes.data.success && Array.isArray(colRes.data.data) && colRes.data.data.length > 0) {
        setColorsList(colRes.data.data);
      } else {
        setColorsList([
          { id: '1', name: 'أسود', code: '#000000' },
          { id: '2', name: 'أبيض', code: '#ffffff' },
          { id: '3', name: 'كحلي', code: '#1e3a8a' },
          { id: '4', name: 'بيج', code: '#d4b996' },
          { id: '5', name: 'رمادي', code: '#64748b' },
          { id: '6', name: 'أحمر', code: '#ef4444' },
          { id: '7', name: 'زيتي', code: '#365314' }
        ]);
      }
      if (szRes.data.success && Array.isArray(szRes.data.data) && szRes.data.data.length > 0) {
        setSizesList(szRes.data.data);
      } else {
        setSizesList([
          { id: '1', name: 'S' },
          { id: '2', name: 'M' },
          { id: '3', name: 'L' },
          { id: '4', name: 'XL' },
          { id: '5', name: '2XL' },
          { id: '6', name: '3XL' }
        ]);
      }
    } catch (err) {
      console.warn('Could not load attributes', err);
    }
  };

  useEffect(() => {
    fetchCategories();
    fetchAttributes();
  }, []);

  useEffect(() => {
    fetchProducts(1, debouncedSearch, selectedCategory);
  }, [debouncedSearch, selectedCategory, pagination.pageSize]);

  // Inline Quick Add Category
  const handleQuickAddCategory = async () => {
    if (!newCategoryInput.trim()) {
      return message.warning('يرجى كتابة اسم المجموعة أولاً');
    }
    setCreatingCategoryInline(true);
    try {
      const res = await api.post('/api/swm/categories', {
        category_name: newCategoryInput.trim()
      });
      if (res.data.success) {
        message.success(`تمت إضافة مجموعة "${newCategoryInput.trim()}" بنجاح!`);
        await fetchCategories();
        form.setFieldsValue({ category_id: res.data.data.id });
        setNewCategoryInput('');
      }
    } catch (err) {
      message.error(err.response?.data?.message || 'فشل في إضافة المجموعة');
    } finally {
      setCreatingCategoryInline(false);
    }
  };

  // Inline Quick Add Color
  const handleQuickAddColor = async () => {
    if (!newColorInput.trim()) return message.warning('يرجى كتابة اسم اللون');
    setCreatingColorInline(true);
    try {
      const res = await api.post('/api/swm/attributes', {
        attribute_type: 'color',
        name: newColorInput.trim(),
        code: newColorHex
      });
      if (res.data.success) {
        message.success(`تمت إضافة اللون "${newColorInput.trim()}" بنجاح!`);
        await fetchAttributes();
        if (variantMode === 'multi') {
          setSelectedMultiColors(prev => [...prev, newColorInput.trim()]);
        } else {
          form.setFieldsValue({ color: newColorInput.trim() });
        }
        setNewColorInput('');
      }
    } catch (err) {
      message.error(err.response?.data?.message || 'فشل في إضافة اللون');
    } finally {
      setCreatingColorInline(false);
    }
  };

  // Inline Quick Add Size
  const handleQuickAddSize = async () => {
    if (!newSizeInput.trim()) return message.warning('يرجى كتابة المقاس');
    setCreatingSizeInline(true);
    try {
      const res = await api.post('/api/swm/attributes', {
        attribute_type: 'size',
        name: newSizeInput.trim(),
        code: newSizeInput.trim()
      });
      if (res.data.success) {
        message.success(`تمت إضافة المقاس "${newSizeInput.trim()}" بنجاح!`);
        await fetchAttributes();
        if (variantMode === 'multi') {
          setSelectedMultiSizes(prev => [...prev, newSizeInput.trim()]);
        } else {
          form.setFieldsValue({ size: newSizeInput.trim() });
        }
        setNewSizeInput('');
      }
    } catch (err) {
      message.error(err.response?.data?.message || 'فشل في إضافة المقاس');
    } finally {
      setCreatingSizeInline(false);
    }
  };

  const handleOpenCreate = () => {
    form.resetFields();
    const { code, barcode } = generateCodes();
    setAutoCode(code);
    setAutoBarcode(barcode);
    setConstructedName('');
    setGeneratedVariants([]);
    setCreateImageUrl('');
    setModelFileList([]);
    setColorImages({});
    setVariantMode('single');
    setSelectedMultiColors([]);
    setSelectedMultiSizes([]);

    form.setFieldsValue({
      product_code: code,
      barcode: barcode,
      brand: 'Yoka Store',
      cost_price: 150,
      selling_price: 250,
      is_ecom_listed: true,
      base_name: '',
      color: colorsList[0]?.name || 'أسود',
      size: sizesList[0]?.name || 'L',
      product_name: '',
      featured_image: ''
    });

    setIsModalOpen(true);
  };

  useEffect(() => {
    if (autoOpenCreate) {
      handleOpenCreate();
      if (onResetAction) onResetAction();
    }
  }, [autoOpenCreate]);

  const handleRegenerateCodes = () => {
    const { code, barcode } = generateCodes();
    setAutoCode(code);
    setAutoBarcode(barcode);
    form.setFieldsValue({
      product_code: code,
      barcode: barcode
    });
    message.info('تم توليد كود وباركود جديدين تلقائياً');
  };

  const handleValuesChange = (changedValues, allValues) => {
    if ('base_name' in changedValues || 'color' in changedValues || 'size' in changedValues) {
      const base = allValues.base_name ? allValues.base_name.trim() : '';
      const color = allValues.color ? allValues.color.trim() : '';
      const size = allValues.size ? allValues.size.trim() : '';

      const parts = [base];
      if (color) parts.push(color);
      if (size) parts.push(size);
      const finalName = parts.filter(Boolean).join(' - ');

      setConstructedName(finalName);
      form.setFieldsValue({ product_name: finalName });
    }

    if ('featured_image' in changedValues) {
      setCreateImageUrl(changedValues.featured_image || '');
    }
  };

  const handleCreateProduct = async (values) => {
    const finalProductName = constructedName.trim() || values.product_name?.trim() || values.base_name?.trim();
    if (!finalProductName) {
      return message.error('يرجى إدخال اسم الصنف الأساسي لتوليد اسم المنتج');
    }

    // Pre-submission Block: Check if the Upload component's fileList is empty
    const hasFile = modelFileList && modelFileList.length > 0;
    const hasDirectUrl = Boolean(values.featured_image && String(values.featured_image).trim() !== '' && !String(values.featured_image).startsWith('blob:') && !String(values.featured_image).startsWith('data:'));

    if (!hasFile && !hasDirectUrl) {
      return message.error('صورة الموديل مطلوبة ولا يمكن إتمام الحفظ بدونها');
    }

    setSubmitting(true);
    try {
      // Step 1 (Upload File): Upload via FormData to POST /api/swm/upload/product-image
      let uploadedFeaturedImageUrl = null;

      if (hasFile) {
        const fileObj = modelFileList[0]?.originFileObj || modelFileList[0];
        const formData = new FormData();
        formData.append('image', fileObj);

        message.loading({ content: 'جاري رفع صورة الموديل إلى الخادم...', key: 'modelUploadMsg' });
        const uploadRes = await api.post('/api/swm/upload/product-image', formData, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });

        if (!uploadRes.data.success || !uploadRes.data.image_url) {
          message.destroy('modelUploadMsg');
          throw new Error(uploadRes.data.message || 'فشل في رفع صورة الموديل إلى الخادم');
        }

        uploadedFeaturedImageUrl = uploadRes.data.image_url;
        message.success({ content: 'تم رفع صورة الموديل بنجاح!', key: 'modelUploadMsg', duration: 2 });
      } else if (hasDirectUrl) {
        uploadedFeaturedImageUrl = values.featured_image.trim();
      }

      if (!uploadedFeaturedImageUrl) {
        setSubmitting(false);
        return message.error('صورة الموديل مطلوبة ولا يمكن إتمام الحفظ بدونها');
      }

      // Step 2 (Save Product): Inject uploadedFeaturedImageUrl into JSON payload as featured_image
      let variantsPayload = [];
      if (variantMode === 'multi' && selectedMultiColors.length > 0 && selectedMultiSizes.length > 0) {
        variantsPayload = selectedMultiColors.flatMap((c, cIdx) =>
          selectedMultiSizes.map((s, sIdx) => {
            const rawCode = autoCode || values.product_code || 'PRD';
            const cClean = c.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || `C${cIdx + 1}`;
            const sClean = s.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() || `S${sIdx + 1}`;
            return {
              color: c,
              size: s,
              sku: `${rawCode}-${cClean}-${sClean}`,
              price_modifier: 0,
              image_url: colorImages[c] || uploadedFeaturedImageUrl
            };
          })
        );
      } else if (values.color || values.size) {
        variantsPayload = [{
          color: values.color || null,
          size: values.size || null,
          sku: autoCode || values.product_code || 'PRD',
          price_modifier: 0,
          image_url: (values.color && colorImages[values.color]) || uploadedFeaturedImageUrl
        }];
      }

      const payload = {
        product_code: autoCode || values.product_code,
        barcode: autoBarcode || values.barcode,
        product_name: finalProductName,
        category_id: values.category_id,
        brand: values.brand || 'Yoka Store',
        color: variantMode === 'multi' ? selectedMultiColors.join(' / ') : (values.color || null),
        size: variantMode === 'multi' ? selectedMultiSizes.join(' / ') : (values.size || null),
        cost_price: values.cost_price,
        selling_price: values.selling_price,
        is_ecom_listed: Boolean(values.is_ecom_listed),
        featured_image: uploadedFeaturedImageUrl,
        color_images: colorImages,
        variants: variantsPayload
      };

      const res = await api.post('/api/swm/products', payload);
      if (res.data.success) {
        message.success('تم حفظ المنتج وتعيين صور الألوان وتوليد الأكواد بنجاح!');
        setIsModalOpen(false);
        form.resetFields();
        setGeneratedVariants([]);
        setColorImages({});
        setCreateImageUrl('');
        setModelFileList([]);
        fetchProducts();
      }
    } catch (err) {
      message.error(err.response?.data?.message || err.message || 'فشل في حفظ المنتج');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleEcom = async (record, checked) => {
    setProducts((prev) => prev.map((p) => (p.id === record.id ? { ...p, is_ecom_listed: checked } : p)));
    try {
      const res = await api.put(`/api/swm/products/${record.id}`, { is_ecom_listed: checked });
      if (res.data.success) {
        message.success(checked ? 'تم تفعيل عرض المنتج في المتجر (ECP)' : 'تم إخفاء المنتج من المتجر (ECP)');
      } else {
        setProducts((prev) => prev.map((p) => (p.id === record.id ? { ...p, is_ecom_listed: !checked } : p)));
      }
    } catch (err) {
      setProducts((prev) => prev.map((p) => (p.id === record.id ? { ...p, is_ecom_listed: !checked } : p)));
      message.error(err.response?.data?.message || 'فشل تغيير حالة عرض المنتج');
    }
  };

  const handleOpenEdit = async (record) => {
    setEditingProduct(record);
    setEditImageUrl(record.featured_image || '');

    const initialColorImages = {};
    if (record.color_variants && Array.isArray(record.color_variants)) {
      record.color_variants.forEach(cv => {
        if (cv.color && cv.image_url) {
          initialColorImages[cv.color] = cv.image_url;
        }
      });
    }

    try {
      const res = await api.get(`/api/swm/products/${record.id}`);
      if (res.data.success && Array.isArray(res.data.variants)) {
        res.data.variants.forEach(v => {
          if (v.color && v.image_url && !initialColorImages[v.color]) {
            initialColorImages[v.color] = v.image_url;
          }
        });
      }
    } catch (e) {
      console.warn('Could not fetch variants', e);
    }

    setColorImages(initialColorImages);

    editForm.setFieldsValue({
      product_name: record.product_name,
      category_id: record.category_id,
      brand: record.brand || 'Yoka Store',
      cost_price: record.cost_price,
      selling_price: record.selling_price,
      sale_price: record.sale_price,
      status: record.status,
      is_ecom_listed: record.is_ecom_listed,
      featured_image: record.featured_image || ''
    });
    setIsEditModalOpen(true);
  };

  const handleEditProduct = async (values) => {
    if (!editingProduct) return;
    setEditSubmitting(true);
    try {
      const activeColorsList = editingProduct.color ? editingProduct.color.split('/').map(c => c.trim()) : [];
      const firstColorWithImg = activeColorsList.find(c => colorImages[c]);
      const defaultFeatured = (firstColorWithImg && colorImages[firstColorWithImg]) || editImageUrl || values.featured_image || null;

      const payload = {
        ...values,
        featured_image: defaultFeatured,
        color_images: colorImages
      };
      const res = await api.put(`/api/swm/products/${editingProduct.id}`, payload);
      if (res.data.success) {
        message.success('تم تحديث بيانات وصور ألوان المنتج بنجاح!');
        setIsEditModalOpen(false);
        setEditingProduct(null);
        setEditImageUrl('');
        setColorImages({});
        fetchProducts();
      }
    } catch (err) {
      message.error(err.response?.data?.message || 'فشل في تحديث بيانات المنتج');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleDeleteProduct = async (id) => {
    try {
      const res = await api.delete(`/api/swm/products/${id}`);
      if (res.data.success) {
        message.success('تم إيقاف المنتج وتحويل حالته إلى غير نشط');
        fetchProducts();
      }
    } catch (err) {
      message.error(err.response?.data?.message || 'فشل في حذف/إيقاف المنتج');
    }
  };

  const columns = useMemo(() => [
    {
      title: 'صورة المنتج',
      key: 'photo',
      width: 70,
      render: (_, record) => (
        <Avatar
          shape="square"
          size={44}
          src={record.featured_image || yokaLogo}
          icon={<PictureOutlined />}
          style={{ background: '#f1f5f9', border: '1px solid #e2e8f0', objectFit: 'contain' }}
        />
      )
    },
    {
      title: 'كود المنتج / الباركود',
      key: 'codes',
      render: (_, record) => {
        const barcodeVal = record.barcode || record.product_code;
        return (
          <div>
            <div><Text strong code>{record.product_code}</Text></div>
            {barcodeVal && (
              <Popover
                title={
                  <div style={{ fontSize: 12, fontWeight: 700, textAlign: 'center' }}>
                    باركود الصنف الدولي (Barcode)
                  </div>
                }
                content={
                  <div style={{ textAlign: 'center', padding: '6px 4px' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6, color: '#1e293b' }}>
                      {record.product_name}
                    </div>
                    <BarcodeImage value={barcodeVal} height={50} width={1.7} />
                  </div>
                }
                placement="topLeft"
              >
                <div style={{ fontSize: 11, color: '#4f46e5', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                  <BarcodeOutlined />
                  <span style={{ textDecoration: 'underline' }}>{barcodeVal}</span>
                  <EyeOutlined style={{ fontSize: 10, color: '#6366f1' }} />
                </div>
              </Popover>
            )}
          </div>
        );
      }
    },
    {
      title: 'اسم المنتج',
      dataIndex: 'product_name',
      key: 'product_name',
      render: (name, record) => (
        <div>
          <Text strong>{name}</Text>
          {record.brand && (
            <div>
              <Text type="secondary" style={{ fontSize: 12 }}>{record.brand}</Text>
            </div>
          )}
        </div>
      )
    },
    {
      title: 'القسم',
      dataIndex: 'category_name',
      key: 'category_name',
      render: (cat) => <Tag color="geekblue">{cat || 'عام'}</Tag>
    },
    {
      title: 'الألوان وصورها',
      key: 'color_variants_preview',
      width: 170,
      render: (_, record) => {
        const cvs = Array.isArray(record.color_variants) ? record.color_variants : [];
        const rawColors = cvs.length > 0
          ? cvs.map(c => c.color).filter(Boolean)
          : (record.color ? record.color.split('/').map(c => c.trim()).filter(Boolean) : []);

        if (rawColors.length === 0) return <Text type="secondary">—</Text>;

        return (
          <Space size={4} wrap>
            {rawColors.map((colName) => {
              const cv = cvs.find(v => v.color === colName);
              const img = cv?.image_url;
              return img ? (
                <Popover
                  key={colName}
                  title={<span style={{ fontSize: 12, fontWeight: 700 }}>صورة اللون: {colName}</span>}
                  content={
                    <div style={{ width: 140, height: 140, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <img src={img} alt={colName} style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 6, objectFit: 'contain' }} />
                    </div>
                  }
                >
                  <Tag
                    color="blue"
                    style={{ cursor: 'pointer', margin: '2px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    <span>{colName}</span>
                    <PictureOutlined style={{ color: '#2563eb' }} />
                  </Tag>
                </Popover>
              ) : (
                <Tag key={colName} style={{ margin: '2px' }}>
                  <span>{colName}</span>
                </Tag>
              );
            })}
          </Space>
        );
      }
    },
    {
      title: 'سعر التكلفة',
      dataIndex: 'cost_price',
      key: 'cost_price',
      render: (val) => `${Number(val).toFixed(2)} ج.م`
    },
    {
      title: 'سعر البيع',
      dataIndex: 'selling_price',
      key: 'selling_price',
      render: (val) => (
        <Text strong style={{ color: '#059669' }}>
          {Number(val).toFixed(2)} ج.م
        </Text>
      )
    },
    {
      title: 'المتغيرات',
      dataIndex: 'variant_count',
      key: 'variant_count',
      render: (count) => <Tag color="purple">{count || 0} صنف</Tag>
    },
    {
      title: 'الرصيد المتاح',
      dataIndex: 'total_stock',
      key: 'total_stock',
      render: (stock) => {
        const qty = parseInt(stock, 10) || 0;
        return (
          <Tag color={qty > 10 ? 'success' : qty > 0 ? 'warning' : 'error'}>
            {qty} قطعة
          </Tag>
        );
      }
    },
    {
      title: 'عرض بالمتجر (ECP)',
      key: 'is_ecom_listed',
      render: (_, record) => (
        <Switch
          checkedChildren="معروض"
          unCheckedChildren="مخفي"
          checked={Boolean(record.is_ecom_listed)}
          onChange={(checked) => handleToggleEcom(record, checked)}
        />
      )
    },
    {
      title: 'الحالة',
      dataIndex: 'status',
      key: 'status',
      render: (status) => (
        <Tag color={status === 'active' ? 'green' : 'default'}>
          {status === 'active' ? 'نشط' : status}
        </Tag>
      )
    },
    {
      title: 'الإجراءات',
      key: 'actions',
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="معاينة ومراجعة بطاقة المنتج">
            <Button
              size="small"
              icon={<EyeOutlined />}
              onClick={() => handleViewProductReview(record)}
              style={{ borderColor: '#6366f1', color: '#6366f1' }}
            >
              معاينة
            </Button>
          </Tooltip>

          <Tooltip title="طباعة ملصق الباركود والسعر حرارياً">
            <Button
              size="small"
              icon={<PrinterOutlined />}
              onClick={async () => {
                let variants = record.variants;
                if ((!variants || variants.length === 0) && (record.variant_count > 0 || (record.color_variants && record.color_variants.length > 0))) {
                  try {
                    const res = await api.get(`/api/swm/products/${record.id}`);
                    if (res.data?.success && res.data?.data?.variants) {
                      variants = res.data.data.variants;
                    }
                  } catch (e) {
                    console.warn('Could not fetch variants for barcode print', e);
                  }
                }

                setPrintProductModal({
                  open: true,
                  items: [{
                    id: record.id,
                    product_id: record.id,
                    product_name: record.product_name,
                    product_code: record.product_code,
                    color: record.base_color || record.color || '',
                    size: record.base_size || record.size || '',
                    barcode: record.barcode,
                    selling_price: record.selling_price || 0,
                    quantity: 1,
                    variantRows: variants && variants.length > 0 ? variants : undefined
                  }]
                });
              }}
              style={{ borderColor: '#d97706', color: '#b45309' }}
            >
              ملصق
            </Button>
          </Tooltip>

          <Button
            type="primary"
            size="small"
            icon={<EditOutlined />}
            onClick={() => handleOpenEdit(record)}
            className="swm-btn-cobalt"
          >
            تعديل
          </Button>

          {(canDelete(currentUser) || canDeleteProduct(currentUser)) && (
            <Popconfirm
              title="حذف المنتج نهائياً من النظام؟"
              description="سيتم مسح المنتج وكافة سجلاته نهائياً من النظام."
              onConfirm={() => handleDeleteProduct(record.id)}
              okText="نعم، احذف نهائياً"
              cancelText="إلغاء"
              okButtonProps={{ danger: true }}
            >
              <Button size="small" danger icon={<DeleteOutlined />}>
                حذف نهائي
              </Button>
            </Popconfirm>
          )}
        </Space>
      )
    }
  ], [currentUser, pagination.current, pagination.pageSize, debouncedSearch, selectedCategory]);

  return (
    <div>
      <div className="swm-page-header">
        <button
          type="button"
          className="swm-back-home-btn"
          onClick={() => navigate('/dashboard/home')}
          aria-label="العودة إلى الصفحة الرئيسية"
        >
          <HomeIcon size={15} />
          <span>الرئيسية</span>
        </button>

        <div className="swm-page-title-area">
          <h2>كتالوج المنتجات والمخزون (Product Catalog & Inventory)</h2>
          <p>توليد الأكواد آلياً، تخصيص صور المنتجات، وتحديد الأسعار والعرض بالمتجر (ECP)</p>
        </div>

        <div className="swm-page-actions">
          <Button
            type="primary"
            size="large"
            icon={<PlusOutlined />}
            onClick={handleOpenCreate}
            className="swm-btn-primary"
            style={{ height: 44, fontWeight: 700, borderRadius: 8 }}
          >
            إضافة منتج جديد
          </Button>
        </div>
      </div>

      <Card style={{ marginBottom: 16 }}>
        <Row gutter={[16, 16]}>
          <Col xs={24} sm={12} md={8}>
            <Input
              placeholder="البحث باسم المنتج أو الكود أو الباركود..."
              prefix={<SearchOutlined />}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onPressEnter={fetchProducts}
              allowClear
            />
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Select
              placeholder="تصفية حسب القسم"
              style={{ width: '100%' }}
              allowClear
              value={selectedCategory}
              onChange={setSelectedCategory}
            >
              {categories.map((c) => (
                <Option key={c.id} value={c.id}>
                  {c.category_name}
                </Option>
              ))}
            </Select>
          </Col>
          <Col xs={24} sm={12} md={4}>
            <Button icon={<ReloadOutlined />} onClick={fetchProducts}>
              تحديث
            </Button>
          </Col>
        </Row>
      </Card>

      <Table
        columns={columns}
        dataSource={products}
        rowKey="id"
        loading={loading}
        scroll={{ x: 'max-content' }}
        pagination={{
          current: pagination.current,
          pageSize: pagination.pageSize,
          total: pagination.total,
          showSizeChanger: true,
          pageSizeOptions: ['20', '50', '100', '200'],
          showTotal: (total, range) => `عرض ${range[0]}-${range[1]} من إجمالي ${total} منتج`,
          onChange: (page, pageSize) => {
            setPagination(prev => ({ ...prev, current: page, pageSize }));
            fetchProducts(page, debouncedSearch, selectedCategory);
          }
        }}
        bordered
      />

      {/* Modal: New Product */}
      <Modal
        title={
          <Space>
            <ThunderboltOutlined style={{ color: '#2563eb' }} />
            <span>إضافة صنف جديد وربطه بالمجموعة والصفات</span>
          </Space>
        }
        open={isModalOpen}
        onCancel={() => setIsModalOpen(false)}
        footer={null}
        width={820}
        destroyOnHidden
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={handleCreateProduct}
          onValuesChange={handleValuesChange}
          style={{ marginTop: 8 }}
        >
          {/* 1. ID & Barcode & Brand (matching user sketch top row) */}
          <Row gutter={16}>
            <Col xs={24} sm={9}>
              <Form.Item
                name="product_code"
                label="كود الصنف (Item Code)"
                rules={[{ required: true, message: 'يرجى إدخال أو توليد كود الصنف' }]}
              >
                <Space.Compact style={{ width: '100%' }}>
                  <Input placeholder="PRD-123456" />
                  <Tooltip title="توليد كود وباركود جديدين">
                    <Button
                      icon={<ReloadOutlined />}
                      onClick={handleRegenerateCodes}
                    />
                  </Tooltip>
                </Space.Compact>
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item name="barcode" label="الباركود الدولي (Barcode EAN)">
                <Space.Compact style={{ width: '100%' }}>
                  <Input placeholder="622XXXXXXXXXX" />
                  <Tooltip title="توليد باركود EAN-13 حقيقي متوافق دولياً">
                    <Button
                      onClick={() => form.setFieldsValue({ barcode: generateValidEAN13('622') })}
                      style={{ fontWeight: 600 }}
                    >
                      توليد EAN
                    </Button>
                  </Tooltip>
                </Space.Compact>
              </Form.Item>
              {watchedBarcode && (
                <div style={{ marginTop: -4, marginBottom: 8, display: 'flex', justifyContent: 'center' }}>
                  <BarcodeImage value={watchedBarcode} height={38} width={1.4} />
                </div>
              )}
            </Col>
            <Col xs={24} sm={7}>
              <Form.Item name="brand" label="الماركة / البراند (Brand)">
                <Input placeholder="Yoka Store" />
              </Form.Item>
            </Col>
          </Row>

          {/* 2. Name (اسم الصنف) */}
          <Form.Item
            name="base_name"
            label="اسم الصنف الأساسي (Item Name)"
            rules={[{ required: true, message: 'يرجى إدخال اسم الصنف الأساسي' }]}
            style={{ marginBottom: 14 }}
          >
            <Input placeholder="مثال: قميص أكسفورد كلاسيك رجالي..." size="large" />
          </Form.Item>

          {/* Mandatory Model Image (Featured Image) */}
          <div style={{ backgroundColor: '#f0fdfa', border: '1.5px solid #99f6e4', padding: '14px 16px', borderRadius: 8, marginBottom: 16 }}>
            <Form.Item
              name="featured_image"
              label={
                <Space>
                  <PictureOutlined style={{ color: '#0f766e', fontSize: 16 }} />
                  <Text strong style={{ color: '#0f766e', fontSize: 14 }}>صورة الموديل الأساسية (Main Model Image) *</Text>
                </Space>
              }
              rules={[{ required: true, message: 'صورة الموديل مطلوبة كشرط أساسي' }]}
              style={{ marginBottom: 4 }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                <div
                  style={{
                    width: 70,
                    height: 70,
                    borderRadius: 8,
                    border: '1.5px dashed #0f766e',
                    backgroundColor: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    flexShrink: 0
                  }}
                >
                  {createImageUrl ? (
                    <img
                      src={createImageUrl}
                      alt="Featured Model"
                      style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                    />
                  ) : (
                    <CameraOutlined style={{ fontSize: 26, color: '#0f766e' }} />
                  )}
                </div>

                <div style={{ flex: 1, minWidth: 240 }}>
                  <Space style={{ marginBottom: 6 }}>
                    <Upload
                      beforeUpload={(file) => {
                        setModelFileList([file]);
                        const previewUrl = URL.createObjectURL(file);
                        setCreateImageUrl(previewUrl);
                        form.setFieldsValue({ featured_image: file.name });
                        message.success(`تم اختيار ملف الصورة: ${file.name}`);
                        return false; // Prevent automatic HTTP post, hold manually
                      }}
                      fileList={modelFileList}
                      onRemove={() => {
                        setModelFileList([]);
                        setCreateImageUrl('');
                        form.setFieldsValue({ featured_image: '' });
                      }}
                      maxCount={1}
                      showUploadList={false}
                      accept="image/*"
                    >
                      <Button icon={<UploadOutlined />} style={{ borderRadius: 6, fontWeight: 600 }}>
                        {modelFileList.length > 0 ? 'تغيير صورة الموديل' : 'رفع صورة الموديل من الجهاز'}
                      </Button>
                    </Upload>
                    {(modelFileList.length > 0 || createImageUrl) && (
                      <Button
                        danger
                        type="text"
                        icon={<DeleteOutlined />}
                        onClick={() => {
                          setModelFileList([]);
                          setCreateImageUrl('');
                          form.setFieldsValue({ featured_image: '' });
                        }}
                      >
                        مسح
                      </Button>
                    )}
                  </Space>
                  <Input
                    placeholder="أو أدخل رابط مباشر لصورة الموديل..."
                    value={modelFileList.length > 0 ? `ملف محدد: ${modelFileList[0]?.name || 'صورة'}` : (createImageUrl || '')}
                    onChange={(e) => {
                      const val = e.target.value;
                      setModelFileList([]);
                      setCreateImageUrl(val);
                      form.setFieldsValue({ featured_image: val });
                    }}
                    style={{ fontSize: 12 }}
                  />
                </div>
              </div>
            </Form.Item>
            <Text type="secondary" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, color: '#115e59', marginTop: 4 }}>
              <Lightbulb size={13} style={{ color: '#0d9488', flexShrink: 0 }} /> صورة الموديل إلزامية وسيتم توريثها تلقائياً لكافة مقاسات وألوان الصنف المتولدة إذا لم تخصص صورة للون.
            </Text>
          </div>

          {/* 3. Group / Category with ON-THE-FLY Quick Add (matching Image 2) */}
          <div style={{ backgroundColor: '#f5f3ff', border: '1px solid #ddd6fe', padding: '12px 16px', borderRadius: 8, marginBottom: 16 }}>
            <Form.Item
              name="category_id"
              label={<Text strong style={{ color: '#5b21b6' }}>المجموعة التابع لها الصنف (Product Group / Category):</Text>}
              rules={[{ required: true, message: 'يرجى اختيار المجموعة التي يتبعها الصنف' }]}
              style={{ marginBottom: 4 }}
            >
              <Select
                placeholder="اختر المجموعة الرئيسية أو أضف مجموعة جديدة بالأسفل..."
                size="large"
                showSearch
                optionFilterProp="label"
                filterOption={(input, opt) => String(opt?.label || opt?.children || '').toLowerCase().includes(input.toLowerCase())}
                popupRender={(menu) => (
                  <>
                    {menu}
                    <Divider style={{ margin: '8px 0' }} />
                    <Space style={{ padding: '0 8px 4px', width: '100%' }}>
                      <Input
                        placeholder="أدخل اسم مجموعة رئيسية جديدة..."
                        value={newCategoryInput}
                        onChange={(e) => setNewCategoryInput(e.target.value)}
                        onKeyDown={(e) => e.stopPropagation()}
                        size="middle"
                        style={{ minWidth: 240 }}
                      />
                      <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        loading={creatingCategoryInline}
                        onClick={handleQuickAddCategory}
                        style={{ backgroundColor: '#5b21b6', borderColor: '#5b21b6' }}
                      >
                        إضافة كمجموعة جديدة
                      </Button>
                    </Space>
                  </>
                )}
              >
                {categories.map((c) => (
                  <Option key={c.id} value={c.id} label={c.category_name}>
                    <Space size={6} align="middle">
                      <Folder size={14} style={{ color: '#7c3aed' }} />
                      <span>{c.category_name}</span>
                    </Space>
                  </Option>
                ))}
              </Select>
            </Form.Item>
            <Text type="secondary" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, color: '#6d28d9' }}>
              <Lightbulb size={13} style={{ color: '#7c3aed', flexShrink: 0 }} /> يمكنك الاختيار من المجموعات الحالية أو كتابة اسم مجموعة جديدة تماماً وإضافتها فورياً من داخل القائمة.
            </Text>
          </div>

          {/* 4. Variant Mode Selection: Single Item vs Multi-variant */}
          <div style={{ marginBottom: 16, backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 14px' }}>
            <Text strong style={{ display: 'block', marginBottom: 8, color: '#1e293b' }}>
              خيارات وتنوع الصنف (Variant Mode):
            </Text>
            <Radio.Group
              value={variantMode}
              onChange={(e) => {
                const mode = e.target.value;
                setVariantMode(mode);
                if (mode === 'multi' && selectedMultiColors.length === 0) {
                  setSelectedMultiColors(colorsList.slice(0, 2).map((c) => c.name));
                }
                if (mode === 'multi' && selectedMultiSizes.length === 0) {
                  setSelectedMultiSizes(sizesList.slice(0, 3).map((s) => s.name));
                }
              }}
              buttonStyle="solid"
              style={{ width: '100%' }}
            >
              <Radio.Button value="single" style={{ width: '50%', textAlign: 'center' }}>
                صنف بسيط (لون ومقاس واحد فقط)
              </Radio.Button>
              <Radio.Button value="multi" style={{ width: '50%', textAlign: 'center', color: '#4f46e5', fontWeight: 600 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={14} /> صنف متعدد (كذا مقاس وكذا لون - Multi-Variants)
                </span>
              </Radio.Button>
            </Radio.Group>
          </div>

          {/* 5. Colors & Sizes Selectors */}
          {variantMode === 'multi' ? (
            <div style={{ backgroundColor: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: 8, padding: '14px', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
                <TagsOutlined style={{ color: '#6d28d9', fontSize: 16 }} />
                <Text strong style={{ color: '#4c1d95', fontSize: 14 }}>
                  تحديد المقاسات والألوان المتعددة لهذا الصنف:
                </Text>
              </div>

              <Row gutter={16}>
                {/* Multi-Colors */}
                <Col xs={24} sm={12}>
                  <Form.Item
                    label={
                      <Space>
                        <BgColorsOutlined style={{ color: '#7c3aed' }} />
                        <Text strong style={{ color: '#5b21b6' }}>الألوان المتاحة (Multiple Colors):</Text>
                      </Space>
                    }
                    required
                  >
                    <Select
                      mode="multiple"
                      placeholder="حدد ألوان الصنف..."
                      value={selectedMultiColors}
                      onChange={setSelectedMultiColors}
                      size="large"
                      style={{ width: '100%' }}
                      popupRender={(menu) => (
                        <>
                          {menu}
                          <Divider style={{ margin: '8px 0' }} />
                          <div style={{ padding: '0 8px 4px' }}>
                            <Space.Compact style={{ width: '100%' }}>
                              <Input
                                placeholder="لون جديد..."
                                value={newColorInput}
                                onChange={(e) => setNewColorInput(e.target.value)}
                                onKeyDown={(e) => e.stopPropagation()}
                                style={{ flex: 1 }}
                              />
                              <input
                                type="color"
                                value={newColorHex}
                                onChange={(e) => setNewColorHex(e.target.value)}
                                style={{ width: 34, height: 32, padding: 2, cursor: 'pointer', border: '1px solid #d9d9d9' }}
                              />
                              <Button
                                type="primary"
                                icon={<PlusOutlined />}
                                loading={creatingColorInline}
                                onClick={handleQuickAddColor}
                                style={{ backgroundColor: '#7c3aed' }}
                              >
                                إضافة
                              </Button>
                            </Space.Compact>
                          </div>
                        </>
                      )}
                    >
                      {colorsList.map((c) => (
                        <Option key={c.id} value={c.name}>
                          <Space align="middle">
                            <span
                              style={{
                                display: 'inline-block',
                                width: 14,
                                height: 14,
                                borderRadius: '50%',
                                backgroundColor: c.code || '#000',
                                border: '1px solid #cbd5e1'
                              }}
                            />
                            <span>{c.name}</span>
                          </Space>
                        </Option>
                      ))}
                    </Select>
                  </Form.Item>
                </Col>

                {/* Multi-Sizes */}
                <Col xs={24} sm={12}>
                  <Form.Item
                    label={
                      <Space>
                        <ColumnWidthOutlined style={{ color: '#0284c7' }} />
                        <Text strong style={{ color: '#0369a1' }}>المقاسات المتاحة (Multiple Sizes):</Text>
                      </Space>
                    }
                    required
                  >
                    <Select
                      mode="multiple"
                      placeholder="حدد مقاسات الصنف..."
                      value={selectedMultiSizes}
                      onChange={setSelectedMultiSizes}
                      size="large"
                      style={{ width: '100%' }}
                      popupRender={(menu) => (
                        <>
                          {menu}
                          <Divider style={{ margin: '8px 0' }} />
                          <Space style={{ padding: '0 8px 4px', width: '100%' }}>
                            <Input
                              placeholder="مقاس جديد (مثل: 5XL)..."
                              value={newSizeInput}
                              onChange={(e) => setNewSizeInput(e.target.value)}
                              onKeyDown={(e) => e.stopPropagation()}
                              style={{ minWidth: 140 }}
                            />
                            <Button
                              type="primary"
                              icon={<PlusOutlined />}
                              loading={creatingSizeInline}
                              onClick={handleQuickAddSize}
                              style={{ backgroundColor: '#0284c7' }}
                            >
                              إضافة
                            </Button>
                          </Space>
                        </>
                      )}
                    >
                      {sizesList.map((s) => (
                        <Option key={s.id} value={s.name}>
                          <Tag color="blue" style={{ fontWeight: 600 }}>{s.name}</Tag>
                        </Option>
                      ))}
                    </Select>
                  </Form.Item>
                </Col>
              </Row>
            </div>
          ) : (
            <Row gutter={16}>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="color"
                  label={
                    <Space>
                      <BgColorsOutlined style={{ color: '#7c3aed' }} />
                      <span>اللون المختار (Color):</span>
                    </Space>
                  }
                >
                  <Select
                    placeholder="اختر اللون من قائمة الألوان..."
                    allowClear
                    showSearch
                    size="large"
                    popupRender={(menu) => (
                      <>
                        {menu}
                        <Divider style={{ margin: '8px 0' }} />
                        <div style={{ padding: '0 8px 4px' }}>
                          <Space.Compact style={{ width: '100%' }}>
                            <Input
                              placeholder="لون جديد..."
                              value={newColorInput}
                              onChange={(e) => setNewColorInput(e.target.value)}
                              onKeyDown={(e) => e.stopPropagation()}
                              style={{ flex: 1 }}
                            />
                            <input
                              type="color"
                              value={newColorHex}
                              onChange={(e) => setNewColorHex(e.target.value)}
                              style={{ width: 34, height: 32, padding: 2, cursor: 'pointer', border: '1px solid #d9d9d9' }}
                            />
                            <Button
                              type="primary"
                              icon={<PlusOutlined />}
                              loading={creatingColorInline}
                              onClick={handleQuickAddColor}
                              style={{ backgroundColor: '#7c3aed' }}
                            >
                              إضافة
                            </Button>
                          </Space.Compact>
                        </div>
                      </>
                    )}
                  >
                    {colorsList.map((c) => (
                      <Option key={c.id} value={c.name}>
                        <Space align="middle">
                          <span
                            style={{
                              display: 'inline-block',
                              width: 14,
                              height: 14,
                              borderRadius: '50%',
                              backgroundColor: c.code || '#000',
                              border: '1px solid #cbd5e1'
                            }}
                          />
                          <span>{c.name}</span>
                        </Space>
                      </Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>

              <Col xs={24} sm={12}>
                <Form.Item
                  name="size"
                  label={
                    <Space>
                      <ColumnWidthOutlined style={{ color: '#0284c7' }} />
                      <span>المقاس المختار (Size):</span>
                    </Space>
                  }
                >
                  <Select
                    placeholder="اختر المقاس من قائمة المقاسات..."
                    allowClear
                    showSearch
                    size="large"
                    popupRender={(menu) => (
                      <>
                        {menu}
                        <Divider style={{ margin: '8px 0' }} />
                        <Space style={{ padding: '0 8px 4px', width: '100%' }}>
                          <Input
                            placeholder="مقاس جديد (مثل: 5XL)..."
                            value={newSizeInput}
                            onChange={(e) => setNewSizeInput(e.target.value)}
                            onKeyDown={(e) => e.stopPropagation()}
                            style={{ minWidth: 140 }}
                          />
                          <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            loading={creatingSizeInline}
                            onClick={handleQuickAddSize}
                            style={{ backgroundColor: '#0284c7' }}
                          >
                            إضافة
                          </Button>
                        </Space>
                      </>
                    )}
                  >
                    {sizesList.map((s) => (
                      <Option key={s.id} value={s.name}>
                        <Tag color="blue" style={{ fontWeight: 600 }}>{s.name}</Tag>
                      </Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
            </Row>
          )}

          {/* 6. DEDICATED IMAGE FOR EACH COLOR SECTION */}
          {activeColors.length > 0 && (
            <div style={{ backgroundColor: '#f0fdf4', border: '1.5px solid #86efac', borderRadius: 10, padding: '14px', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <Space align="middle">
                  <PictureOutlined style={{ color: '#16a34a', fontSize: 18 }} />
                  <Text strong style={{ color: '#15803d', fontSize: 14 }}>
                    صور ألوان الصنف (صورة مخصصة لكل لون):
                  </Text>
                </Space>
                <Tag color={activeColors.every((c) => colorImages[c]) ? 'green' : 'blue'}>
                  {activeColors.filter((c) => colorImages[c]).length} من {activeColors.length} ألوان تم تحديد صورها
                </Tag>
              </div>
              <Text type="secondary" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12, color: '#166534' }}>
                <Lightbulb size={13} style={{ color: '#16a34a', flexShrink: 0 }} /> يمكنك رفع صورة خاصة لكل لون من جهازك أو لصق رابط مباشر للصورة. ستظهر الصورة تلقائياً في المتجر والكتالوج عند اختيار اللون.
              </Text>

              <Row gutter={[12, 12]}>
                {activeColors.map((colName) => {
                  const colObj = colorsList.find((c) => c.name === colName);
                  const hasImg = Boolean(colorImages[colName]);
                  return (
                    <Col xs={24} sm={12} key={colName}>
                      <div
                        style={{
                          background: '#ffffff',
                          border: hasImg ? '1.5px solid #22c55e' : '1px dashed #cbd5e1',
                          borderRadius: 8,
                          padding: '10px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          height: '100%',
                          minHeight: 88,
                          boxShadow: hasImg ? '0 2px 6px rgba(34,197,94,0.1)' : 'none'
                        }}
                      >
                        {/* Thumbnail */}
                        <div
                          style={{
                            width: 66,
                            height: 66,
                            borderRadius: 6,
                            border: '1px solid #e2e8f0',
                            backgroundColor: '#f8fafc',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            overflow: 'hidden',
                            flexShrink: 0
                          }}
                        >
                          {hasImg ? (
                            <img
                              src={colorImages[colName]}
                              alt={colName}
                              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                            />
                          ) : (
                            <CameraOutlined style={{ fontSize: 24, color: '#94a3b8' }} />
                          )}
                        </div>

                        {/* Details and Upload */}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                            <Space align="middle" size={6}>
                              <span
                                style={{
                                  display: 'inline-block',
                                  width: 14,
                                  height: 14,
                                  borderRadius: '50%',
                                  backgroundColor: colObj?.code || '#000',
                                  border: '1px solid #cbd5e1'
                                }}
                              />
                              <Text strong style={{ fontSize: 13 }}>{colName}</Text>
                            </Space>
                            {hasImg ? (
                              <Button
                                type="text"
                                danger
                                size="small"
                                icon={<DeleteOutlined />}
                                onClick={() => {
                                  setColorImages((prev) => {
                                    const next = { ...prev };
                                    delete next[colName];
                                    return next;
                                  });
                                }}
                                style={{ padding: '0 4px', height: 20 }}
                              >
                                مسح
                              </Button>
                            ) : (
                              <Text type="secondary" style={{ fontSize: 11 }}>بدون صورة</Text>
                            )}
                          </div>

                          <div style={{ display: 'flex', gap: 6 }}>
                            <Upload
                              beforeUpload={(file) => {
                                handleCompressFile(file, (dataUrl) => {
                                  setColorImages((prev) => ({ ...prev, [colName]: dataUrl }));
                                  message.success(`تم رفع وتجهيز صورة اللون (${colName})!`);
                                });
                                return false;
                              }}
                              showUploadList={false}
                              accept="image/*"
                            >
                              <Button size="small" icon={<UploadOutlined />} style={{ fontSize: 11 }}>
                                {hasImg ? 'تغيير' : 'رفع صورة'}
                              </Button>
                            </Upload>

                            <Input
                              size="small"
                              placeholder="أو رابط..."
                              value={hasImg && colorImages[colName].startsWith('data:') ? 'صورة مرفوعة' : (colorImages[colName] || '')}
                              onChange={(e) => {
                                const val = e.target.value;
                                setColorImages((prev) => ({ ...prev, [colName]: val }));
                              }}
                              style={{ fontSize: 11, flex: 1 }}
                            />
                          </div>
                        </div>
                      </div>
                    </Col>
                  );
                })}
              </Row>
            </div>
          )}

          {/* Combinations Matrix Preview for Multi-Variants */}
          {variantMode === 'multi' && selectedMultiColors.length > 0 && selectedMultiSizes.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <Alert
                type="info"
                showIcon
                message={
                  <span>
                    سيتم توليد <strong>{selectedMultiColors.length * selectedMultiSizes.length}</strong> تركيبة صنف تلقائياً مع ربط صورة كل لون ({selectedMultiColors.length} ألوان × {selectedMultiSizes.length} مقاسات)
                  </span>
                }
                style={{ marginBottom: 8 }}
              />
              <div style={{ maxHeight: 160, overflowY: 'auto', border: '1px solid #c7d2fe', borderRadius: 6, background: '#fff' }}>
                <Table
                  size="small"
                  pagination={false}
                  dataSource={selectedMultiColors.flatMap((c, cIdx) =>
                    selectedMultiSizes.map((s, sIdx) => {
                      const rawCode = currentCode || autoCode || 'PRD';
                      const cClean = c.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || `C${cIdx + 1}`;
                      const sClean = s.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() || `S${sIdx + 1}`;
                      return {
                        key: `${c}-${s}`,
                        color: c,
                        size: s,
                        sku: `${rawCode}-${cClean}-${sClean}`
                      };
                    })
                  )}
                  columns={[
                    {
                      title: 'صورة اللون',
                      key: 'img',
                      width: 70,
                      render: (_, row) => (
                        <Avatar
                          shape="square"
                          size={28}
                          src={colorImages[row.color] || yokaLogo}
                          icon={<PictureOutlined />}
                          style={{ background: '#f8fafc', border: '1px solid #e2e8f0', objectFit: 'contain' }}
                        />
                      )
                    },
                    {
                      title: 'اللون',
                      dataIndex: 'color',
                      key: 'color',
                      render: (col) => {
                        const cObj = colorsList.find((c) => c.name === col);
                        return (
                          <Space>
                            <span style={{ display: 'inline-block', width: 12, height: 12, borderRadius: '50%', backgroundColor: cObj?.code || '#000' }} />
                            <span>{col}</span>
                          </Space>
                        );
                      }
                    },
                    {
                      title: 'المقاس',
                      dataIndex: 'size',
                      key: 'size',
                      render: (s) => <Tag color="blue">{s}</Tag>
                    },
                    {
                      title: 'كود الصنف الفرعي (SKU)',
                      dataIndex: 'sku',
                      key: 'sku',
                      render: (sku) => <code style={{ fontSize: 11 }}>{sku}</code>
                    }
                  ]}
                />
              </div>
            </div>
          )}

          {/* 7. Prices (Purchase & Sell Price - matching Image 1) */}
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item
                label="سعر التكلفة الافتراضي / الشراء (ج.م) *"
                name="cost_price"
                rules={[{ required: true, message: 'حدد التكلفة' }]}
              >
                <InputNumber style={{ width: '100%' }} min={0} step={5} prefix="ج.م " />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item
                label="سعر البيع قطاعي للجمهور (ج.م) *"
                name="selling_price"
                rules={[{ required: true, message: 'حدد سعر البيع' }]}
              >
                <InputNumber style={{ width: '100%' }} min={0} step={5} prefix="ج.م " />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item label="إتاحة في المتجر الإلكتروني (E-Commerce Sync)" name="is_ecom_listed" valuePropName="checked">
            <Radio.Group buttonStyle="solid">
              <Radio.Button value={true}>متاح في المتجر الإلكتروني</Radio.Button>
              <Radio.Button value={false}>مخزن داخلي فقط</Radio.Button>
            </Radio.Group>
          </Form.Item>

          <div style={{ textAlign: 'left', marginTop: 20 }}>
            <Space>
              <Button onClick={() => setIsModalOpen(false)}>إلغاء</Button>
              <Button type="primary" htmlType="submit" loading={submitting} className="swm-btn-primary">
                حفظ المنتج وصور الألوان
              </Button>
            </Space>
          </div>
        </Form>
      </Modal>

      {/* Modal: Edit Existing Product */}
      <Modal
        title={
          <Space>
            <EditOutlined style={{ color: '#2563eb' }} />
            <span>تعديل بيانات وصور ألوان المنتج ({editingProduct?.product_code})</span>
          </Space>
        }
        open={isEditModalOpen}
        onCancel={() => {
          setIsEditModalOpen(false);
          setEditingProduct(null);
        }}
        footer={null}
        width={800}
        destroyOnHidden
      >
        <Form
          form={editForm}
          layout="vertical"
          onFinish={handleEditProduct}
          onValuesChange={(changed) => {
            if ('featured_image' in changed) {
              setEditImageUrl(changed.featured_image || '');
            }
          }}
        >
          <Form.Item
            label="اسم المنتج"
            name="product_name"
            rules={[{ required: true, message: 'يرجى إدخال اسم المنتج' }]}
          >
            <Input size="large" />
          </Form.Item>

          {/* Edit Group with inline quick add */}
          <div style={{ backgroundColor: '#f5f3ff', border: '1px solid #ddd6fe', padding: '12px 16px', borderRadius: 8, marginBottom: 16 }}>
            <Form.Item label={<Text strong style={{ color: '#5b21b6' }}>القسم / المجموعة التابع لها:</Text>} name="category_id">
              <Select
                placeholder="اختر القسم"
                size="large"
                popupRender={(menu) => (
                  <>
                    {menu}
                    <Divider style={{ margin: '8px 0' }} />
                    <Space style={{ padding: '0 8px 4px', width: '100%' }}>
                      <Input
                        placeholder="أدخل اسم مجموعة جديدة..."
                        value={newCategoryInput}
                        onChange={(e) => setNewCategoryInput(e.target.value)}
                        onKeyDown={(e) => e.stopPropagation()}
                        size="middle"
                        style={{ minWidth: 240 }}
                      />
                      <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        loading={creatingCategoryInline}
                        onClick={handleQuickAddCategory}
                        style={{ backgroundColor: '#5b21b6', borderColor: '#5b21b6' }}
                      >
                        إضافة كمجموعة جديدة
                      </Button>
                    </Space>
                  </>
                )}
              >
                {categories.map((c) => (
                  <Option key={c.id} value={c.id}>{c.category_name}</Option>
                ))}
              </Select>
            </Form.Item>
          </div>

          {/* Color Photos in Edit Modal */}
          {editingProduct && (editingProduct.color || Object.keys(colorImages).length > 0) && (
            <div style={{ backgroundColor: '#f0fdf4', border: '1.5px solid #86efac', borderRadius: 10, padding: '14px', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <Space align="middle">
                  <PictureOutlined style={{ color: '#16a34a', fontSize: 18 }} />
                  <Text strong style={{ color: '#15803d', fontSize: 14 }}>
                    صور ألوان المنتج المخصصة:
                  </Text>
                </Space>
              </div>

              <Row gutter={[12, 12]}>
                {Array.from(new Set([
                  ...(editingProduct.color ? editingProduct.color.split('/').map((s) => s.trim()).filter(Boolean) : []),
                  ...Object.keys(colorImages)
                ])).map((colName) => {
                  const hasImg = Boolean(colorImages[colName]);
                  return (
                    <Col xs={24} sm={12} key={colName}>
                      <div
                        style={{
                          background: '#ffffff',
                          border: hasImg ? '1.5px solid #22c55e' : '1px dashed #cbd5e1',
                          borderRadius: 8,
                          padding: '10px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          height: '100%',
                          minHeight: 88
                        }}
                      >
                        <div
                          style={{
                            width: 60,
                            height: 60,
                            borderRadius: 6,
                            border: '1px solid #e2e8f0',
                            backgroundColor: '#f8fafc',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            overflow: 'hidden',
                            flexShrink: 0
                          }}
                        >
                          {hasImg ? (
                            <img
                              src={colorImages[colName]}
                              alt={colName}
                              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                            />
                          ) : (
                            <CameraOutlined style={{ fontSize: 22, color: '#94a3b8' }} />
                          )}
                        </div>

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                            <Text strong style={{ fontSize: 13 }}>لون: {colName}</Text>
                            {hasImg && (
                              <Button
                                type="text"
                                danger
                                size="small"
                                icon={<DeleteOutlined />}
                                onClick={() => {
                                  setColorImages((prev) => {
                                    const next = { ...prev };
                                    delete next[colName];
                                    return next;
                                  });
                                }}
                                style={{ padding: '0 4px', height: 20 }}
                              >
                                مسح
                              </Button>
                            )}
                          </div>
                          <Upload
                            beforeUpload={(file) => {
                              handleCompressFile(file, (dataUrl) => {
                                setColorImages((prev) => ({ ...prev, [colName]: dataUrl }));
                                message.success(`تم تحديث صورة اللون (${colName})!`);
                              });
                              return false;
                            }}
                            showUploadList={false}
                            accept="image/*"
                          >
                            <Button size="small" icon={<UploadOutlined />} style={{ fontSize: 11 }}>
                              {hasImg ? 'تغيير الصورة' : 'رفع صورة'}
                            </Button>
                          </Upload>
                        </div>
                      </div>
                    </Col>
                  );
                })}
              </Row>
            </div>
          )}

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="الماركة / البراند" name="brand">
                <Input />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="حالة المنتج" name="status">
                <Select>
                  <Option value="active">نشط (Active)</Option>
                  <Option value="inactive">غير نشط (Inactive)</Option>
                  <Option value="discontinued">متوقف (Discontinued)</Option>
                </Select>
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="سعر التكلفة (ج.م)" name="cost_price">
                <InputNumber style={{ width: '100%' }} min={0} prefix="ج.م " />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="سعر البيع (ج.م)" name="selling_price">
                <InputNumber style={{ width: '100%' }} min={0} prefix="ج.م " />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item label="العرض في المتجر الإلكتروني (ECP Listing)" name="is_ecom_listed" valuePropName="checked">
            <Switch checkedChildren="مفعل" unCheckedChildren="معطل" />
          </Form.Item>

          <div style={{ textAlign: 'left', marginTop: 24 }}>
            <Space>
              <Button onClick={() => setIsEditModalOpen(false)}>إلغاء</Button>
              <Button type="primary" htmlType="submit" loading={editSubmitting} className="swm-btn-cobalt">
                حفظ التعديلات والصور
              </Button>
            </Space>
          </div>
        </Form>
      </Modal>

      {/* ========================================================================= */}
      {/* PRODUCT CARD REVIEW & INSPECTION MODAL */}
      {/* ========================================================================= */}
      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <EyeOutlined style={{ color: '#6366f1', fontSize: 18 }} />
            <span style={{ fontSize: 16, fontWeight: 'bold' }}>
              معاينة وتدقيق بطاقة المنتج: {reviewedProduct?.product_name}
            </span>
          </div>
        }
        open={productReviewModalVisible}
        onCancel={() => setProductReviewModalVisible(false)}
        footer={<Button type="primary" onClick={() => setProductReviewModalVisible(false)}>إغلاق [Esc]</Button>}
        width={700}
        destroyOnHidden
      >
        {reviewedProduct && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', gap: 16, background: '#f8fafc', padding: 14, borderRadius: 8, border: '1px solid #e2e8f0' }}>
              <div style={{ width: 85, height: 85, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff', borderRadius: 8, border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                {reviewedProduct.featured_image ? (
                  <img src={reviewedProduct.featured_image} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                ) : (
                  <TagsOutlined style={{ fontSize: 32, color: '#94a3b8' }} />
                )}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 'bold', fontSize: 16, color: '#0f172a' }}>{reviewedProduct.product_name}</div>
                <Space size={6} style={{ marginTop: 4, flexWrap: 'wrap' }}>
                  {reviewedProduct.category_name && <Tag color="purple">{reviewedProduct.category_name}</Tag>}
                  {reviewedProduct.brand && <Tag color="blue">{reviewedProduct.brand}</Tag>}
                  <Tag color={reviewedProduct.status === 'active' ? 'green' : 'orange'}>
                    {reviewedProduct.status === 'active' ? 'نشط' : 'معطل'}
                  </Tag>
                </Space>
                <div style={{ marginTop: 6, fontSize: 12 }}>
                  كود المنتج: <code style={{ fontWeight: 600 }}>{reviewedProduct.product_code}</code> | باركود: <code style={{ fontWeight: 600 }}>{reviewedProduct.barcode || '—'}</code>
                </div>
              </div>
            </div>

            <Card size="small" style={{ borderRadius: 8 }}>
              <Row gutter={[16, 12]}>
                <Col span={8}>
                  <Text type="secondary" style={{ fontSize: 12 }}>سعر تكلفة الشراء:</Text>
                  <div style={{ fontWeight: 'bold', fontSize: 15, color: '#0f172a', marginTop: 2 }}>
                    {parseFloat(reviewedProduct.cost_price || 0).toLocaleString()} ج.م
                  </div>
                </Col>

                <Col span={8}>
                  <Text type="secondary" style={{ fontSize: 12 }}>سعر البيع للجمهور:</Text>
                  <div style={{ fontWeight: 'bold', fontSize: 15, color: '#2563eb', marginTop: 2 }}>
                    {parseFloat(reviewedProduct.selling_price || 0).toLocaleString()} ج.م
                  </div>
                </Col>

                <Col span={8}>
                  <Text type="secondary" style={{ fontSize: 12 }}>سعر الجملة:</Text>
                  <div style={{ fontWeight: 600, fontSize: 14, color: '#7c3aed', marginTop: 2 }}>
                    {parseFloat(reviewedProduct.wholesale_price || 0).toLocaleString()} ج.م
                  </div>
                </Col>

                <Col span={8}>
                  <Text type="secondary" style={{ fontSize: 12 }}>إجمالي الرصيد بالمخازن:</Text>
                  <div style={{ fontWeight: 'bold', fontSize: 16, marginTop: 2 }}>
                    <Tag color={parseInt(reviewedProduct.total_stock || 0, 10) > 0 ? 'green' : 'red'} style={{ fontSize: 14, fontWeight: 'bold', padding: '2px 8px' }}>
                      {reviewedProduct.total_stock || 0} قطعة
                    </Tag>
                  </div>
                </Col>

                <Col span={8}>
                  <Text type="secondary" style={{ fontSize: 12 }}>هامش الربح التقديري:</Text>
                  <div style={{ fontWeight: 'bold', fontSize: 15, color: '#16a34a', marginTop: 2 }}>
                    {(parseFloat(reviewedProduct.selling_price || 0) - parseFloat(reviewedProduct.cost_price || 0)).toLocaleString()} ج.م
                  </div>
                </Col>

                <Col span={8}>
                  <Text type="secondary" style={{ fontSize: 12 }}>عدد المتغيرات المعرفة:</Text>
                  <div style={{ fontWeight: 600, fontSize: 14, marginTop: 2 }}>
                    <Tag color="cyan">{reviewedProduct.variant_count || 0} متغير</Tag>
                  </div>
                </Col>

                {reviewedProduct.description && (
                  <Col span={24}>
                    <Text type="secondary" style={{ fontSize: 12 }}>وصف المنتج:</Text>
                    <div style={{ background: '#f8fafc', padding: '6px 10px', borderRadius: 6, marginTop: 2, fontSize: 13 }}>
                      {reviewedProduct.description}
                    </div>
                  </Col>
                )}
              </Row>
            </Card>
          </div>
        )}
      </Modal>

      {/* Direct Barcode & Price Sticker Print Modal */}
      <BarcodePrintModal
        open={printProductModal.open}
        onClose={() => setPrintProductModal({ open: false, items: [] })}
        itemsData={printProductModal.items}
      />
    </div>
  );
}

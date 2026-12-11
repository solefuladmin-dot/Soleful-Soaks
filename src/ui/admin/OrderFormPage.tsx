import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate, useSearchParams, useParams } from 'react-router-dom';
import { useAsync } from '../hooks';
import { repo } from '../../data';
import type { OrderInput } from '../../data/repo';
import { DEFAULT_DELIVERY_OPTIONS, SEED_SERVICES } from '../../data/seed';
import type { DeliveryOption, Order, ServiceCategory } from '../../data/types';
import { rupiah } from '../../lib/format';
import { InvoiceModal } from '../common/InvoiceModal';
import { ModalPortal } from '../common/ModalPortal';
import { useToast } from '../common/Toast';
import {
  TruckIcon,
  StarIcon,
  TagIcon,
  TrashIcon,
  SearchIcon,
  CheckIcon,
  CloseIcon,
  PlusIcon,
  MinusIcon,
  SneakerIllustration,
  BagIllustration,
  CapIllustration,
  HelmetIllustration,
  SparklesIllustration,
  ChevronRightIcon,
  ChevronDownIcon,
  ArrowLeftIcon,
} from '../common/Icons';

interface ShoeDetail {
  brand: string;
  notes: string;
}

interface SelectedServiceItem {
  id: string;
  serviceId: string;
  category: string; // 'Main Services' | 'Express Services' | 'Additional Services' | 'Other Services'
  rawCategory: ServiceCategory;
  name: string;
  price: number;
  durationDays: number;
  expressHours?: number | null;
  qty: number;
  itemBrand?: string;
  notes: string;
  shoeDetails: ShoeDetail[];
}

interface ServiceDef {
  id: string;
  category: string;
  rawCategory: ServiceCategory;
  name: string;
  price: number;
  priceMax?: number | null;
  days: number;
  daysMax?: number;
  expressHours?: number | null;
  description?: string;
}

const CAT_MAP: Record<ServiceCategory, string> = {
  main: 'Main Services',
  express: 'Express Services',
  additional: 'Additional Services',
  other: 'Other Services',
};

const CATEGORIES = [
  { name: 'Main Services', sub: 'Basic Clean • Deep Clean • Heavy Clean • Premium' },
  { name: 'Express Services', sub: 'Express 24 Hours (+20K) • Express 48 Hours (+10K)' },
  { name: 'Additional Services', sub: 'Unyellowing • Reglue • Water Repellent • Anti Stain • Repaint' },
  { name: 'Other Services', sub: 'Kids Shoes • Sandals/Wedges • Hat • Helmet • Bag' },
];

export const OrderFormPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { id: editOrderId } = useParams<{ id?: string }>();
  const { showToast } = useToast();

  const [custId, setCustId] = useState<string | null>(() => searchParams.get('customerId') || null);
  const [custName, setCustName] = useState(() => searchParams.get('name') || 'Pelanggan Umum');
  const [custPhone, setCustPhone] = useState(() => searchParams.get('phone') || '-');
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);

  const { data: dbServices } = useAsync(() => repo.listServices(false), []);
  const { data: dbFragrances } = useAsync(() => repo.listFragrances(false), []);
  const { data: settings } = useAsync(() => repo.getSettings(), []);

  // Screen mode: 'catalog' (Image 1, 3) vs 'confirm' (Image 7)
  const [screenMode, setScreenMode] = useState<'catalog' | 'confirm'>('catalog');

  // Search & expanded category state
  const [search, setSearch] = useState('');
  const [expandedCats, setExpandedCats] = useState<Record<string, boolean>>({
    'Main Services': true,
    'Express Services': false,
    'Additional Services': false,
    'Other Services': false,
  });

  // Selected services in basket
  const [selectedItems, setSelectedItems] = useState<SelectedServiceItem[]>([]);

  // Modal 1: Tambah Layanan Satuan (Image 2)
  const [activeModalSvc, setActiveModalSvc] = useState<ServiceDef | null>(null);
  const [modalQty, setModalQty] = useState(1);
  const [modalShoes, setModalShoes] = useState<ShoeDetail[]>([{ brand: '', notes: '' }]);
  const [activeShoeTab, setActiveShoeTab] = useState(0);
  const [generalShoeName, setGeneralShoeName] = useState('');

  // Confirmation screen options (Image 7)
  const [pickupOption, setPickupOption] = useState<string>(DEFAULT_DELIVERY_OPTIONS[0].key);
  const [pickupDropdownOpen, setPickupDropdownOpen] = useState(false);
  const [isPriority, setIsPriority] = useState(false);
  const [priorityModalOpen, setPriorityModalOpen] = useState(false);
  const [selectedParfum, setSelectedParfum] = useState<string>('Tanpa Parfum');
  const [extraNotes, setExtraNotes] = useState('');
  const [customEstimateAt, setCustomEstimateAt] = useState<string>('');
  const [estimateEdited, setEstimateEdited] = useState(false);

  const toLocalDatetimeInput = (d: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  // Post-submit success modal (Image 5)
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [successModalOpen, setSuccessModalOpen] = useState(false);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Toggle category accordion
  const toggleCat = (catName: string) => {
    setExpandedCats((prev) => ({ ...prev, [catName]: !prev[catName] }));
  };

  const resizeShoes = (list: ShoeDetail[], qty: number): ShoeDetail[] =>
    Array.from({ length: Math.max(1, qty) }, (_, i) => list[i] || { brand: '', notes: '' });

  const setModalQtySafe = (nextQty: number) => {
    const clamped = Math.max(1, nextQty);
    setModalQty(clamped);
    setModalShoes((prev) => resizeShoes(prev, clamped));
    setActiveShoeTab((prev) => Math.min(prev, clamped - 1));
  };

  // Open modal Tambah Layanan Satuan (Image 2)
  const handleOpenAddModal = (svc: ServiceDef) => {
    const existing = selectedItems.find((x) => x.serviceId === svc.id);
    const qty = existing ? existing.qty : 1;
    setActiveModalSvc(svc);
    setModalQty(qty);
    if (existing) {
      const seedList =
        existing.shoeDetails && existing.shoeDetails.length > 0
          ? existing.shoeDetails
          : [{ brand: existing.itemBrand || '', notes: existing.notes || '' }];
      setModalShoes(resizeShoes(seedList, qty));
    } else {
      setModalShoes([{ brand: generalShoeName || '', notes: '' }]);
    }
    setActiveShoeTab(0);
  };

  // Save from Tambah Layanan Satuan modal into basket
  const handleSaveModalItem = () => {
    if (!activeModalSvc) return;

    const cleanedShoes = resizeShoes(modalShoes, modalQty).map((s) => ({
      brand: s.brand.trim(),
      notes: s.notes.trim(),
    }));
    const firstBrand = cleanedShoes.find((s) => s.brand)?.brand || '';
    const firstNote = cleanedShoes.find((s) => s.notes)?.notes || '';

    if (firstBrand && !generalShoeName.trim()) {
      setGeneralShoeName(firstBrand);
    }

    if (modalQty <= 0) {
      // Remove if qty is 0
      setSelectedItems((prev) => prev.filter((x) => x.serviceId !== activeModalSvc.id));
    } else {
      setSelectedItems((prev) => {
        const idx = prev.findIndex((x) => x.serviceId === activeModalSvc.id);
        const item: SelectedServiceItem = {
          id: activeModalSvc.id,
          serviceId: activeModalSvc.id,
          category: activeModalSvc.category,
          rawCategory: activeModalSvc.rawCategory,
          name: activeModalSvc.name,
          price: activeModalSvc.price,
          durationDays: activeModalSvc.days,
          expressHours: activeModalSvc.expressHours,
          qty: modalQty,
          itemBrand: firstBrand,
          notes: firstNote,
          shoeDetails: cleanedShoes,
        };
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = item;
          return next;
        }
        return [...prev, item];
      });
    }

    setActiveModalSvc(null);
  };

  // Delete from modal
  const handleDeleteModalItem = () => {
    if (!activeModalSvc) return;
    setSelectedItems((prev) => prev.filter((x) => x.serviceId !== activeModalSvc.id));
    setActiveModalSvc(null);
  };

  // Adjust qty directly from confirmation screen
  const handleUpdateItemQty = (serviceId: string, delta: number) => {
    setSelectedItems((prev) => {
      return prev
        .map((it) => {
          if (it.serviceId === serviceId) {
            const nextQty = it.qty + delta;
            if (nextQty <= 0) return null;
            return {
              ...it,
              qty: nextQty,
              shoeDetails: resizeShoes(it.shoeDetails || [{ brand: it.itemBrand || '', notes: it.notes || '' }], nextQty),
            };
          }
          return it;
        })
        .filter(Boolean) as SelectedServiceItem[];
    });
  };

  // Delivery Options Configuration (editable via Pengaturan)
  const deliveryOptions = useMemo<DeliveryOption[]>(
    () =>
      settings?.deliveryOptions && settings.deliveryOptions.length > 0
        ? settings.deliveryOptions
        : DEFAULT_DELIVERY_OPTIONS,
    [settings?.deliveryOptions],
  );

  // Total quantity and total amount
  const totalQty = selectedItems.reduce((acc, it) => acc + it.qty, 0);
  const activeDelivery = deliveryOptions.find((d) => d.key === pickupOption) || deliveryOptions[0];

  // Auto-fallback if currently selected option does not exist or requires more shoes than totalQty
  useEffect(() => {
    const current = deliveryOptions.find((d) => d.key === pickupOption);
    if (!current) {
      setPickupOption(deliveryOptions[0].key);
      return;
    }
    if (current.minShoes && totalQty < current.minShoes) {
      const eligible = deliveryOptions.find((o) => !o.minShoes || totalQty >= o.minShoes) || deliveryOptions[0];
      if (eligible.key !== pickupOption) {
        setPickupOption(eligible.key);
      }
    }
  }, [totalQty, pickupOption, deliveryOptions]);

  // Load existing order when editing
  useEffect(() => {
    if (!editOrderId) return;
    let active = true;
    void repo.getOrder(editOrderId).then((ord) => {
      if (!active || !ord) return;
      setEditingOrder(ord);
      setCustId(ord.customerId || null);
      setCustName(ord.customerName || 'Pelanggan Umum');
      setCustPhone(ord.customerPhone || '-');
      setGeneralShoeName(ord.brand === 'Sepatu Pelanggan' ? '' : (ord.brand || ''));
      setExtraNotes(ord.conditionNotes === 'Kondisi standar' ? '' : (ord.conditionNotes || ''));
      const parfumFromNotes = ord.internalNotes?.match(/Parfum:\s*([^|]+)/i)?.[1]?.trim();
      setSelectedParfum(ord.fragranceName || parfumFromNotes || 'Tanpa Parfum');
      if (ord.estimateSource === 'manual') setIsPriority(true);
      if (ord.estimatedAt) {
        const d = new Date(ord.estimatedAt);
        if (!Number.isNaN(d.getTime())) {
          setCustomEstimateAt(toLocalDatetimeInput(d));
          setEstimateEdited(true);
        }
      }
      const matchedDelivery =
        deliveryOptions.find((opt) => ord.internalNotes?.includes(opt.title)) ||
        (ord.internalNotes?.includes('Gratis') ? deliveryOptions.find((o) => o.extraFee === 0 && Boolean(o.minShoes)) : undefined) ||
        (ord.internalNotes?.includes('10.000') ? deliveryOptions.find((o) => o.extraFee === 10000) : undefined) ||
        (ord.internalNotes?.includes('20.000') ? deliveryOptions.find((o) => o.extraFee === 20000) : undefined);
      if (matchedDelivery) setPickupOption(matchedDelivery.key);
      if (ord.services && ord.services.length > 0) {
        const consumedItemIndices = new Set<number>();
        setSelectedItems(
          ord.services.map((s, idx) => {
            const qty = s.priceMin > 0 ? Math.max(1, Math.round(s.price / s.priceMin)) : 1;
            const matchedShoes: ShoeDetail[] = [];
            (ord.items || []).forEach((it, itemIdx) => {
              if (consumedItemIndices.has(itemIdx)) return;
              const matchesSvc =
                it.model === s.name || it.services?.some((sv) => sv.serviceId === s.serviceId || sv.name === s.name);
              if (matchesSvc && matchedShoes.length < qty) {
                consumedItemIndices.add(itemIdx);
                matchedShoes.push({
                  brand: it.brand || '',
                  notes: it.conditionNotes || '',
                });
              }
            });
            const fallbackBrand = ord.items?.[idx]?.brand || (ord.brand === 'Sepatu Pelanggan' ? '' : ord.brand) || '';
            const fallbackNotes = ord.items?.[idx]?.conditionNotes || '';
            const shoeDetails = Array.from({ length: qty }, (_, i) => matchedShoes[i] || { brand: i === 0 ? fallbackBrand : '', notes: i === 0 ? fallbackNotes : '' });
            return {
              id: `edit-${idx}-${s.serviceId || idx}`,
              serviceId: s.serviceId || `svc-${idx}`,
              category: CAT_MAP[s.category] || 'Main Services',
              rawCategory: s.category,
              name: s.name,
              price: s.priceMin || s.price,
              durationDays: s.durationMinDays || 2,
              expressHours: s.expressHours ?? null,
              qty,
              itemBrand: shoeDetails.find((sh) => sh.brand)?.brand || fallbackBrand,
              notes: shoeDetails.find((sh) => sh.notes)?.notes || fallbackNotes,
              shoeDetails,
            };
          }),
        );
      }
    });
    return () => {
      active = false;
    };
  }, [editOrderId]);

  const totalAmount = useMemo(() => {
    let sum = selectedItems.reduce((acc, it) => acc + it.price * it.qty, 0);
    sum += activeDelivery.extraFee;
    return sum;
  }, [selectedItems, activeDelivery]);

  const autoEstimatedDate = useMemo(() => {
    const base = editingOrder ? new Date(editingOrder.receivedAt) : new Date();
    const expressHrs = selectedItems
      .map((s) => s.expressHours)
      .filter((h): h is number => h != null && h > 0);
    if (expressHrs.length > 0) {
      const minHours = Math.min(...expressHrs);
      return new Date(base.getTime() + minHours * 3600 * 1000);
    }
    const maxDays = selectedItems.length > 0 ? Math.max(...selectedItems.map((s) => s.durationDays || 2), 1) : 2;
    return new Date(base.getTime() + maxDays * 24 * 3600 * 1000);
  }, [selectedItems, editingOrder]);

  useEffect(() => {
    if (!estimateEdited && !editOrderId) {
      setCustomEstimateAt(toLocalDatetimeInput(autoEstimatedDate));
    }
  }, [autoEstimatedDate, estimateEdited, editOrderId]);

  const parfumOptions = useMemo(() => {
    const base = ['Tanpa Parfum', ...(dbFragrances || []).map((f) => f.name)];
    if (selectedParfum && !base.includes(selectedParfum)) {
      base.push(selectedParfum);
    }
    return base;
  }, [dbFragrances, selectedParfum]);

  // Handle final order creation (Image 5)
  const handleCreateTransaction = async () => {
    if (selectedItems.length === 0) {
      alert('Pilih minimal 1 layanan sebelum membuat transaksi');
      return;
    }

    setSubmitting(true);
    try {
      const now = new Date();
      const parsedCustom = customEstimateAt ? new Date(customEstimateAt) : null;
      const finalEstDate =
        parsedCustom && !Number.isNaN(parsedCustom.getTime()) ? parsedCustom : autoEstimatedDate;
      const isManualEst = isPriority || estimateEdited;

      // Map selected items to OrderServiceLine
      const serviceLines = selectedItems.map((s) => {
        const matched = dbServices?.find((db) => db.id === s.serviceId || db.name.toLowerCase() === s.name.toLowerCase());
        return {
          serviceId: matched?.id || s.serviceId,
          name: s.name,
          price: s.price * s.qty,
          priceMin: s.price,
          priceMax: matched?.priceMax ?? null,
          category: s.rawCategory,
          workloadWeight: matched?.workloadWeight ?? 1,
          durationMinDays: s.durationDays,
          durationMaxDays: matched?.durationMaxDays ?? s.durationDays,
          expressHours: s.expressHours ?? null,
        };
      });

      const firstItem = selectedItems[0];
      const primaryShoeName =
        generalShoeName.trim() ||
        selectedItems.flatMap((s) => s.shoeDetails || []).find((sh) => sh.brand)?.brand ||
        selectedItems.find((s) => s.itemBrand)?.itemBrand ||
        'Sepatu Pelanggan';

      const expandedItems: Order['items'] = [];
      let itemSeq = 1;
      selectedItems.forEach((s) => {
        for (let i = 0; i < s.qty; i++) {
          const shoe = s.shoeDetails?.[i];
          const shoeBrand = shoe?.brand?.trim() || (s.qty > 1 ? `${primaryShoeName} #${i + 1}` : primaryShoeName);
          const shoeNotes = shoe?.notes?.trim() || extraNotes;
          expandedItems.push({
            id: `item-${itemSeq++}`,
            itemType: s.category,
            brand: shoeBrand,
            model: s.name,
            color: '',
            conditionNotes: shoeNotes,
            services: [
              {
                serviceId: s.serviceId,
                name: s.name,
                price: s.price,
                priceMin: s.price,
                priceMax: null,
                category: s.rawCategory,
                workloadWeight: 1,
                durationMinDays: s.durationDays,
                durationMaxDays: s.durationDays,
                expressHours: s.expressHours ?? null,
              },
            ],
          });
        }
      });

      const payload: OrderInput = {
        customer: {
          id: custId,
          name: custName,
          phone: custPhone,
        },
        items: expandedItems,
        itemType: firstItem.category,
        brand: primaryShoeName,
        model: selectedItems.map((s) => s.name).join(', '),
        color: '',
        conditionNotes: extraNotes || 'Kondisi standar',
        services: serviceLines,
        products: [],
        fragranceId: dbFragrances?.find((f) => f.name === selectedParfum)?.id ?? null,
        fragranceName: selectedParfum,
        receivedAt: editingOrder ? editingOrder.receivedAt : now.toISOString(),
        estimate: {
          earliestAt: finalEstDate.toISOString(),
          estimatedAt: finalEstDate.toISOString(),
          source: isManualEst ? 'manual' : 'auto',
          autoAt: autoEstimatedDate.toISOString(),
          reason: isPriority
            ? 'Pesanan Prioritas Pelanggan'
            : estimateEdited
              ? 'Disesuaikan manual oleh kasir'
              : 'Standar pengerjaan',
        },
        payment: editingOrder
          ? {
              method: editingOrder.payment.method,
              status: editingOrder.payment.status,
              paidAt: editingOrder.payment.paidAt,
              confirmed: editingOrder.payment.status === 'lunas',
            }
          : {
              method: 'tunai',
              status: 'belum_lunas',
              paidAt: null,
              confirmed: false,
            },
        internalNotes: `Parfum: ${selectedParfum} | Layanan: ${activeDelivery.title}`,
      };

      const created = editOrderId
        ? await repo.updateOrder(editOrderId, payload)
        : await repo.createOrder(payload);

      setCreatedOrder(created);
      setSuccessModalOpen(true);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal membuat transaksi');
    } finally {
      setSubmitting(false);
    }
  };

  // Dynamic catalog synchronized with ServicesAdminPage (dbServices) & SEED_SERVICES fallback
  const catalogServices = useMemo<ServiceDef[]>(() => {
    const source = dbServices && dbServices.length > 0 ? dbServices : SEED_SERVICES;
    return source.map((s, idx) => ({
      id: 'id' in s && typeof s.id === 'string' ? s.id : `seed-${idx}`,
      category: CAT_MAP[s.category] || 'Main Services',
      rawCategory: s.category,
      name: s.name,
      price: s.priceMin,
      priceMax: s.priceMax,
      days: s.durationMinDays || 2,
      daysMax: s.durationMaxDays || s.durationMinDays || 2,
      expressHours: s.expressHours,
      description: s.description,
    }));
  }, [dbServices]);

  // Filtered catalog services
  const filteredCatalog = useMemo(() => {
    if (!search.trim()) return catalogServices;
    const q = search.toLowerCase();
    return catalogServices.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        (s.description && s.description.toLowerCase().includes(q))
    );
  }, [search, catalogServices]);

  const renderCategoryIcon = (catName: string, svcName?: string) => {
    const lower = (svcName || '').toLowerCase();
    if (lower.includes('bag') || lower.includes('tas')) {
      return <BagIllustration size={22} color="#001b3a" />;
    }
    if (lower.includes('hat') || lower.includes('topi')) {
      return <CapIllustration size={22} color="#001b3a" />;
    }
    if (lower.includes('helmet') || lower.includes('helm')) {
      return <HelmetIllustration size={22} color="#001b3a" />;
    }
    if (catName === 'Express Services' || catName === 'Additional Services') {
      return <SparklesIllustration size={22} color="#bf2f3b" />;
    }
    return <SneakerIllustration width={38} height={24} />;
  };

  const formatSvcPrice = (svc: ServiceDef) => {
    const prefix = svc.rawCategory === 'express' ? '+' : '';
    if (svc.priceMax && svc.priceMax > svc.price) {
      return `${prefix}${svc.price.toLocaleString('id-ID')} - ${svc.priceMax.toLocaleString('id-ID')}`;
    }
    return `${prefix}${svc.price.toLocaleString('id-ID')}`;
  };

  const formatSvcDuration = (svc: ServiceDef) => {
    if (svc.expressHours) {
      return `${svc.expressHours} Jam • Express`;
    }
    if (svc.daysMax && svc.daysMax > svc.days) {
      return `${svc.days}–${svc.daysMax} Hari • Satuan`;
    }
    return `${svc.days} Hari • Satuan`;
  };

  return (
    <div style={{ maxWidth: '480px', margin: '0 auto', background: '#f8fafc', minHeight: '100vh', padding: '12px 16px 130px' }}>
      {/* ======================================================== */}
      {/* SCREEN 1: PILIH LAYANAN (Persis Foto Bilas 1, 2, 3)      */}
      {/* ======================================================== */}
      {screenMode === 'catalog' && (
        <div className="stack" style={{ gap: '14px' }}>
          {/* Top Bar: Back & Title */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '4px' }}>
            <button
              type="button"
              aria-label="Kembali"
              onClick={() => {
                if (editOrderId) {
                  navigate(`/admin/orders/${editOrderId}`);
                } else if (custId) {
                  navigate(`/admin/customers?selectedId=${custId}`);
                } else {
                  navigate('/admin/orders');
                }
              }}
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: '#f1f5f9',
                border: '1px solid #e2e8f0',
                color: '#001b3a',
                cursor: 'pointer',
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ArrowLeftIcon size={20} color="#001b3a" />
            </button>
            <h1 style={{ margin: 0, fontSize: '1.24rem', fontWeight: 800, color: '#0f172a' }}>
              {editOrderId ? 'Edit Pesanan' : 'Pilih Layanan'}
            </h1>
          </div>

          {/* Search Bar Persis Foto 1 */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              background: '#ffffff',
              borderRadius: '999px',
              border: '1px solid #cbd5e1',
              padding: '8px 16px',
            }}
          >
            <SearchIcon size={18} color="#94a3b8" />
            <input
              type="text"
              placeholder="Pencarian"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%', fontSize: '0.9rem' }}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 0 }}
              >
                <CloseIcon size={16} />
              </button>
            )}
          </div>

          {/* Category Accordion List Persis Foto 1 */}
          <div className="stack" style={{ gap: '4px' }}>
            {CATEGORIES.map((cat) => {
              const isExpanded = expandedCats[cat.name] || search.trim().length > 0;
              const catServices = filteredCatalog.filter((s) => s.category === cat.name);

              if (search.trim() && catServices.length === 0) return null;

              return (
                <div key={cat.name} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  {/* Category Header Row */}
                  <div
                    onClick={() => toggleCat(cat.name)}
                    style={{
                      padding: '12px 4px 6px',
                      cursor: 'pointer',
                      userSelect: 'none',
                    }}
                  >
                    <div style={{ fontSize: '1.02rem', fontWeight: 800, color: '#0f172a' }}>
                      {cat.name}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: '#64748b' }}>{cat.sub}</div>
                  </div>

                  {/* Expanded Service Items */}
                  {isExpanded && (
                    <div className="stack" style={{ gap: '10px', padding: '10px 0 16px' }}>
                      {catServices.map((svc) => {
                        const existing = selectedItems.find((x) => x.serviceId === svc.id);
                        return (
                          <div
                            key={svc.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '12px 14px',
                              background: '#ffffff',
                              border: '1px solid #e2e8f0',
                              borderRadius: '16px',
                              boxShadow: '0 1px 4px rgba(0,0,0,0.02)',
                            }}
                          >
                            {/* Left: Thumbnail & Details */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                              <div
                                style={{
                                  width: '46px',
                                  height: '46px',
                                  borderRadius: '12px',
                                  background: '#f8fafc',
                                  border: '1px solid #e2e8f0',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                {renderCategoryIcon(svc.category, svc.name)}
                              </div>
                              <div>
                                <strong style={{ display: 'block', fontSize: '0.94rem', color: '#0f172a' }}>
                                  {svc.name}
                                </strong>
                                <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#001b3a', margin: '2px 0' }}>
                                  {formatSvcPrice(svc)}
                                </div>
                                <span style={{ fontSize: '0.74rem', color: '#64748b' }}>
                                  {formatSvcDuration(svc)}
                                </span>
                              </div>
                            </div>

                            {/* Right: Tambah Button or Item Count Pill (Persis Foto 1 & 3) */}
                            <div>
                              {existing ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenAddModal(svc)}
                                    style={{
                                      width: '28px',
                                      height: '28px',
                                      borderRadius: '50%',
                                      background: '#001b3a',
                                      color: '#ffffff',
                                      border: 'none',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    <PlusIcon size={14} color="#ffffff" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenAddModal(svc)}
                                    style={{
                                      background: '#bf2f3b',
                                      color: '#ffffff',
                                      border: 'none',
                                      borderRadius: '999px',
                                      padding: '6px 14px',
                                      fontSize: '0.8rem',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                      boxShadow: '0 2px 8px rgba(191, 47, 59, 0.25)',
                                    }}
                                  >
                                    {existing.qty} items
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleOpenAddModal(svc)}
                                  style={{
                                    background: '#001b3a',
                                    color: '#ffffff',
                                    border: 'none',
                                    borderRadius: '999px',
                                    padding: '7px 18px',
                                    fontSize: '0.82rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    boxShadow: '0 2px 8px rgba(0, 27, 58, 0.2)',
                                  }}
                                >
                                  Tambah
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Sticky Bottom Bar: Lanjutkan X Layanan (Persis Foto 3) */}
          {totalQty > 0 && (
            <div className="admin-sticky-bottom-bar">
              <button
                type="button"
                onClick={() => setScreenMode('confirm')}
                style={{
                  width: '100%',
                  background: 'linear-gradient(135deg, #001b3a 0%, #0a2548 100%)',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '14px',
                  padding: '14px',
                  fontSize: '0.98rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: '0 4px 14px rgba(0, 27, 58, 0.35)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                <span>Lanjutkan {totalQty} Layanan</span>
                <ChevronRightIcon size={18} color="#ffffff" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 1: TAMBAH LAYANAN SATUAN (Persis Foto Bilas 2)     */}
      {/* ======================================================== */}
      {activeModalSvc && (
        <ModalPortal>
        <div className="modal-backdrop" onClick={() => setActiveModalSvc(null)} style={{ zIndex: 9000 }}>
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '380px', width: '92%', borderRadius: '20px', padding: '20px' }}
          >
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800, color: '#0f172a' }}>
                Tambah Layanan Satuan
              </h3>
              <button
                type="button"
                onClick={() => setActiveModalSvc(null)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
              >
                <CloseIcon size={18} color="#bf2f3b" />
              </button>
            </div>

            {/* Service Title & Counter Row */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <div>
                <strong style={{ display: 'block', fontSize: '0.92rem', textTransform: 'uppercase', color: '#0f172a' }}>
                  {activeModalSvc.name}
                </strong>
                <span style={{ fontSize: '0.85rem', color: '#64748b' }}>
                  {formatSvcPrice(activeModalSvc)}
                </span>
              </div>

              {/* Counter Pill */}
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  border: '1.5px solid #001b3a',
                  borderRadius: '999px',
                  padding: '2px 10px',
                  gap: '12px',
                }}
              >
                <button
                  type="button"
                  onClick={() => setModalQtySafe(modalQty - 1)}
                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, display: 'flex' }}
                >
                  <MinusIcon size={14} color="#001b3a" />
                </button>
                <span style={{ fontWeight: 800, fontSize: '0.92rem', minWidth: '16px', textAlign: 'center', color: '#001b3a' }}>
                  {modalQty}
                </span>
                <button
                  type="button"
                  onClick={() => setModalQtySafe(modalQty + 1)}
                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, display: 'flex' }}
                >
                  <PlusIcon size={14} color="#001b3a" />
                </button>
              </div>
            </div>

            {/* Tab Pill per Sepatu (Muncul saat qty >= 2 agar bebas scroll) */}
            {modalQty > 1 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  overflowX: 'auto',
                  marginBottom: '12px',
                  paddingBottom: '4px',
                }}
              >
                {Array.from({ length: modalQty }, (_, i) => {
                  const isFilled = Boolean(modalShoes[i]?.brand.trim() || modalShoes[i]?.notes.trim());
                  const isActive = activeShoeTab === i;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setActiveShoeTab(i)}
                      style={{
                        flexShrink: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '5px 12px',
                        borderRadius: '999px',
                        fontSize: '0.78rem',
                        fontWeight: isActive ? 700 : 600,
                        border: isActive ? '1.5px solid #001b3a' : '1px solid #cbd5e1',
                        background: isActive ? '#001b3a' : '#f8fafc',
                        color: isActive ? '#ffffff' : '#334155',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <span>Sepatu {i + 1}</span>
                      {isFilled && (
                        <span style={{ fontSize: '0.72rem', color: isActive ? '#86efac' : '#16a34a', fontWeight: 800 }}>
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Field: Nama / Merk Sepatu */}
            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#001b3a', marginBottom: '4px' }}>
                Nama / Merk Sepatu{modalQty > 1 ? ` #${activeShoeTab + 1}` : ''}
              </label>
              <input
                type="text"
                placeholder="Misalnya : Nike Air Jordan 1 / Converse 70s"
                value={modalShoes[activeShoeTab]?.brand || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setModalShoes((prev) => {
                    const next = resizeShoes(prev, modalQty);
                    next[activeShoeTab] = { ...next[activeShoeTab], brand: val };
                    return next;
                  });
                }}
                style={{
                  width: '100%',
                  background: '#f8fafc',
                  border: '1.5px solid #cbd5e1',
                  borderRadius: '10px',
                  padding: '10px 12px',
                  fontSize: '0.86rem',
                  color: '#0f172a',
                  fontWeight: 600,
                }}
              />
            </div>

            {/* Field: Keterangan */}
            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>
                Keterangan{modalQty > 1 ? ` #${activeShoeTab + 1}` : ''}
              </label>
              <input
                type="text"
                placeholder="Misalnya : Upper kotor pekat, insole kuning"
                value={modalShoes[activeShoeTab]?.notes || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setModalShoes((prev) => {
                    const next = resizeShoes(prev, modalQty);
                    next[activeShoeTab] = { ...next[activeShoeTab], notes: val };
                    return next;
                  });
                }}
                style={{
                  width: '100%',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  padding: '10px 12px',
                  fontSize: '0.86rem',
                }}
              />
            </div>

            {/* Total Harga */}
            <div style={{ fontSize: '0.92rem', fontWeight: 600, color: '#0f172a', marginBottom: '18px' }}>
              Total Harga : {(activeModalSvc.price * modalQty).toLocaleString('id-ID')}
            </div>

            {/* Bottom Actions: Trash & Simpan */}
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
              <button
                type="button"
                onClick={handleDeleteModalItem}
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '12px',
                  background: '#fef2f2',
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
                title="Hapus Layanan"
              >
                <TrashIcon size={20} color="#bf2f3b" />
              </button>
              <button
                type="button"
                onClick={handleSaveModalItem}
                style={{
                  flex: 1,
                  background: '#001b3a',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '12px',
                  padding: '12px',
                  fontWeight: 800,
                  fontSize: '0.92rem',
                  cursor: 'pointer',
                  boxShadow: '0 4px 12px rgba(0, 27, 58, 0.25)',
                }}
              >
                Simpan
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ======================================================== */}
      {/* SCREEN 2: KONFIRMASI PESANAN (Persis Foto Bilas 6, 7)     */}
      {/* ======================================================== */}
      {screenMode === 'confirm' && (
        <div className="stack" style={{ gap: '12px' }}>
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '2px' }}>
            <button
              type="button"
              aria-label="Kembali"
              onClick={() => setScreenMode('catalog')}
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: '#f1f5f9',
                border: '1px solid #e2e8f0',
                color: '#001b3a',
                cursor: 'pointer',
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ArrowLeftIcon size={20} color="#001b3a" />
            </button>
            <span style={{ fontWeight: 800, fontSize: '1.12rem', color: '#001b3a', letterSpacing: '-0.03em' }}>
              Soleful Soaks!
            </span>
            <div style={{ width: '36px' }} />
          </div>

          <h1 style={{ margin: '0 0 4px', fontSize: '1.18rem', fontWeight: 800, color: '#0f172a' }}>
            Konfirmasi Pesanan
          </h1>

          {/* Customer Card */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              border: '1px solid #e2e8f0',
              padding: '14px 16px',
              boxShadow: '0 1px 4px rgba(0,0,0,0.02)',
            }}
          >
            <strong style={{ display: 'block', fontSize: '0.98rem', color: '#0f172a' }}>
              {custName}
            </strong>
            <span style={{ fontSize: '0.82rem', color: '#64748b' }}>
              {custPhone === '-' ? 'Tanpa Nomor Telepon' : custPhone}
            </span>
          </div>

          {/* 1. Layanan Antar Jemput */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              border: '1px solid #e2e8f0',
              padding: '14px 16px',
              position: 'relative',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <TruckIcon size={20} color="#001b3a" />
                <strong style={{ fontSize: '0.92rem', color: '#0f172a' }}>Layanan Antar Jemput</strong>
              </div>

              {/* Custom Branded Selector - matches Bilas / Solecare red & navy theme */}
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setPickupDropdownOpen((prev) => !prev)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: '#f8fafc',
                    border: '1.5px solid #cbd5e1',
                    borderRadius: '12px',
                    padding: '10px 14px',
                    fontSize: '0.86rem',
                    fontWeight: 600,
                    color: '#0f172a',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ textAlign: 'left' }}>
                    <div>{activeDelivery.title}</div>
                    {activeDelivery.sub && (
                      <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 500, marginTop: '1px' }}>
                        {activeDelivery.sub}
                      </div>
                    )}
                  </div>
                  <span
                    style={{
                      display: 'flex',
                      transform: pickupDropdownOpen ? 'rotate(180deg)' : 'none',
                      transition: 'transform 0.2s ease',
                      color: '#64748b',
                      marginLeft: '8px',
                      flexShrink: 0,
                    }}
                  >
                    <ChevronDownIcon size={16} />
                  </span>
                </button>

                {/* Dropdown Menu Popup */}
                {pickupDropdownOpen && (
                  <>
                    <div
                      style={{
                        position: 'fixed',
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        zIndex: 40,
                      }}
                      onClick={() => setPickupDropdownOpen(false)}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        top: 'calc(100% + 6px)',
                        left: 0,
                        right: 0,
                        background: '#ffffff',
                        borderRadius: '14px',
                        border: '1px solid #e2e8f0',
                        boxShadow: '0 8px 24px rgba(0, 27, 58, 0.12)',
                        padding: '6px',
                        zIndex: 50,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      {deliveryOptions.map((opt) => {
                        const isSelected = pickupOption === opt.key;
                        const isDisabled = opt.minShoes ? totalQty < opt.minShoes : false;

                        return (
                          <button
                            key={opt.key}
                            type="button"
                            disabled={isDisabled}
                            onClick={() => {
                              if (!isDisabled) {
                                setPickupOption(opt.key);
                                setPickupDropdownOpen(false);
                              }
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '10px 12px',
                              borderRadius: '10px',
                              border: 'none',
                              background: isSelected ? '#fee2e2' : isDisabled ? '#f8fafc' : 'transparent',
                              color: isSelected ? '#9e242e' : isDisabled ? '#94a3b8' : '#334155',
                              fontSize: '0.86rem',
                              fontWeight: isSelected ? 700 : 500,
                              cursor: isDisabled ? 'not-allowed' : 'pointer',
                              textAlign: 'left',
                              opacity: isDisabled ? 0.65 : 1,
                              transition: 'all 0.15s ease',
                            }}
                          >
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <span>{opt.title}</span>
                                {opt.extraFee > 0 && !opt.title.includes('Rp') && (
                                  <span style={{ fontSize: '0.7rem', padding: '1px 6px', borderRadius: '4px', background: '#fee2e2', color: '#991b1b', fontWeight: 700 }}>
                                    +{rupiah(opt.extraFee)}
                                  </span>
                                )}
                                {isDisabled && opt.minShoes && (
                                  <span style={{ fontSize: '0.7rem', padding: '1px 6px', borderRadius: '4px', background: '#e2e8f0', color: '#64748b', fontWeight: 600 }}>
                                    Min. {opt.minShoes} Sepatu
                                  </span>
                                )}
                              </div>
                              {opt.sub && (
                                <div style={{ fontSize: '0.74rem', color: isSelected ? '#b91c1c' : '#64748b', marginTop: '2px' }}>
                                  {opt.sub}
                                </div>
                              )}
                            </div>

                            {isSelected && (
                              <span
                                style={{
                                  width: '16px',
                                  height: '16px',
                                  borderRadius: '50%',
                                  background: '#bf2f3b',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                  marginLeft: '8px',
                                }}
                              >
                                <CheckIcon size={10} color="#ffffff" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 2. Jadikan Prioritas with toggle switch */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              border: '1px solid #e2e8f0',
              padding: '14px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span
                style={{
                  width: '26px',
                  height: '26px',
                  borderRadius: '50%',
                  background: '#bf2f3b',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 2px 6px rgba(191, 47, 59, 0.3)',
                }}
              >
                <StarIcon size={14} color="#ffffff" />
              </span>
              <strong style={{ fontSize: '0.92rem', color: '#0f172a' }}>Jadikan Prioritas</strong>
              <button
                type="button"
                onClick={() => setPriorityModalOpen(true)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#94a3b8',
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  padding: '0 2px',
                }}
              >
                ⓘ
              </button>
            </div>

            {/* Switch Toggle */}
            <label style={{ position: 'relative', display: 'inline-block', width: '44px', height: '24px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={isPriority}
                onChange={(e) => setIsPriority(e.target.checked)}
                style={{ opacity: 0, width: 0, height: 0 }}
              />
              <span
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  backgroundColor: isPriority ? '#bf2f3b' : '#cbd5e1',
                  borderRadius: '24px',
                  transition: '0.2s',
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    content: '""',
                    height: '18px',
                    width: '18px',
                    left: isPriority ? '22px' : '3px',
                    bottom: '3px',
                    backgroundColor: '#ffffff',
                    borderRadius: '50%',
                    transition: '0.2s',
                  }}
                />
              </span>
            </label>
          </div>

          {/* 3. Detail Pesanan */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              border: '1px solid #e2e8f0',
              padding: '14px 16px',
            }}
          >
            <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0f172a', marginBottom: '12px' }}>
              Detail Pesanan
            </div>

            <div className="stack" style={{ gap: '10px' }}>
              {selectedItems.map((it) => (
                <div
                  key={it.serviceId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    borderBottom: '1px solid #f1f5f9',
                    paddingBottom: '8px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{ width: '44px', height: '44px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {renderCategoryIcon(it.category, it.name)}
                    </div>
                    <div
                      onClick={() =>
                        handleOpenAddModal({
                          id: it.serviceId,
                          category: it.category,
                          rawCategory: it.rawCategory,
                          name: it.name,
                          price: it.price,
                          days: it.durationDays,
                          expressHours: it.expressHours,
                        })
                      }
                      style={{ cursor: 'pointer' }}
                    >
                      <strong style={{ display: 'block', fontSize: '0.9rem', color: '#0f172a' }}>
                        {it.name}
                      </strong>
                      {it.qty > 1 && it.shoeDetails && it.shoeDetails.some((sh) => sh.brand || sh.notes) ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', margin: '3px 0' }}>
                          {it.shoeDetails.map((sh, sIdx) => (
                            <span
                              key={sIdx}
                              style={{
                                fontSize: '0.73rem',
                                fontWeight: 700,
                                color: '#bf2f3b',
                                background: '#fff1f2',
                                border: '1px solid #fecdd3',
                                borderRadius: '6px',
                                padding: '1px 6px',
                              }}
                            >
                              #{sIdx + 1} {sh.brand || 'Sepatu'}
                              {sh.notes ? ` (${sh.notes})` : ''}
                            </span>
                          ))}
                        </div>
                      ) : (
                        it.itemBrand && (
                          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#bf2f3b', display: 'block' }}>
                            👟 {it.itemBrand}
                            {it.notes ? ` • ${it.notes}` : ''}
                          </span>
                        )
                      )}
                      <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                        {it.price.toLocaleString('id-ID')} • {it.expressHours ? `${it.expressHours} Jam` : `${it.durationDays} Hari`} • Tap untuk edit detail
                      </span>
                    </div>
                  </div>

                  {/* Counter Pill */}
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      border: '1.5px solid #001b3a',
                      borderRadius: '999px',
                      padding: '2px 8px',
                      gap: '8px',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleUpdateItemQty(it.serviceId, -1)}
                      style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, display: 'flex' }}
                    >
                      <MinusIcon size={12} color="#001b3a" />
                    </button>
                    <span style={{ fontWeight: 800, fontSize: '0.85rem', minWidth: '14px', textAlign: 'center', color: '#001b3a' }}>
                      {it.qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleUpdateItemQty(it.serviceId, 1)}
                      style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, display: 'flex' }}
                    >
                      <PlusIcon size={12} color="#001b3a" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setScreenMode('catalog')}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#001b3a',
                fontSize: '0.85rem',
                fontWeight: 700,
                marginTop: '12px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: 0,
              }}
            >
              <PlusIcon size={14} color="#001b3a" /> Layanan
            </button>
          </div>

          {/* 4. Identitas & Nama Sepatu */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              border: '1px solid #e2e8f0',
              padding: '14px 16px',
            }}
          >
            <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0f172a', marginBottom: '6px' }}>
              Nama / Merk Sepatu
            </div>
            <input
              type="text"
              placeholder="Misalnya : Nike Air Jordan 1 / Converse 70s Parchment White"
              value={generalShoeName}
              onChange={(e) => setGeneralShoeName(e.target.value)}
              style={{
                width: '100%',
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: '10px',
                padding: '10px 12px',
                fontSize: '0.85rem',
                fontWeight: 600,
                color: '#0f172a',
              }}
            />
          </div>

          {/* 5. Pilihan Parfum */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              border: '1px solid #e2e8f0',
              padding: '14px 16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
              <span style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0f172a' }}>
                Pilihan Parfum
              </span>
              <span style={{ fontSize: '0.72rem', color: '#64748b' }}>Sesuai katalog pewangi</span>
            </div>
            <div className="stack" style={{ gap: '8px', fontSize: '0.85rem' }}>
              {parfumOptions.map((p) => (
                <label key={p} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input
                    type="radio"
                    name="parfum"
                    value={p}
                    checked={selectedParfum === p}
                    onChange={(e) => setSelectedParfum(e.target.value)}
                    style={{ accentColor: '#bf2f3b' }}
                  />
                  <span>{p}</span>
                </label>
              ))}
            </div>
          </div>

          {/* 5b. Estimasi Selesai (Bisa Diubah) */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              border: '1px solid #e2e8f0',
              padding: '14px 16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
              <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0f172a' }}>
                Estimasi Selesai
              </div>
              {estimateEdited && (
                <button
                  type="button"
                  onClick={() => {
                    setEstimateEdited(false);
                    setCustomEstimateAt(toLocalDatetimeInput(autoEstimatedDate));
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#bf2f3b',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Reset Otomatis
                </button>
              )}
            </div>
            <input
              type="datetime-local"
              value={customEstimateAt}
              onChange={(e) => {
                setCustomEstimateAt(e.target.value);
                setEstimateEdited(true);
              }}
              style={{
                width: '100%',
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: '10px',
                padding: '10px 12px',
                fontSize: '0.85rem',
                fontWeight: 600,
                color: '#0f172a',
              }}
            />
            <span style={{ fontSize: '0.72rem', color: '#64748b', display: 'block', marginTop: '6px' }}>
              Otomatis dihitung dari durasi layanan, namun bisa diubah manual sesuai kesepakatan dengan pelanggan.
            </span>
          </div>

          {/* 5. Informasi Tambahan */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              border: '1px solid #e2e8f0',
              padding: '14px 16px',
            }}
          >
            <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0f172a', marginBottom: '6px' }}>
              Informasi Tambahan
            </div>
            <input
              type="text"
              placeholder="Misalnya : Upper kotor pekat, jangan disikat kasar"
              value={extraNotes}
              onChange={(e) => setExtraNotes(e.target.value)}
              style={{
                width: '100%',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '10px',
                padding: '10px 12px',
                fontSize: '0.85rem',
              }}
            />
          </div>

          {/* 6. Pilih Promo */}
          <div
            onClick={() => alert('Tidak ada voucher promo aktif')}
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              border: '1px solid #e2e8f0',
              padding: '14px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              cursor: 'pointer',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <TagIcon size={18} color="#bf2f3b" />
              <strong style={{ fontSize: '0.9rem', color: '#0f172a' }}>Pilih Promo</strong>
            </div>
            <span style={{ color: '#94a3b8', fontSize: '1.2rem' }}>›</span>
          </div>

          {/* 7. Informasi Tagihan */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              border: '1px solid #e2e8f0',
              padding: '14px 16px',
            }}
          >
            <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0f172a', marginBottom: '8px' }}>
              Informasi Tagihan
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.88rem', fontWeight: 800, color: '#0f172a' }}>TOTAL</span>
              <span style={{ fontSize: '1.05rem', fontWeight: 800, color: '#001b3a' }}>
                {totalAmount.toLocaleString('id-ID')}
              </span>
            </div>
          </div>

          {/* Sticky Bottom Bar: Total Tagihan & Buat Transaksi (Persis Foto 7) */}
          <div
            className="admin-sticky-bottom-bar"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div>
              <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>Total Tagihan</div>
              <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#bf2f3b', letterSpacing: '-0.3px' }}>
                {totalAmount.toLocaleString('id-ID')}
              </div>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={handleCreateTransaction}
              style={{
                background: '#bf2f3b',
                color: '#ffffff',
                border: 'none',
                borderRadius: '14px',
                padding: '13px 28px',
                fontSize: '0.96rem',
                fontWeight: 800,
                cursor: submitting ? 'not-allowed' : 'pointer',
                boxShadow: '0 4px 14px rgba(191, 47, 59, 0.4)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              {submitting ? 'Memproses...' : editOrderId ? 'Simpan Perubahan' : 'Buat Transaksi'}
            </button>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL: PESANAN PRIORITAS (Persis Foto Bilas 6)           */}
      {/* ======================================================== */}
      {priorityModalOpen && (
        <ModalPortal>
        <div className="modal-backdrop" onClick={() => setPriorityModalOpen(false)} style={{ zIndex: 9000 }}>
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '360px', width: '90%', borderRadius: '18px', padding: '20px', textAlign: 'center' }}
          >
            <h3 style={{ margin: '0 0 10px', fontSize: '1.05rem', fontWeight: 800, color: '#0f172a' }}>
              Pesanan Prioritas
            </h3>
            <p style={{ fontSize: '0.88rem', color: '#64748b', lineHeight: 1.5, margin: '0 0 18px' }}>
              Pesanan prioritas akan diletakkan di daftar teratas antrian agar mendapatkan perhatian khusus dari pegawai
            </p>
            <button
              type="button"
              onClick={() => setPriorityModalOpen(false)}
              style={{
                width: '100%',
                background: '#001b3a',
                color: '#ffffff',
                border: 'none',
                borderRadius: '12px',
                padding: '11px',
                fontWeight: 800,
                fontSize: '0.92rem',
                cursor: 'pointer',
                boxShadow: '0 4px 12px rgba(0, 27, 58, 0.25)',
              }}
            >
              Mengerti
            </button>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ======================================================== */}
      {/* MODAL: TRANSAKSI BERHASIL DISIMPAN (Persis Foto Bilas 5) */}
      {/* ======================================================== */}
      {successModalOpen && createdOrder && (
        <ModalPortal>
        <div className="modal-backdrop" style={{ zIndex: 9005 }}>
          <div
            className="modal-content"
            style={{
              maxWidth: '380px',
              width: '92%',
              borderRadius: '24px',
              padding: '24px 20px',
              textAlign: 'center',
            }}
          >
            {/* Big Green Circle with Checkmark */}
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                background: '#22c55e',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 16px',
                boxShadow: '0 6px 16px rgba(34, 197, 94, 0.35)',
              }}
            >
              <CheckIcon size={32} color="#ffffff" />
            </div>

            <h3 style={{ margin: '0 0 4px', fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
              Transaksi berhasil disimpan.
            </h3>
            <p style={{ fontSize: '0.84rem', color: '#64748b', margin: '0 0 20px' }}>
              Pilih aksi selanjutnya!
            </p>

            {/* 3 Action Buttons Persis Foto 5 */}
            <div className="stack" style={{ gap: '10px' }}>
              {/* 1. Lihat Detail Transaksi */}
              <button
                type="button"
                onClick={() => navigate(`/admin/orders/${createdOrder.id}`)}
                style={{
                  width: '100%',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px',
                  padding: '13px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  fontSize: '0.92rem',
                  fontWeight: 700,
                  color: '#0f172a',
                  cursor: 'pointer',
                }}
              >
                <SearchIcon size={20} color="#001b3a" />
                <span>Lihat Detail Transaksi</span>
              </button>

              {/* 2. Tandai Sudah Lunas */}
              <button
                type="button"
                onClick={async () => {
                  await repo.recordPayment(createdOrder.id, {
                    method: 'tunai',
                    status: 'lunas',
                    paidAt: new Date().toISOString(),
                    confirmed: true,
                  });
                  showToast({
                    title: 'Status Diperbarui',
                    message: 'Pesanan berhasil dicatat LUNAS!',
                    type: 'success',
                  });
                  navigate(`/admin/orders/${createdOrder.id}`);
                }}
                style={{
                  width: '100%',
                  background: '#f0fdf4',
                  border: '1px solid #bbf7d0',
                  borderRadius: '12px',
                  padding: '13px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  fontSize: '0.92rem',
                  fontWeight: 700,
                  color: '#15803d',
                  cursor: 'pointer',
                }}
              >
                <CheckIcon size={20} color="#15803d" />
                <span>Tandai Lunas Sekarang</span>
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Invoice Receipt Modal */}
      {invoiceModalOpen && createdOrder && (
        <InvoiceModal
          order={createdOrder}
          settings={settings || null}
          cashierName="Admin Soleful Soaks!"
          onClose={() => {
            setInvoiceModalOpen(false);
            navigate(`/admin/orders/${createdOrder.id}`);
          }}
        />
      )}
    </div>
  );
};

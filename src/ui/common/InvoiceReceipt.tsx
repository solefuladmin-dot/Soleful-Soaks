import React from 'react';
import type { Order, PublicOrderView, Settings } from '../../data/types';


export type ReceiptTheme = 'color' | 'black';

interface InvoiceReceiptProps {
  order: Order | PublicOrderView;
  settings?: Settings | null;
  cashierName?: string;
  theme?: ReceiptTheme;
  forwardRef?: React.RefObject<HTMLDivElement>;
}

export const InvoiceReceipt: React.FC<InvoiceReceiptProps> = ({
  order,
  settings,
  cashierName,
  theme = 'black',
  forwardRef,
}) => {
  const pad = (n: number) => n.toString().padStart(2, '0');

  const formatReceiptDateTime = (iso: string | null | undefined) => {
    if (!iso) return '-';
    const d = new Date(iso);
    return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };

  const formatReceiptDate = (iso: string | null | undefined) => {
    if (!iso) return '-';
    const d = new Date(iso);
    return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`;
  };

  const formatCurrency = (val: number) => {
    return 'IDR ' + val.toLocaleString('id-ID');
  };

  // Compile list of service items
  interface DisplayItem {
    header: string;
    notes?: string;
    services: { name: string; price: number }[];
  }

  const itemsToDisplay: DisplayItem[] = [];

  if (order.items && order.items.length > 0) {
    order.items.forEach((it) => {
      const header = `${it.brand} ${it.model}${it.color ? ` (${it.color})` : ''}`.trim() || it.itemType || 'Sepatu';
      const itemNote = it.conditionNotes?.trim();
      itemsToDisplay.push({
        header,
        notes: itemNote && itemNote !== 'Kondisi standar' ? itemNote : undefined,
        services: it.services.map((s) => ({ name: s.name, price: s.price })),
      });
    });
  } else {
    const header = `${order.brand} ${order.model}${order.color ? ` (${order.color})` : ''}`.trim() || order.itemType || 'Sepatu';
    itemsToDisplay.push({
      header,
      services: (order.services || []).map((s) => ({ name: s.name, price: s.price })),
    });
  }

  const productsToDisplay = order.products || [];

  const rawAddress = settings?.address?.trim();
  const storeAddress = rawAddress && !rawAddress.includes('Surya Kencana')
    ? rawAddress
    : 'Jl. Mampang Prapatan XV No.32';
  const storePhone = settings?.whatsappNumber ? `Telp. ${settings.whatsappNumber}` : 'Telp. 081292928699';
  const igMatch = settings?.instagramUrl?.match(/instagram\.com\/([^/?#]+)/i)?.[1];
  const igHandle = igMatch ? `@${igMatch}` : '@soleful.soaks';

  const customerName = 'customerName' in order ? order.customerName : order.customerDisplayName;
  const customerPhone = 'customerPhone' in order ? order.customerPhone : '-';
  const cashier = cashierName || ('payment' in order ? order.payment.recordedByName : '') || 'Staff';
  const rawNotes = 'conditionNotes' in order ? (order.conditionNotes || order.internalNotes || '') : '';
  const notes = rawNotes && rawNotes !== '-' ? rawNotes : '';
  const parfumLabel =
    order.fragranceName ||
    ('internalNotes' in order && order.internalNotes
      ? order.internalNotes.match(/Parfum:\s*([^|]+)/i)?.[1]?.trim() || ''
      : '') ||
    'Tanpa Parfum';
  const orderTime = 'createdAt' in order ? (order.receivedAt || order.createdAt) : order.receivedAt;

  const isBlack = theme === 'black';
  const textColor = isBlack ? '#000000' : '#111827';
  const mutedTextColor = isBlack ? '#000000' : '#374151';

  // SVG Dashed Divider to ensure html2canvas renders the lines identically to on-screen preview
  const renderDivider = () => {
    if (isBlack) {
      return (
        <div style={{ width: '100%', margin: '10px 0', lineHeight: 0 }}>
          <svg width="100%" height="2" viewBox="0 0 400 2" preserveAspectRatio="none" style={{ display: 'block', width: '100%', height: '2px' }}>
            <line x1="0" y1="1" x2="400" y2="1" stroke="#000000" strokeWidth="2" strokeDasharray="6 4" />
          </svg>
        </div>
      );
    }
    return (
      <div style={{ width: '100%', margin: '10px 0', lineHeight: 0 }}>
        <svg width="100%" height="3" viewBox="0 0 400 3" preserveAspectRatio="none" style={{ display: 'block', width: '100%', height: '3px' }}>
          <line x1="0" y1="1.5" x2="400" y2="1.5" stroke="#0c2340" strokeWidth="3" strokeDasharray="10 14" />
          <line x1="12" y1="1.5" x2="400" y2="1.5" stroke="#c82d38" strokeWidth="3" strokeDasharray="10 14" />
        </svg>
      </div>
    );
  };

  return (
    <div
      ref={forwardRef}
      className="soleful-receipt-container"
      style={{
        background: '#ffffff',
        color: textColor,
        width: '100%',
        maxWidth: '380px',
        margin: '0 auto',
        padding: '16px 14px',
        fontFamily: "'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, sans-serif",
        boxSizing: 'border-box',
        fontSize: '0.80rem',
        lineHeight: 1.35,
      }}
    >
      {/* 1. Brand Logo & Store Header */}
      <div style={{ textAlign: 'center', marginBottom: '8px' }}>
        <img
          src={isBlack ? '/logo-black.png' : '/logo-color.jpg'}
          alt="Soleful Soaks! Shoes Care"
          style={{
            width: '150px',
            maxWidth: '80%',
            height: 'auto',
            display: 'block',
            margin: '0 auto 4px auto',
            objectFit: 'contain',
          }}
        />
        <div style={{ fontWeight: 600, fontSize: '0.90rem', letterSpacing: '0.01em', marginTop: '2px', color: textColor }}>
          Soleful Soaks!
        </div>
        <div style={{ fontSize: '0.78rem', marginTop: '1px', color: mutedTextColor }}>
          {storeAddress}
        </div>
        <div style={{ fontSize: '0.78rem', marginTop: '1px', color: mutedTextColor, fontWeight: 500 }}>
          {storePhone}
        </div>
      </div>

      {/* Dashed Line Divider */}
      {renderDivider()}

      {/* 2. Order Metadata */}
      <div style={{ fontSize: '0.78rem', lineHeight: 1.45, margin: '6px 0', color: textColor }}>
        <div style={{ display: 'grid', gridTemplateColumns: '110px 10px 1fr' }}>
          <span>No. Resi</span>
          <span>:</span>
          <span style={{ fontWeight: 700 }}>{order.code}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '110px 10px 1fr' }}>
          <span>Tanggal Pesan</span>
          <span>:</span>
          <span style={{ fontWeight: 600 }}>{formatReceiptDateTime(orderTime)}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '110px 10px 1fr' }}>
          <span>Kasir</span>
          <span>:</span>
          <span style={{ fontWeight: 600 }}>{cashier}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '110px 10px 1fr' }}>
          <span>Nama Customer</span>
          <span>:</span>
          <span style={{ fontWeight: 600 }}>{customerName}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '110px 10px 1fr' }}>
          <span>Telp Customer</span>
          <span>:</span>
          <span style={{ fontWeight: 600 }}>{customerPhone}</span>
        </div>
        {order.estimatedAt && (
          <div style={{ display: 'grid', gridTemplateColumns: '110px 10px 1fr' }}>
            <span>Estimasi Selesai</span>
            <span>:</span>
            <span style={{ fontWeight: 600 }}>{formatReceiptDate(order.estimatedAt)}</span>
          </div>
        )}
      </div>

      {/* Dashed Line Divider */}
      {renderDivider()}

      {/* 3. Services List */}
      <div style={{ margin: '6px 0' }}>
        <div style={{ fontWeight: 700, fontSize: '0.84rem', textDecoration: 'underline', marginBottom: '6px', color: textColor }}>
          Jenis Service
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {itemsToDisplay.map((item, idx) => (
            <div key={idx} style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}>
              <div style={{ fontWeight: 600, fontSize: '0.80rem', color: textColor }}>
                {item.header}
              </div>
              {item.notes && (
                <div style={{ fontSize: '0.72rem', color: mutedTextColor, fontStyle: 'italic' }}>
                  Ket: {item.notes}
                </div>
              )}
              {item.services.map((svc, sIdx) => (
                <div key={sIdx} style={{ marginTop: '1px' }}>
                  <div style={{ fontSize: '0.78rem', color: mutedTextColor }}>
                    {svc.name}
                  </div>
                  <div style={{ fontSize: '0.78rem', fontWeight: 600, color: textColor }}>
                    {formatCurrency(svc.price)}
                  </div>
                </div>
              ))}
            </div>
          ))}

          {/* Additional Products */}
          {productsToDisplay.length > 0 && (
            <div style={{ marginTop: '4px', pageBreakInside: 'avoid', breakInside: 'avoid' }}>
              <div style={{ fontWeight: 700, fontSize: '0.82rem', textDecoration: 'underline', marginBottom: '4px', color: textColor }}>
                Produk Tambahan
              </div>
              {productsToDisplay.map((prod, pIdx) => (
                <div key={pIdx} style={{ marginTop: '2px' }}>
                  <div style={{ fontSize: '0.78rem', color: mutedTextColor }}>
                    {prod.name} (x{prod.qty})
                  </div>
                  <div style={{ fontSize: '0.78rem', fontWeight: 600, color: textColor }}>
                    {formatCurrency(prod.subtotal)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Dashed Line Divider */}
      {renderDivider()}

      {/* 4. Total */}
      <div style={{ margin: '6px 0', fontSize: '0.80rem', lineHeight: 1.5, color: textColor }}>
        <div style={{ display: 'grid', gridTemplateColumns: '110px 10px 1fr' }}>
          <span style={{ fontWeight: 700 }}>Total Harga</span>
          <span style={{ fontWeight: 700 }}>:</span>
          <span style={{ fontWeight: 800, fontSize: '0.90rem' }}>{formatCurrency(order.total)}</span>
        </div>
      </div>

      {/* Dashed Line Divider */}
      {renderDivider()}

      {/* 5. Perfume & Notes */}
      <div style={{ margin: '6px 0', fontSize: '0.78rem', lineHeight: 1.45, color: textColor }}>
        <div style={{ display: 'grid', gridTemplateColumns: '110px 10px 1fr' }}>
          <span>Parfume</span>
          <span>:</span>
          <span style={{ fontWeight: 600 }}>{parfumLabel}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '110px 10px 1fr' }}>
          <span>Catatan</span>
          <span>:</span>
          <span>{notes}</span>
        </div>
      </div>

      {/* Dashed Line Divider */}
      {renderDivider()}

      {/* 6. Footer */}
      <div
        style={{
          marginTop: '10px',
          paddingTop: '4px',
          textAlign: 'center',
          pageBreakInside: 'avoid',
          breakInside: 'avoid',
          color: textColor,
        }}
      >
        <div style={{ fontSize: '0.86rem', fontWeight: 700 }}>
          <span style={{ borderBottom: isBlack ? '1.5px solid #000000' : '2px solid #c82d38', paddingBottom: '1px' }}>
            Thank You
          </span>{' '}
          <span style={{ borderBottom: isBlack ? '1.5px solid #000000' : '2px solid #0c2340', paddingBottom: '1px' }}>
            For Trusting
          </span>{' '}
          <span style={{ borderBottom: isBlack ? '1.5px solid #000000' : '2px solid #c82d38', paddingBottom: '1px' }}>
            Us
          </span>
        </div>
        <div style={{ fontSize: '0.80rem', fontWeight: 600, marginTop: '2px' }}>
          <span style={{ borderBottom: isBlack ? '1.5px solid #000000' : '2px solid #0c2340', paddingBottom: '1px' }}>
            To Clean Your Shoes
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginTop: '8px', fontSize: '0.78rem', fontWeight: 600 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect width="20" height="20" x="2" y="2" rx="5" ry="5"/>
            <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/>
            <line x1="17.5" x2="17.51" y1="6.5" y2="6.5"/>
          </svg>
          <span>: {igHandle}</span>
        </div>
      </div>
    </div>
  );
};

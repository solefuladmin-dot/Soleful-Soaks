import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../hooks';
import { repo } from '../../data';
import { fmtDateTime, rupiah, STATUS_LABEL, displayCode, whatsappLink } from '../../lib/format';
import { isLate } from '../../lib/estimation';
import type { Order } from '../../data/types';
import { WhatsAppIcon, EmptyStateIllustration, TrashIcon, CloseIcon } from '../common/Icons';
import { ModalPortal } from '../common/ModalPortal';
import { useToast } from '../common/Toast';

type BilasTab =
  | 'konfirmasi'
  | 'penjemputan'
  | 'validasi'
  | 'antrian'
  | 'proses'
  | 'siap_ambil'
  | 'siap_antar'
  | 'terlambat'
  | 'self_service'
  | 'semua';

function isPickupOrder(o: Order): boolean {
  return Boolean(o.internalNotes && (o.internalNotes.includes('Antar-Jemput') || o.internalNotes.includes('Antar Jemput')));
}

export const OrdersListPage: React.FC = () => {
  const { user } = useAuth();
  const { data: orders, loading, reload } = useAsync(() => repo.listOrders(), []);
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = (searchParams.get('tab') as BilasTab) || 'antrian';
  const [activeTab, setActiveTab] = useState<BilasTab>(tabParam);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Order | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [loadingFullHistory, setLoadingFullHistory] = useState(false);

  const hasArchived = Boolean(repo.hasArchivedOrders?.());
  const handleLoadFullHistory = async () => {
    if (!repo.loadFullOrderHistory) return;
    setLoadingFullHistory(true);
    try {
      await repo.loadFullOrderHistory();
      await reload();
    } finally {
      setLoadingFullHistory(false);
    }
  };

  const handleDeleteOrder = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await repo.deleteOrder(deleteTarget.id);
      setDeleteTarget(null);
      showToast({
        title: 'Pesanan Dihapus',
        message: 'Pesanan berhasil dihapus secara permanen',
        type: 'success',
      });
      await reload();
    } catch (err) {
      showToast({
        title: 'Gagal Menghapus',
        message: err instanceof Error ? err.message : 'Gagal menghapus pesanan',
        type: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    const nextTab = (searchParams.get('tab') as BilasTab) || 'antrian';
    setActiveTab(nextTab);
  }, [searchParams]);

  const now = new Date();

  const handleSelectTab = (tab: BilasTab) => {
    setActiveTab(tab);
    setSearchParams({ tab });
  };

  // Group counts for Bilas tabs
  const waitingOrders = (orders || []).filter((o) => o.status === 'menunggu');
  const processOrders = (orders || []).filter(
    (o) => o.status === 'pencucian' || o.status === 'pengeringan' || o.status === 'finishing'
  );
  const readyOrders = (orders || []).filter((o) => o.status === 'selesai');
  const lateOrders = (orders || []).filter((o) => isLate(o, now) && o.status !== 'diambil');

  // Filter orders by Bilas tab
  const filtered = (orders || []).filter((o) => {
    // Tab filter
    if (activeTab === 'antrian' && o.status !== 'menunggu') return false;
    if (activeTab === 'proses' && !['pencucian', 'pengeringan', 'finishing'].includes(o.status)) return false;
    if (activeTab === 'siap_ambil' && o.status !== 'selesai') return false;
    if (activeTab === 'terlambat' && !(isLate(o, now) && o.status !== 'diambil')) return false;
    if (activeTab === 'penjemputan' && !(o.status === 'menunggu' && isPickupOrder(o))) return false;
    if (activeTab === 'siap_antar' && !(o.status === 'selesai' && isPickupOrder(o))) return false;
    if (activeTab === 'konfirmasi' || activeTab === 'validasi' || activeTab === 'self_service') return false;

    // Search filter
    if (search.trim()) {
      const q = search.toLowerCase();
      const codeMatch = String(o.code || '').toLowerCase().includes(q) || displayCode(o.code).toLowerCase().includes(q);
      const nameMatch = String(o.customerName || '').toLowerCase().includes(q);
      const phoneMatch = String(o.customerPhone ?? '').includes(q);
      const itemMatch = `${o.itemType} ${o.brand} ${o.model}`.toLowerCase().includes(q);
      return codeMatch || nameMatch || phoneMatch || itemMatch;
    }
    return true;
  });

  return (
    <div className="stack" style={{ gap: '14px' }}>
      {/* 1. Header Sapaan & Icons Persis Screenshot Bilas: Hai, [Nama] \n Ini status orderan kamu */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '2px', marginBottom: '2px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#0f172a', letterSpacing: '-0.02em' }}>
            Hai, {user?.name || 'coba'}
          </h1>
          <span style={{ fontSize: '0.84rem', color: '#64748b' }}>Ini status orderan kamu</span>
        </div>

        {/* Action icons right (Search, History, QR Scanner) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={() => setSearchOpen(!searchOpen)}
            style={{
              background: searchOpen ? '#f0f4f9' : 'transparent',
              border: 'none',
              padding: '6px',
              borderRadius: '8px',
              cursor: 'pointer',
              color: '#001b3a',
              display: 'flex',
              alignItems: 'center',
            }}
            title="Cari Pesanan"
            aria-label="Cari Pesanan"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#001b3a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab(activeTab === 'semua' ? 'antrian' : 'semua')}
            style={{
              background: activeTab === 'semua' ? '#f0f4f9' : 'transparent',
              border: 'none',
              padding: '6px',
              borderRadius: '8px',
              cursor: 'pointer',
              color: '#001b3a',
              display: 'flex',
              alignItems: 'center',
            }}
            title="Riwayat Semua Pesanan"
            aria-label="Riwayat Semua Pesanan"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#001b3a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
          </button>
        </div>
      </div>

      {/* Expandable Search Input */}
      {searchOpen && (
        <div className="order-search-wrap" style={{ margin: '0 0 4px 0' }}>
          <svg className="order-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text"
            className="order-search-field"
            placeholder="Cari kode pesanan, nama pelanggan, no. WA, atau barang..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoFocus
          />
          {search && (
            <button
              type="button"
              className="order-search-clear"
              onClick={() => setSearch('')}
              title="Hapus pencarian"
            >
              ×
            </button>
          )}
        </div>
      )}

      {/* 2. Bilas Horizontal Scroll Status Tabs (Screenshot Bilas) */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          overflowX: 'auto',
          paddingBottom: '4px',
          scrollbarWidth: 'none',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <button
          type="button"
          onClick={() => handleSelectTab('konfirmasi')}
          style={{
            padding: '7px 14px',
            borderRadius: '999px',
            border: activeTab === 'konfirmasi' ? 'none' : '1px solid #e2e8f0',
            background: activeTab === 'konfirmasi' ? '#001b3a' : '#ffffff',
            color: activeTab === 'konfirmasi' ? '#ffffff' : '#475569',
            fontSize: '0.82rem',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          Konfirmasi
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('penjemputan')}
          style={{
            padding: '7px 14px',
            borderRadius: '999px',
            border: activeTab === 'penjemputan' ? 'none' : '1px solid #e2e8f0',
            background: activeTab === 'penjemputan' ? '#001b3a' : '#ffffff',
            color: activeTab === 'penjemputan' ? '#ffffff' : '#475569',
            fontSize: '0.82rem',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          Penjemputan
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('validasi')}
          style={{
            padding: '7px 14px',
            borderRadius: '999px',
            border: activeTab === 'validasi' ? 'none' : '1px solid #e2e8f0',
            background: activeTab === 'validasi' ? '#001b3a' : '#ffffff',
            color: activeTab === 'validasi' ? '#ffffff' : '#475569',
            fontSize: '0.82rem',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          Validasi
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('antrian')}
          style={{
            padding: '7px 14px',
            borderRadius: '999px',
            border: activeTab === 'antrian' ? 'none' : '1px solid #e2e8f0',
            background: activeTab === 'antrian' ? '#001b3a' : '#ffffff',
            color: activeTab === 'antrian' ? '#ffffff' : '#475569',
            fontSize: '0.82rem',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          Antrian
          {waitingOrders.length > 0 && (
            <span
              style={{
                background: activeTab === 'antrian' ? '#bf2f3b' : '#f1f5f9',
                color: activeTab === 'antrian' ? '#ffffff' : '#001b3a',
                fontSize: '0.72rem',
                borderRadius: '999px',
                padding: '1px 6px',
              }}
            >
              {waitingOrders.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('proses')}
          style={{
            padding: '7px 14px',
            borderRadius: '999px',
            border: activeTab === 'proses' ? 'none' : '1px solid #e2e8f0',
            background: activeTab === 'proses' ? '#001b3a' : '#ffffff',
            color: activeTab === 'proses' ? '#ffffff' : '#475569',
            fontSize: '0.82rem',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          Proses
          {processOrders.length > 0 && (
            <span
              style={{
                background: activeTab === 'proses' ? '#bf2f3b' : '#f1f5f9',
                color: activeTab === 'proses' ? '#ffffff' : '#001b3a',
                fontSize: '0.72rem',
                borderRadius: '999px',
                padding: '1px 6px',
              }}
            >
              {processOrders.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('siap_ambil')}
          style={{
            padding: '7px 14px',
            borderRadius: '999px',
            border: activeTab === 'siap_ambil' ? 'none' : '1px solid #e2e8f0',
            background: activeTab === 'siap_ambil' ? '#001b3a' : '#ffffff',
            color: activeTab === 'siap_ambil' ? '#ffffff' : '#475569',
            fontSize: '0.82rem',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          Siap Ambil
          {readyOrders.length > 0 && (
            <span
              style={{
                background: activeTab === 'siap_ambil' ? '#bf2f3b' : '#f1f5f9',
                color: activeTab === 'siap_ambil' ? '#ffffff' : '#001b3a',
                fontSize: '0.72rem',
                borderRadius: '999px',
                padding: '1px 6px',
              }}
            >
              {readyOrders.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('siap_antar')}
          style={{
            padding: '7px 14px',
            borderRadius: '999px',
            border: activeTab === 'siap_antar' ? 'none' : '1px solid #e2e8f0',
            background: activeTab === 'siap_antar' ? '#001b3a' : '#ffffff',
            color: activeTab === 'siap_antar' ? '#ffffff' : '#475569',
            fontSize: '0.82rem',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          Siap Antar
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('terlambat')}
          style={{
            padding: '7px 14px',
            borderRadius: '999px',
            border: activeTab === 'terlambat' ? 'none' : '1px solid #e2e8f0',
            background: activeTab === 'terlambat' ? '#001b3a' : '#ffffff',
            color: activeTab === 'terlambat' ? '#ffffff' : '#475569',
            fontSize: '0.82rem',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          Terlambat
          {lateOrders.length > 0 && (
            <span
              style={{
                background: activeTab === 'terlambat' ? '#bf2f3b' : '#fee2e2',
                color: activeTab === 'terlambat' ? '#ffffff' : '#b91c1c',
                fontSize: '0.72rem',
                borderRadius: '999px',
                padding: '1px 6px',
              }}
            >
              {lateOrders.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('semua')}
          style={{
            padding: '7px 14px',
            borderRadius: '999px',
            border: activeTab === 'semua' ? 'none' : '1px solid #e2e8f0',
            background: activeTab === 'semua' ? '#001b3a' : '#ffffff',
            color: activeTab === 'semua' ? '#ffffff' : '#475569',
            fontSize: '0.82rem',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          Semua
        </button>
      </div>

      {/* 3. Orders Content / Empty State Persis Bilas Screenshot */}
      {activeTab === 'semua' && hasArchived && (
        <div
          style={{
            padding: '10px 12px',
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: '0.76rem', color: '#475569' }}>
            Menampilkan pesanan aktif &amp; riwayat 90 hari terakhir agar tetap cepat.
          </span>
          <button
            type="button"
            className="btn secondary sm"
            disabled={loadingFullHistory}
            onClick={() => void handleLoadFullHistory()}
          >
            {loadingFullHistory ? 'Memuat...' : 'Muat Semua Riwayat'}
          </button>
        </div>
      )}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '60px 16px', color: '#64748b' }}>
          Memuat pesanan...
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px 16px 60px' }}>
          <EmptyStateIllustration size={130} />
          <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#475569', marginBottom: '8px' }}>
            Belum ada data
          </div>
          <span style={{ fontSize: '0.85rem', color: '#94a3b8' }}>
            Tidak ada transaksi pada tahapan ini
          </span>
        </div>
      ) : (
        <div className="stack" style={{ gap: '12px' }}>
          {filtered.map((o: Order) => {
            const late = isLate(o, now) && o.status !== 'diambil';
            const trackUrl = `${window.location.origin}/cek-pesanan?code=${o.code}`;
            const waText = `Halo Kak ${o.customerName}, info pesanan ${o.itemType || 'sepatu'} (${o.brand} ${o.model}) kode ${displayCode(o.code)} di Soleful Soaks! (${STATUS_LABEL[o.status]}).\n\nCek progres & nota pesanan Anda di: ${trackUrl}`;
            const waUrl = whatsappLink(o.customerPhone, waText);
            const isPaid = o.payment?.status === 'lunas';

            return (
              <div
                key={o.id}
                style={{
                  background: '#ffffff',
                  borderRadius: '16px',
                  border: '1px solid #e2e8f0',
                  padding: '14px 16px',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.02)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                {/* Header Row: Customer Name & Code */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <strong style={{ fontSize: '0.98rem', color: '#0f172a' }}>{o.customerName}</strong>
                    <div style={{ fontSize: '0.74rem', color: '#64748b', fontFamily: 'monospace' }}>
                      {displayCode(o.code)}
                    </div>
                  </div>
                  <span
                    style={{
                      padding: '3px 10px',
                      borderRadius: '999px',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      background: o.status === 'selesai' ? '#dcfce7' : o.status === 'menunggu' ? '#f1f5f9' : '#e0f2fe',
                      color: o.status === 'selesai' ? '#15803d' : o.status === 'menunggu' ? '#334155' : '#0369a1',
                    }}
                  >
                    {STATUS_LABEL[o.status]}
                  </span>
                </div>

                {/* Item & Service Description */}
                <div style={{ fontSize: '0.85rem', color: '#334155' }}>
                  <div style={{ fontWeight: 600 }}>{o.brand} {o.model}</div>
                  <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                    {o.services.map((s) => s.name).join(', ')}
                  </div>
                </div>

                {/* Price, Payment & Target Date */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: '1px solid #f1f5f9', paddingTop: '8px' }}>
                  <div>
                    <div style={{ fontSize: '0.94rem', fontWeight: 800, color: '#001b3a' }}>
                      {rupiah(o.total)}
                    </div>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        color: isPaid ? '#15803d' : '#b45309',
                      }}
                    >
                      {isPaid ? '● LUNAS' : '○ BELUM LUNAS'}
                    </span>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '0.72rem', color: late ? '#dc2626' : '#64748b' }}>
                      {late ? 'Terlambat: ' : 'Target: '}
                      {o.estimatedAt ? fmtDateTime(o.estimatedAt) : '-'}
                    </div>
                  </div>
                </div>

                {/* Actions: WA, Detail & Hapus */}
                <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                  {waUrl && (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        background: '#22c55e',
                        color: '#ffffff',
                        padding: '8px 12px',
                        borderRadius: '10px',
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        textDecoration: 'none',
                        flex: '0 0 auto',
                      }}
                    >
                      <WhatsAppIcon size={16} color="#ffffff" />
                      <span>WA</span>
                    </a>
                  )}
                  <Link
                    to={`/admin/orders/${o.id}`}
                    style={{
                      flex: 1,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: '#001b3a',
                      color: '#ffffff',
                      padding: '8px 14px',
                      borderRadius: '10px',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      textDecoration: 'none',
                    }}
                  >
                    Detail Pesanan →
                  </Link>
                  <button
                    type="button"
                    title="Hapus Pesanan"
                    aria-label="Hapus Pesanan"
                    onClick={() => setDeleteTarget(o)}
                    style={{
                      width: '38px',
                      background: '#fef2f2',
                      border: '1px solid #fecaca',
                      borderRadius: '10px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <TrashIcon size={16} color="#dc2626" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Konfirmasi Hapus Pesanan */}
      {deleteTarget && (
        <ModalPortal>
          <div className="modal-backdrop" onClick={() => !deleting && setDeleteTarget(null)} style={{ zIndex: 9000 }}>
            <div
              className="modal-content"
              onClick={(e) => e.stopPropagation()}
              style={{ maxWidth: '380px', width: '92%', borderRadius: '20px', padding: '24px 20px', textAlign: 'center', position: 'relative' }}
            >
              <button
                type="button"
                aria-label="Tutup"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                style={{
                  position: 'absolute',
                  top: '14px',
                  right: '14px',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                }}
              >
                <CloseIcon size={18} color="#94a3b8" />
              </button>

              <div
                style={{
                  width: '54px',
                  height: '54px',
                  borderRadius: '50%',
                  background: '#fef2f2',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 14px',
                  color: '#dc2626',
                }}
              >
                <TrashIcon size={24} color="#dc2626" />
              </div>

              <strong style={{ fontSize: '1.08rem', color: '#0f172a', display: 'block', marginBottom: '8px' }}>
                Hapus Pesanan?
              </strong>
              <p style={{ fontSize: '0.86rem', color: '#64748b', margin: '0 0 20px', lineHeight: 1.5 }}>
                Apakah Anda yakin ingin menghapus pesanan <strong>{displayCode(deleteTarget.code)}</strong> ({deleteTarget.customerName}) secara permanen?
              </p>

              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                  style={{
                    flex: 1,
                    background: '#f1f5f9',
                    border: 'none',
                    color: '#475569',
                    borderRadius: '12px',
                    padding: '12px',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    cursor: deleting ? 'not-allowed' : 'pointer',
                  }}
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleDeleteOrder()}
                  style={{
                    flex: 1,
                    background: '#dc2626',
                    border: 'none',
                    color: '#ffffff',
                    borderRadius: '12px',
                    padding: '12px',
                    fontWeight: 800,
                    fontSize: '0.88rem',
                    cursor: deleting ? 'not-allowed' : 'pointer',
                    boxShadow: '0 4px 12px rgba(220, 38, 38, 0.3)',
                  }}
                >
                  {deleting ? 'Menghapus...' : 'Ya, Hapus'}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};

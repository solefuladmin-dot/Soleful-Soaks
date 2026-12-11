import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../hooks';
import { repo } from '../../data';
import { DEFAULT_DELIVERY_OPTIONS } from '../../data/seed';
import type { DeliveryOption } from '../../data/types';
import { rupiah } from '../../lib/format';
import {
  UsersIcon,
  StoreIcon,
  TagIcon,
  TruckIcon,
  ShirtIcon,
  CashIcon,
  BanIcon,
  ChatIcon,
  LogoutIcon,
  CloseIcon,
  PlusIcon,
  TrashIcon,
} from '../common/Icons';
import { ModalPortal } from '../common/ModalPortal';
import { isStandaloneApp, triggerPwaInstall } from '../common/PwaInstallBanner';

export const SettingsPage: React.FC = () => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { data: currentSettings, reload } = useAsync(() => repo.getSettings(), []);

  const [outletModalOpen, setOutletModalOpen] = useState(false);
  const [termsModalOpen, setTermsModalOpen] = useState(false);
  const [deliveryModalOpen, setDeliveryModalOpen] = useState(false);
  const [waModalOpen, setWaModalOpen] = useState(false);

  // Outlet form
  const [businessName, setBusinessName] = useState('');
  const [phone, setPhone] = useState('');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [address, setAddress] = useState('');
  const [openTime, setOpenTime] = useState('09:00');
  const [closeTime, setCloseTime] = useState('18:00');

  // Terms form
  const [priceDisclaimer, setPriceDisclaimer] = useState('');
  const [deliveryTerms, setDeliveryTerms] = useState('');

  // Delivery options form
  const [deliveryOptionsDraft, setDeliveryOptionsDraft] = useState<DeliveryOption[]>(DEFAULT_DELIVERY_OPTIONS);

  const openOutletModal = () => {
    if (currentSettings) {
      setBusinessName(currentSettings.businessName || 'Soleful Soaks! Shoes Care');
      setPhone(currentSettings.whatsappNumber || '081292928699');
      setInstagramUrl(currentSettings.instagramUrl || 'https://www.instagram.com/soleful.soaks?obrf=MXRsZWc0OTFwanB1bA==');
      setAddress(currentSettings.address || 'Mampang Prapatan, Jakarta Selatan');
      setOpenTime(currentSettings.openTime || '09:00');
      setCloseTime(currentSettings.closeTime || '18:00');
    }
    setOutletModalOpen(true);
  };

  const openTermsModal = () => {
    if (currentSettings) {
      setPriceDisclaimer(
        currentSettings.priceDisclaimer ||
          'Harga merupakan referensi. Harga akhir dapat berubah berdasarkan kondisi barang setelah pengecekan di toko.',
      );
      setDeliveryTerms(
        currentSettings.deliveryTerms ||
          '• Diantar Sendiri (Drop-off): Gratis langsung ke workshop\n• Free Antar Jemput (Maks. 3KM): Gratis untuk min. 2 pasang sepatu\n• Antar Jemput 1 Pasang (Maks. 3KM): +Rp 10.000\n• Antar Jemput (> 3KM): +Rp 20.000',
      );
    }
    setTermsModalOpen(true);
  };

  const openDeliveryModal = () => {
    const src =
      currentSettings?.deliveryOptions && currentSettings.deliveryOptions.length > 0
        ? currentSettings.deliveryOptions
        : DEFAULT_DELIVERY_OPTIONS;
    setDeliveryOptionsDraft(src.map((opt) => ({ ...opt })));
    setDeliveryModalOpen(true);
  };

  const handleAddDeliveryOption = () => {
    setDeliveryOptionsDraft((prev) => [
      ...prev,
      {
        key: `custom_${Date.now()}_${prev.length}`,
        title: '',
        sub: '',
        extraFee: 0,
      },
    ]);
  };

  const handleUpdateDeliveryField = (
    idx: number,
    patch: Partial<DeliveryOption>,
  ) => {
    setDeliveryOptionsDraft((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    );
  };

  const handleRemoveDeliveryOption = (idx: number) => {
    setDeliveryOptionsDraft((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const handleSaveDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned: DeliveryOption[] = [];
    for (let i = 0; i < deliveryOptionsDraft.length; i += 1) {
      const opt = deliveryOptionsDraft[i];
      const title = opt.title.trim();
      if (!title) {
        alert(`Nama layanan pada opsi #${i + 1} wajib diisi.`);
        return;
      }
      const sub = opt.sub?.trim() || undefined;
      const extraFee = Math.max(0, Math.round(Number(opt.extraFee) || 0));
      const minRaw = Number(opt.minShoes);
      const minShoes = Number.isFinite(minRaw) && minRaw > 0 ? Math.floor(minRaw) : undefined;
      cleaned.push({
        key: (opt.key || `del_${i}`).trim(),
        title,
        ...(sub ? { sub } : {}),
        extraFee,
        ...(minShoes ? { minShoes } : {}),
      });
    }
    try {
      const generatedTerms = cleaned
        .map((opt) => {
          const feeText = opt.extraFee > 0 ? `+${rupiah(opt.extraFee)}` : 'Gratis';
          const desc = [opt.sub, opt.minShoes ? `Min. ${opt.minShoes} pasang` : ''].filter(Boolean).join(' • ');
          return `• ${opt.title}: ${desc ? `${desc} (${feeText})` : feeText}`;
        })
        .join('\n');
      await repo.updateSettings({
        deliveryOptions: cleaned,
        deliveryTerms: generatedTerms,
      });
      setDeliveryModalOpen(false);
      await reload();
      alert('Layanan antar-jemput berhasil disimpan!');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal menyimpan layanan antar-jemput');
    }
  };

  const handleSaveOutlet = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await repo.updateSettings({
        businessName,
        whatsappNumber: phone,
        instagramUrl,
        address,
        openTime,
        closeTime,
      });
      setOutletModalOpen(false);
      await reload();
      alert('Pengaturan outlet & jam operasional berhasil disimpan!');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal menyimpan');
    }
  };

  const handleSaveTerms = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await repo.updateSettings({
        priceDisclaimer: priceDisclaimer.trim(),
        deliveryTerms: deliveryTerms.trim(),
      });
      setTermsModalOpen(false);
      await reload();
      alert('Syarat & ketentuan berhasil diperbarui!');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal menyimpan syarat & ketentuan');
    }
  };

  return (
    <div className="stack" style={{ gap: '14px', maxWidth: '640px', margin: '0 auto' }}>
      {/* 1. Profile Card Persis Bilas Screenshot */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '18px',
          border: '1px solid #e2e8f0',
          padding: '16px',
          boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <img
            src="/bilas_icons/img_avatar.webp"
            alt="Profile Avatar"
            style={{ width: '56px', height: '56px', borderRadius: '50%', objectFit: 'cover' }}
          />

          <div style={{ flex: 1, minWidth: 0 }}>
            <strong style={{ display: 'block', fontSize: '1.05rem', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {currentSettings?.businessName || user?.name || 'Soleful Soaks! Shoes Care'}
            </strong>
            <span style={{ fontSize: '0.82rem', color: '#64748b', display: 'block', marginTop: '2px' }}>
              {user?.email || 'admin@solefulsoaks.id'}
            </span>
          </div>
        </div>
      </div>

      {/* 3. 10 Menu List Items Persis Bilas Screenshot */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '18px',
          border: '1px solid #e2e8f0',
          overflow: 'hidden',
          boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
        }}
      >
        {/* 1. Pelanggan Saya */}
        <Link
          to="/admin/customers"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid #f1f5f9',
            textDecoration: 'none',
            color: '#0f172a',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '8px', background: '#f0f4f9' }}>
              <UsersIcon size={18} color="#001b3a" />
            </span>
            <strong style={{ fontSize: '0.92rem' }}>Pelanggan Saya</strong>
          </div>
          <span style={{ color: '#94a3b8', fontSize: '1.2rem' }}>›</span>
        </Link>

        {/* 2. Kelola Outlet */}
        <div
          onClick={openOutletModal}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid #f1f5f9',
            cursor: 'pointer',
            color: '#0f172a',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '8px', background: '#f0f4f9' }}>
              <StoreIcon size={18} color="#001b3a" />
            </span>
            <strong style={{ fontSize: '0.92rem' }}>Kelola Outlet</strong>
          </div>
          <span style={{ color: '#94a3b8', fontSize: '1.2rem' }}>›</span>
        </div>

        {/* 2b. Syarat & Ketentuan */}
        <div
          onClick={openTermsModal}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid #f1f5f9',
            cursor: 'pointer',
            color: '#0f172a',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '8px', background: '#f0f4f9' }}>
              <TagIcon size={18} color="#001b3a" />
            </span>
            <strong style={{ fontSize: '0.92rem' }}>Syarat &amp; Ketentuan</strong>
          </div>
          <span style={{ color: '#94a3b8', fontSize: '1.2rem' }}>›</span>
        </div>

        {/* 2c. Layanan Antar-Jemput */}
        <div
          onClick={openDeliveryModal}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid #f1f5f9',
            cursor: 'pointer',
            color: '#0f172a',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '8px', background: '#f0f4f9' }}>
              <TruckIcon size={18} color="#001b3a" />
            </span>
            <div>
              <strong style={{ fontSize: '0.92rem', display: 'block' }}>Layanan Antar-Jemput</strong>
              <span style={{ fontSize: '0.74rem', color: '#64748b' }}>Edit pilihan antar, ongkir &amp; min. sepatu</span>
            </div>
          </div>
          <span style={{ color: '#94a3b8', fontSize: '1.2rem' }}>›</span>
        </div>

        {/* 3. Kelola Layanan/Produk */}
        <Link
          to="/admin/services"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid #f1f5f9',
            textDecoration: 'none',
            color: '#0f172a',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '8px', background: '#f0f4f9' }}>
              <TagIcon size={18} color="#001b3a" />
            </span>
            <strong style={{ fontSize: '0.92rem' }}>Kelola Layanan/Produk</strong>
          </div>
          <span style={{ color: '#94a3b8', fontSize: '1.2rem' }}>›</span>
        </Link>

        {/* 4. Kelola Pegawai */}
        <Link
          to="/admin/staff"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid #f1f5f9',
            textDecoration: 'none',
            color: '#0f172a',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '8px', background: '#f0f4f9' }}>
              <ShirtIcon size={18} color="#001b3a" />
            </span>
            <strong style={{ fontSize: '0.92rem' }}>Kelola Pegawai</strong>
          </div>
          <span style={{ color: '#94a3b8', fontSize: '1.2rem' }}>›</span>
        </Link>

        {/* 5. Kelola Keuangan */}
        <Link
          to="/admin/reports"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid #f1f5f9',
            textDecoration: 'none',
            color: '#0f172a',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '8px', background: '#f0f4f9' }}>
              <CashIcon size={18} color="#001b3a" />
            </span>
            <strong style={{ fontSize: '0.92rem' }}>Kelola Keuangan</strong>
          </div>
          <span style={{ color: '#94a3b8', fontSize: '1.2rem' }}>›</span>
        </Link>

        {/* 6. Pembatalan Transaksi */}
        <div
          onClick={() => navigate('/admin/orders?tab=semua')}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid #f1f5f9',
            cursor: 'pointer',
            color: '#0f172a',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '8px', background: '#fef2f2' }}>
              <BanIcon size={18} color="#bf2f3b" />
            </span>
            <strong style={{ fontSize: '0.92rem' }}>Pembatalan Transaksi</strong>
          </div>
          <span style={{ color: '#94a3b8', fontSize: '1.2rem' }}>›</span>
        </div>

        {/* 7. Kirim WA */}
        <div
          onClick={() => setWaModalOpen(true)}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid #f1f5f9',
            cursor: 'pointer',
            color: '#0f172a',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '8px', background: '#f0f4f9' }}>
              <ChatIcon size={18} color="#001b3a" />
            </span>
            <strong style={{ fontSize: '0.92rem' }}>Kirim WA</strong>
          </div>
          <span style={{ color: '#94a3b8', fontSize: '1.2rem' }}>›</span>
        </div>

        {/* 7b. Pasang Aplikasi di HP (PWA) */}
        {!isStandaloneApp() && (
          <div
            onClick={() => {
              void triggerPwaInstall().then((res) => {
                if (res === 'ios') {
                  alert("Untuk memasang di iPhone/iPad: ketuk ikon Bagikan (Share) di Safari lalu pilih 'Tambah ke Layar Utama'.");
                } else if (res === 'unavailable') {
                  alert("Aplikasi sudah terpasang atau buka menu browser (⋮) lalu pilih 'Tambahkan ke layar utama / Install App'.");
                }
              });
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '14px 18px',
              borderBottom: '1px solid #f1f5f9',
              cursor: 'pointer',
              color: '#0f172a',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '8px', background: '#f0f4f9' }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#001b3a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="6" y="2" width="12" height="20" rx="2" ry="2" />
                  <path d="M12 18h.01" />
                </svg>
              </span>
              <strong style={{ fontSize: '0.92rem' }}>Pasang Aplikasi di HP</strong>
            </div>
            <span style={{ color: '#94a3b8', fontSize: '1.2rem' }}>›</span>
          </div>
        )}

        {/* 8. Keluar Akun */}
        <div
          onClick={() => {
            if (confirm('Keluar dari sesi admin?')) {
              void signOut();
            }
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            cursor: 'pointer',
            color: '#dc2626',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '8px', background: '#fef2f2' }}>
              <LogoutIcon size={18} color="#dc2626" />
            </span>
            <strong style={{ fontSize: '0.92rem' }}>Keluar Akun</strong>
          </div>
          <span style={{ color: '#dc2626', fontSize: '1.2rem' }}>›</span>
        </div>
      </div>

      {/* Modal: Kelola Outlet */}
      {outletModalOpen && (
        <ModalPortal>
          <div className="modal-backdrop" onClick={() => setOutletModalOpen(false)} style={{ zIndex: 9000 }}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '440px', width: '92%', margin: '0 auto', padding: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid #e2e8f0' }}>
                <h2 style={{ fontSize: '1.08rem', fontWeight: 800, margin: 0, color: '#0f172a' }}>Kelola Outlet</h2>
                <button
                  type="button"
                  onClick={() => setOutletModalOpen(false)}
                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, display: 'flex' }}
                >
                  <CloseIcon size={18} color="#64748b" />
                </button>
              </div>
              <form onSubmit={handleSaveOutlet} className="stack" style={{ gap: '12px', padding: '18px 20px' }}>
                <label className="field">
                  <span>Nama Outlet / Bisnis</span>
                  <input
                    type="text"
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    required
                  />
                </label>
                <label className="field">
                  <span>Nomor WhatsApp Toko</span>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                  />
                </label>
                <label className="field">
                  <span>Link Instagram Toko</span>
                  <input
                    type="url"
                    placeholder="https://www.instagram.com/soleful.soaks"
                    value={instagramUrl}
                    onChange={(e) => setInstagramUrl(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Alamat Toko</span>
                  <textarea
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    rows={2}
                  />
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <label className="field">
                    <span>Jam Buka Toko</span>
                    <input
                      type="time"
                      value={openTime}
                      onChange={(e) => setOpenTime(e.target.value)}
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Jam Tutup Toko</span>
                    <input
                      type="time"
                      value={closeTime}
                      onChange={(e) => setCloseTime(e.target.value)}
                      required
                    />
                  </label>
                </div>
                <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
                  <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setOutletModalOpen(false)}>
                    Batal
                  </button>
                  <button type="submit" className="btn" style={{ flex: 1, background: '#001b3a' }}>
                    Simpan
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Modal: Syarat & Ketentuan */}
      {termsModalOpen && (
        <ModalPortal>
          <div className="modal-backdrop" onClick={() => setTermsModalOpen(false)} style={{ zIndex: 9000 }}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '460px', width: '92%', margin: '0 auto', padding: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid #e2e8f0' }}>
                <h2 style={{ fontSize: '1.08rem', fontWeight: 800, margin: 0, color: '#0f172a' }}>Syarat &amp; Ketentuan Toko</h2>
                <button
                  type="button"
                  onClick={() => setTermsModalOpen(false)}
                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, display: 'flex' }}
                >
                  <CloseIcon size={18} color="#64748b" />
                </button>
              </div>
              <form onSubmit={handleSaveTerms} className="stack" style={{ gap: '12px', padding: '18px 20px' }}>
                <label className="field">
                  <span>Ketentuan Harga &amp; Pengerjaan (Publik)</span>
                  <textarea
                    value={priceDisclaimer}
                    onChange={(e) => setPriceDisclaimer(e.target.value)}
                    rows={3}
                    placeholder="Contoh: Harga merupakan referensi. Harga akhir dapat berubah berdasarkan kondisi barang."
                    required
                  />
                </label>
                <label className="field">
                  <span>Ketentuan Layanan Antar-Jemput (1 poin per baris)</span>
                  <textarea
                    value={deliveryTerms}
                    onChange={(e) => setDeliveryTerms(e.target.value)}
                    rows={5}
                    placeholder="• Diantar Sendiri (Drop-off): Gratis langsung ke workshop"
                    required
                  />
                  <span style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '4px', display: 'block' }}>
                    Gunakan pemisah titik dua (:) per baris, misal <code>Nama Opsi: Keterangan</code> agar tampil rapi di halaman publik.
                  </span>
                </label>
                <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
                  <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setTermsModalOpen(false)}>
                    Batal
                  </button>
                  <button type="submit" className="btn" style={{ flex: 1, background: '#001b3a' }}>
                    Simpan Ketentuan
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Modal: Layanan Antar-Jemput */}
      {deliveryModalOpen && (
        <ModalPortal>
          <div className="modal-backdrop" onClick={() => setDeliveryModalOpen(false)} style={{ zIndex: 9000 }}>
            <div
              className="modal-content"
              onClick={(e) => e.stopPropagation()}
              style={{
                maxWidth: '500px',
                width: '94%',
                margin: '0 auto',
                padding: 0,
                maxHeight: '85dvh',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid #e2e8f0', flexShrink: 0 }}>
                <div>
                  <h2 style={{ fontSize: '1.06rem', fontWeight: 800, margin: 0, color: '#0f172a' }}>Layanan Antar-Jemput</h2>
                  <p className="small muted" style={{ margin: '2px 0 0', fontSize: '0.74rem' }}>
                    Opsi ini tampil di form kasir dan halaman beranda publik.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDeliveryModalOpen(false)}
                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, display: 'flex' }}
                >
                  <CloseIcon size={18} color="#64748b" />
                </button>
              </div>
              <form onSubmit={handleSaveDelivery} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                <div className="stack" style={{ gap: '12px', padding: '16px 20px', overflowY: 'auto', flex: 1 }}>
                  {deliveryOptionsDraft.map((opt, idx) => (
                    <div
                      key={opt.key}
                      style={{
                        background: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        borderRadius: '12px',
                        padding: '12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <strong style={{ fontSize: '0.8rem', color: '#001b3a' }}>Opsi #{idx + 1}</strong>
                        {deliveryOptionsDraft.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveDeliveryOption(idx)}
                            style={{
                              background: '#fef2f2',
                              color: '#dc2626',
                              border: '1px solid #fecaca',
                              borderRadius: '8px',
                              padding: '4px 8px',
                              fontSize: '0.74rem',
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              cursor: 'pointer',
                            }}
                          >
                            <TrashIcon size={13} color="#dc2626" />
                            Hapus
                          </button>
                        )}
                      </div>
                      <label className="field" style={{ margin: 0 }}>
                        <span style={{ fontSize: '0.76rem' }}>Nama Layanan</span>
                        <input
                          type="text"
                          value={opt.title}
                          onChange={(e) => handleUpdateDeliveryField(idx, { title: e.target.value })}
                          placeholder="Contoh: Antar Jemput (+Rp 10.000)"
                          required
                        />
                      </label>
                      <label className="field" style={{ margin: 0 }}>
                        <span style={{ fontSize: '0.76rem' }}>Keterangan / Syarat (opsional)</span>
                        <input
                          type="text"
                          value={opt.sub || ''}
                          onChange={(e) => handleUpdateDeliveryField(idx, { sub: e.target.value })}
                          placeholder="Contoh: Maks. 3KM, 1 Sepatu"
                        />
                      </label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <label className="field" style={{ margin: 0 }}>
                          <span style={{ fontSize: '0.76rem' }}>Biaya Tambahan (Rp)</span>
                          <input
                            type="number"
                            min={0}
                            step={500}
                            value={opt.extraFee}
                            onChange={(e) => handleUpdateDeliveryField(idx, { extraFee: Math.max(0, Number(e.target.value) || 0) })}
                          />
                        </label>
                        <label className="field" style={{ margin: 0 }}>
                          <span style={{ fontSize: '0.76rem' }}>Min. Sepatu (0 = bebas)</span>
                          <input
                            type="number"
                            min={0}
                            value={opt.minShoes ?? 0}
                            onChange={(e) => {
                              const v = Math.max(0, Math.floor(Number(e.target.value) || 0));
                              handleUpdateDeliveryField(idx, { minShoes: v > 0 ? v : undefined });
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={handleAddDeliveryOption}
                    className="btn secondary"
                    style={{ justifyContent: 'center', gap: '6px', borderStyle: 'dashed' }}
                  >
                    <PlusIcon size={16} />
                    Tambah Opsi Antar-Jemput
                  </button>
                </div>
                <div style={{ display: 'flex', gap: '10px', padding: '14px 20px', borderTop: '1px solid #e2e8f0', flexShrink: 0, background: '#ffffff' }}>
                  <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setDeliveryModalOpen(false)}>
                    Batal
                  </button>
                  <button type="submit" className="btn" style={{ flex: 1, background: '#001b3a' }}>
                    Simpan Layanan
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Modal: Kirim WA */}
      {waModalOpen && (
        <ModalPortal>
          <div className="modal-backdrop" onClick={() => setWaModalOpen(false)} style={{ zIndex: 9000 }}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '440px', width: '92%', margin: '0 auto', padding: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid #e2e8f0' }}>
                <h2 style={{ fontSize: '1.08rem', fontWeight: 800, margin: 0, color: '#0f172a' }}>Broadcast Pesan WhatsApp</h2>
                <button
                  type="button"
                  onClick={() => setWaModalOpen(false)}
                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, display: 'flex' }}
                >
                  <CloseIcon size={18} color="#64748b" />
                </button>
              </div>
              <div style={{ padding: '18px 20px' }} className="stack">
                <p className="small muted" style={{ lineHeight: 1.5, margin: '0 0 16px' }}>
                  Pilih pelanggan di menu <strong>Pelanggan Saya</strong> untuk langsung mengirim pesan WhatsApp otomatis dengan template notifikasi pengerjaan & pengingat pengambilan.
                </p>
                <Link
                  to="/admin/customers"
                  className="btn"
                  style={{ background: '#22c55e', color: '#ffffff', textAlign: 'center', justifyContent: 'center' }}
                  onClick={() => setWaModalOpen(false)}
                >
                  Buka Pelanggan Saya
                </Link>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};

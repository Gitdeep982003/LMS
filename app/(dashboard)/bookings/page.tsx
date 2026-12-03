'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  CheckCircle,
  Plus,
  Search,
  Download,
  Trash2,
  FileText,
  AlertTriangle,
  RefreshCw,
  Loader2,
  X,
} from 'lucide-react';
import { useLmsStore } from '@/store/useLmsStore';
import { useToast } from '@/components/ui/toast';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { formatINR, formatDate } from '@/lib/utils';
import { getCurrentMonthKey, getLocalDateString } from '@/lib/followup-helpers';
import { exportDataToCSV } from '@/lib/csv';
import { CreateBookingModal } from '@/components/bookings/CreateBookingModal';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Booking, BookingStatus, PaymentStatus } from '@/types';

function formatMonthLabel(mk: string): string {
  if (mk === 'ALL') return 'All Time';
  const [yr, mo] = mk.split('-').map(Number);
  if (!yr || !mo) return mk;
  return new Date(yr, mo - 1, 1).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });
}

export default function BookingsPage() {
  const {
    bookings,
    updateBooking,
    deleteBooking,
    fetchBookingsFromDb,
    fetchAgentsFromDb,
    fetchCustomersFromDb,
    bookingsSelectedMonthKey,
    setBookingsSelectedMonthKey,
    isLoadingBookings,
    bookingsStatus,
    bookingsError,
  } = useLmsStore();
  const { success, error } = useToast();

  useEffect(() => {
    fetchBookingsFromDb(bookingsSelectedMonthKey);
    fetchAgentsFromDb();
    fetchCustomersFromDb('ALL');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [updatingBookingIds, setUpdatingBookingIds] = useState<string[]>([]);

  // Modals
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [viewingBooking, setViewingBooking] = useState<Booking | null>(null);
  const [deletingBooking, setDeletingBooking] = useState<Booking | null>(null);

  const monthOptions = useMemo(() => {
    const keys = new Set<string>();
    const now = new Date();
    for (let i = 0; i < 6; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      keys.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    keys.add(getCurrentMonthKey());
    bookings.forEach((b) => {
      if (b.monthKey) keys.add(b.monthKey);
    });
    return ['ALL', ...Array.from(keys).sort().reverse()];
  }, [bookings]);

  const handleMonthChange = (mk: string) => {
    setBookingsSelectedMonthKey(mk);
    fetchBookingsFromDb(mk);
  };

  // Financial statistics (exclude Cancelled bookings from active revenue totals)
  const activeBookings = useMemo(
    () => bookings.filter((b) => b.status !== 'Cancelled'),
    [bookings]
  );
  const totalSalesValue = activeBookings.reduce((sum, b) => sum + (b.propertyPrice || 0), 0);
  const totalAdvanceCollected = activeBookings.reduce((sum, b) => sum + (b.bookingAmount || 0), 0);
  const confirmedCount = bookings.filter((b) => b.status === 'Confirmed').length;
  const cancelledCount = bookings.filter((b) => b.status === 'Cancelled').length;

  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (statusFilter !== 'ALL' && b.status !== statusFilter) return false;
      if (paymentFilter !== 'ALL' && b.paymentStatus !== paymentFilter) return false;

      if (search) {
        const query = search.toLowerCase();
        return (
          b.customerName.toLowerCase().includes(query) ||
          b.propertyName.toLowerCase().includes(query) ||
          b.id.toLowerCase().includes(query) ||
          b.agreementNumber.toLowerCase().includes(query)
        );
      }

      return true;
    });
  }, [bookings, statusFilter, paymentFilter, search]);

  const handleStatusChange = async (bookingId: string, newStatus: BookingStatus) => {
    setUpdatingBookingIds((prev) => (prev.includes(bookingId) ? prev : [...prev, bookingId]));
    try {
      await updateBooking(bookingId, { status: newStatus });
      success(
        'Booking Updated',
        `Status changed to ${newStatus} & saved to Firestore.`
      );
    } catch (err) {
      error(
        'Update Failed',
        err instanceof Error ? err.message : 'Unable to update booking status in Firestore.'
      );
    } finally {
      setUpdatingBookingIds((prev) => prev.filter((id) => id !== bookingId));
    }
  };

  const handlePaymentStatusChange = async (
    bookingId: string,
    newPaymentStatus: PaymentStatus
  ) => {
    setUpdatingBookingIds((prev) => (prev.includes(bookingId) ? prev : [...prev, bookingId]));
    try {
      await updateBooking(bookingId, { paymentStatus: newPaymentStatus });
      success(
        'Payment Status Updated',
        `Payment marked as ${newPaymentStatus} in Firestore.`
      );
    } catch (err) {
      error(
        'Update Failed',
        err instanceof Error ? err.message : 'Unable to update payment status in Firestore.'
      );
    } finally {
      setUpdatingBookingIds((prev) => prev.filter((id) => id !== bookingId));
    }
  };

  const handleExportCSV = () => {
    const headers = [
      'Booking ID',
      'Customer Name',
      'Mobile',
      'Property Name',
      'Property Price (INR)',
      'Booking Amount (INR)',
      'Payment Status',
      'Payment Method',
      'Executive',
      'Booking Date',
      'Status',
      'Agreement #',
    ];
    const rows = filteredBookings.map((b) => [
      b.id,
      b.customerName,
      b.customerPhone,
      b.propertyName,
      b.propertyPrice,
      b.bookingAmount,
      b.paymentStatus,
      b.paymentMethod,
      b.agentName,
      b.bookingDate,
      b.status,
      b.agreementNumber,
    ]);
    exportDataToCSV(headers, rows, `kalaivani-bookings-${getLocalDateString()}.csv`);
    success('Exported', `${filteredBookings.length} booking records exported to CSV.`);
  };

  const handleDeleteConfirm = async () => {
    if (!deletingBooking) return;
    const target = deletingBooking;
    try {
      await deleteBooking(target.id);
      success(
        'Booking Removed',
        `Booking "${target.id}" removed from Firestore & unit restored.`
      );
      setDeletingBooking(null);
    } catch (err) {
      error(
        'Delete Failed',
        err instanceof Error ? err.message : 'Unable to delete booking from Firestore.'
      );
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-poppins text-2xl sm:text-3xl font-bold text-[#0C141F] tracking-tight flex items-center gap-2">
            <CheckCircle className="w-6 h-6 text-[#C59B63]" />
            <span>Property Bookings &amp; Agreements</span>
          </h1>
          <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
            Process earnest money deposits, agreement allocations, and property reservation statuses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Month Partition Selector */}
          <select
            value={bookingsSelectedMonthKey}
            onChange={(e) => handleMonthChange(e.target.value)}
            disabled={isLoadingBookings}
            className="h-9 px-3 text-xs font-semibold rounded-xl border border-[#E5D0A6] bg-[#FAF5EC] text-[#0C141F] focus:border-[#C59B63] outline-none cursor-pointer"
            title="Filter bookings by Month Partition"
          >
            {monthOptions.map((mk) => (
              <option key={mk} value={mk}>
                Month: {formatMonthLabel(mk)}
              </option>
            ))}
          </select>

          <Button variant="outline" size="sm" onClick={handleExportCSV} className="gap-1.5 text-xs">
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </Button>
          <Button size="sm" variant="emerald" onClick={() => setIsCreateOpen(true)} className="gap-1.5 text-xs shadow-sm">
            <Plus className="w-4 h-4" />
            <span>New Booking</span>
          </Button>
        </div>
      </div>

      {/* Firestore Sync Error Banner */}
      {bookingsStatus === 'error' && bookingsError && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-rose-50/80 border border-rose-200 text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              <strong>Bookings Sync Notice:</strong> {bookingsError}
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => fetchBookingsFromDb(bookingsSelectedMonthKey)}
            className="gap-1.5 text-xs border-rose-300 text-rose-800 hover:bg-rose-100 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry Sync</span>
          </Button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border-[#EAE4D9] bg-white">
          <CardContent className="p-4 sm:p-5">
            <span className="text-xs text-stone-500 font-medium">Active Booked Property Value</span>
            <h3 className="text-2xl font-poppins font-bold text-[#0C141F] mt-1">
              {formatINR(totalSalesValue)}
            </h3>
            <p className="text-[11px] text-emerald-700 mt-0.5">
              {confirmedCount} confirmed contract{confirmedCount === 1 ? '' : 's'}
            </p>
          </CardContent>
        </Card>

        <Card className="border-[#EAE4D9] bg-white">
          <CardContent className="p-4 sm:p-5">
            <span className="text-xs text-stone-500 font-medium">Advance Token Collected</span>
            <h3 className="text-2xl font-poppins font-bold text-emerald-700 mt-1">
              {formatINR(totalAdvanceCollected)}
            </h3>
            <p className="text-[11px] text-stone-500 mt-0.5">Active agreements &amp; token receipts</p>
          </CardContent>
        </Card>

        <Card className="border-[#EAE4D9] bg-white">
          <CardContent className="p-4 sm:p-5">
            <span className="text-xs text-stone-500 font-medium">Active Bookings Count</span>
            <h3 className="text-2xl font-poppins font-bold text-[#0C141F] mt-1">
              {activeBookings.length} Units
            </h3>
            <p className="text-[11px] text-[#8C6228] mt-0.5">
              {cancelledCount > 0
                ? `${cancelledCount} cancelled excluded from totals`
                : 'Inventory locks synced automatically'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Search and Filters */}
      <Card className="border-[#EAE4D9] bg-white">
        <CardContent className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
              <input
                type="text"
                placeholder="Search by customer, agreement #, or unit..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[#EAE4D9] focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none bg-[#FAF8F5]/50"
              />
            </div>

            <div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#EAE4D9] focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none bg-white font-medium text-[#0C141F]"
              >
                <option value="ALL">Booking Status: All</option>
                <option value="Confirmed">Confirmed</option>
                <option value="Under Review">Under Review</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>

            <div>
              <select
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#EAE4D9] focus:border-[#C59B63] focus:ring-1 focus:ring-[#C59B63] outline-none bg-white font-medium text-[#0C141F]"
              >
                <option value="ALL">Payment Status: All</option>
                <option value="Completed">Payment Completed</option>
                <option value="Partial">Partial Advance</option>
                <option value="Pending">Payment Pending</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Bookings Table */}
      {isLoadingBookings && bookings.length === 0 ? (
        <Card className="border-[#EAE4D9] bg-white">
          <CardContent className="p-12 flex items-center justify-center gap-2 text-xs text-stone-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#C59B63]" />
            <span>Loading bookings from Firestore...</span>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-[#EAE4D9] bg-white">
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#EAE4D9] bg-[#FAF5EC]/60 text-stone-600 font-poppins font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-4">Booking ID &amp; Date</th>
                    <th className="py-3 px-3">Customer</th>
                    <th className="py-3 px-3">Property Unit</th>
                    <th className="py-3 px-3">Property Price</th>
                    <th className="py-3 px-3">Token &amp; Payment</th>
                    <th className="py-3 px-3">Payment Mode</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE4D9]/60">
                  {filteredBookings.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-stone-400">
                        <div className="flex flex-col items-center gap-2">
                          <span>No booking records found.</span>
                          <button
                            type="button"
                            onClick={() => setIsCreateOpen(true)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#8C6228] hover:text-[#C59B63] underline cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>New Booking</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredBookings.map((b) => {
                      const isRowBusy = updatingBookingIds.includes(b.id);
                      const isCancelled = b.status === 'Cancelled';

                      return (
                        <tr
                          key={b.id}
                          className={`hover:bg-[#FAF8F5] transition-colors ${
                            isCancelled ? 'opacity-65' : ''
                          }`}
                        >
                          <td className="py-3 px-4">
                            <span className="font-bold text-[#0C141F] block">{b.id}</span>
                            <span className="text-[11px] text-stone-500">
                              {formatDate(b.bookingDate)}
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <p className="font-poppins font-semibold text-[#0C141F]">
                              {b.customerName}
                            </p>
                            <p className="text-[11px] text-stone-500">{b.customerPhone}</p>
                          </td>
                          <td className="py-3 px-3">
                            <p className="font-medium text-stone-800 truncate max-w-[180px]">
                              {b.propertyName}
                            </p>
                            <span className="text-[10px] text-[#8C6228] font-mono">
                              Agr: {b.agreementNumber}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-bold text-[#0C141F]">
                            {formatINR(b.propertyPrice)}
                          </td>
                          <td className="py-3 px-3 space-y-1">
                            <span className="font-bold text-emerald-700 block">
                              {formatINR(b.bookingAmount)}
                            </span>
                            <select
                              value={b.paymentStatus}
                              disabled={isRowBusy}
                              onChange={(e) =>
                                handlePaymentStatusChange(b.id, e.target.value as PaymentStatus)
                              }
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border outline-none cursor-pointer ${
                                b.paymentStatus === 'Completed'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : b.paymentStatus === 'Partial'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              <option value="Completed">Completed</option>
                              <option value="Partial">Partial</option>
                              <option value="Pending">Pending</option>
                            </select>
                          </td>
                          <td className="py-3 px-3 text-stone-600">{b.paymentMethod}</td>
                          <td className="py-3 px-3">
                            <select
                              value={b.status}
                              disabled={isRowBusy}
                              onChange={(e) =>
                                handleStatusChange(b.id, e.target.value as BookingStatus)
                              }
                              className="px-2 py-0.5 rounded text-xs border border-[#EAE4D9] focus:border-[#C59B63] outline-none bg-white font-medium text-[#0C141F] cursor-pointer disabled:opacity-60"
                            >
                              <option value="Confirmed">Confirmed</option>
                              <option value="Under Review">Under Review</option>
                              <option value="Cancelled">Cancelled</option>
                            </select>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setViewingBooking(b)}
                                className="p-1 rounded text-stone-400 hover:text-[#C59B63] cursor-pointer"
                                title="View Agreement"
                              >
                                <FileText className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingBooking(b)}
                                disabled={isRowBusy}
                                className="p-1 rounded text-stone-400 hover:text-rose-600 cursor-pointer disabled:opacity-40"
                                title="Delete Booking"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Booking Agreement View Modal */}
      {viewingBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0C141F]/60 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-[#EAE4D9] p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-[#EAE4D9] pb-3">
              <div>
                <span className="text-[10px] font-mono text-[#8C6228] uppercase tracking-wider">
                  Official Sale Memorandum
                </span>
                <h3 className="font-poppins text-base font-bold text-[#0C141F]">
                  Agreement #{viewingBooking.agreementNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingBooking(null)}
                className="p-1 rounded-lg text-stone-400 hover:text-[#0C141F] hover:bg-[#FAF5EC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="p-3 bg-[#FAF8F5] border border-[#EAE4D9] rounded-xl space-y-1">
                <p><strong>Customer:</strong> {viewingBooking.customerName}</p>
                <p><strong>Mobile:</strong> {viewingBooking.customerPhone}</p>
                <p><strong>Email:</strong> {viewingBooking.customerEmail || 'N/A'}</p>
              </div>

              <div className="p-3 bg-[#FAF8F5] border border-[#EAE4D9] rounded-xl space-y-1">
                <p><strong>Property:</strong> {viewingBooking.propertyName}</p>
                <p><strong>Agreement Value:</strong> {formatINR(viewingBooking.propertyPrice)}</p>
                <p>
                  <strong>Token / Advance:</strong> {formatINR(viewingBooking.bookingAmount)} ({viewingBooking.paymentMethod} • {viewingBooking.paymentStatus})
                </p>
                <p><strong>Booking Date:</strong> {formatDate(viewingBooking.bookingDate)}</p>
                <p><strong>Sales Executive:</strong> {viewingBooking.agentName}</p>
              </div>

              {viewingBooking.notes && (
                <div className="p-3 bg-[#FAF5EC] border border-[#E5D0A6] rounded-xl text-[#543A18]">
                  <p><strong>Terms:</strong> {viewingBooking.notes}</p>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-[#EAE4D9] flex justify-end">
              <Button size="sm" onClick={() => setViewingBooking(null)}>
                Close Memorandum
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <CreateBookingModal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} />
      <ConfirmDialog
        isOpen={!!deletingBooking}
        onClose={() => setDeletingBooking(null)}
        onConfirm={handleDeleteConfirm}
        title="Cancel & Delete Booking?"
        message={`Are you sure you want to delete booking "${deletingBooking?.id}" for ${deletingBooking?.propertyName}? This will restore the unit status to Available.`}
        confirmText="Confirm Deletion"
      />
    </div>
  );
}
